// US-003 배포연동 통합테스트: si_app/RLS 하에서 deployment + request_deployment_link 생성과
// 요청 상태 DONE 전이를 검증한다 (deploymentRouter.markDeployed 의 DB 경로 = RLS/권한 정합성).
import { sql, withTenant } from "@si/db";

let failures = 0;
const ok = (c: boolean, m: string) => {
  console.log(`${c ? "✔" : "✖"} ${m}`);
  if (!c) failures++;
};

const VERSION = "v9.9.9-itest";

try {
  const [tenant] = await sql<{ id: string }[]>`SELECT id FROM tenant WHERE name = 'Acme SI' LIMIT 1`;
  const tenantId = tenant!.id;

  // 사이트가 연결된 프로젝트 + 테스트용 요청 생성
  const setup = await withTenant(tenantId, async (tx) => {
    const [p] = await tx<{ id: string; organization_id: string; site_id: string | null }[]>`
      SELECT id, organization_id, site_id FROM project WHERE site_id IS NOT NULL LIMIT 1`;
    const [u] = await tx<{ id: string }[]>`SELECT id FROM app_user WHERE email = 'pm@acme.dev' LIMIT 1`;
    const [r] = await tx<{ id: string }[]>`
      INSERT INTO request (tenant_id, project_id, organization_id, type, title, body, status, author_user_id)
      VALUES (${tenantId}::uuid, ${p!.id}::uuid, ${p!.organization_id}::uuid, 'CHANGE',
              '배포연동 테스트 요청', '테스트', 'IN_PROGRESS', ${u!.id}::uuid)
      RETURNING id`;
    return { siteId: p!.site_id!, userId: u!.id, requestId: r!.id };
  });
  ok(!!setup.siteId, "사이트 연결된 프로젝트 확인");
  ok(!!setup.requestId, `테스트 요청 생성 (${setup.requestId.slice(0, 8)}…)`);

  // markDeployed 핵심 DB 트랜잭션 재현 (deployment INSERT + 링크 + DONE 전이 + revision)
  const result = await withTenant(tenantId, async (tx) => {
    const [dep] = await tx<{ id: string }[]>`
      INSERT INTO deployment (tenant_id, site_id, version, deployed_at, notes)
      VALUES (${tenantId}::uuid, ${setup.siteId}::uuid, ${VERSION}, now(), '테스트 배포')
      RETURNING id`;
    await tx`
      INSERT INTO request_deployment_link (tenant_id, request_id, deployment_id)
      VALUES (${tenantId}::uuid, ${setup.requestId}::uuid, ${dep!.id}::uuid)
      ON CONFLICT (request_id, deployment_id) DO NOTHING`;
    await tx`UPDATE request SET status = 'DONE'::request_status WHERE id = ${setup.requestId}::uuid`;
    await tx`
      INSERT INTO request_revision (tenant_id, request_id, changed_by_user_id, diff)
      VALUES (${tenantId}::uuid, ${setup.requestId}::uuid, ${setup.userId}::uuid,
              ${sql.json([{ field: "status", from: "IN_PROGRESS", to: "DONE" }])})`;

    // listByRequest 재현
    const links = await tx<{ version: string | null }[]>`
      SELECT d.version FROM request_deployment_link l
      JOIN deployment d ON d.id = l.deployment_id
      WHERE l.request_id = ${setup.requestId}::uuid`;
    const [req] = await tx<{ status: string }[]>`
      SELECT status FROM request WHERE id = ${setup.requestId}::uuid`;
    return { links, status: req!.status };
  });

  ok(result.links.some((l) => l.version === VERSION), `링크 조회에 배포 ${VERSION} 포함`);
  ok(result.status === "DONE", `요청 상태 DONE 전이 (실제 ${result.status})`);

  // markDeployed 재호출 멱등성: 같은 (site_id, version) 으로 다시 처리해도
  // deployment 행이 재사용되고 링크가 중복되지 않아야 한다(중복 알림/행 방지).
  const idem = await withTenant(tenantId, async (tx) => {
    const [existing] = await tx<{ id: string }[]>`
      SELECT id FROM deployment
      WHERE site_id = ${setup.siteId}::uuid AND version = ${VERSION}
      ORDER BY deployed_at DESC NULLS LAST LIMIT 1`;
    const relinked = await tx<{ request_id: string }[]>`
      INSERT INTO request_deployment_link (tenant_id, request_id, deployment_id)
      VALUES (${tenantId}::uuid, ${setup.requestId}::uuid, ${existing!.id}::uuid)
      ON CONFLICT (request_id, deployment_id) DO NOTHING
      RETURNING request_id`;
    const [linkCount] = await tx<{ n: number }[]>`
      SELECT count(*)::int AS n FROM request_deployment_link
      WHERE request_id = ${setup.requestId}::uuid`;
    const [depCount] = await tx<{ n: number }[]>`
      SELECT count(*)::int AS n FROM deployment
      WHERE site_id = ${setup.siteId}::uuid AND version = ${VERSION}`;
    return { reused: !!existing, newlyLinked: relinked.length > 0, linkN: linkCount!.n, depN: depCount!.n };
  });
  ok(idem.reused, "재호출 시 기존 deployment 재사용(중복 행 없음)");
  ok(!idem.newlyLinked, "재호출 시 신규 링크 없음(중복 알림 방지)");
  ok(idem.linkN === 1, `링크 1건 유지 (실제 ${idem.linkN})`);
  ok(idem.depN === 1, `deployment 1건 유지 (실제 ${idem.depN})`);

  // 정리 (deployment 삭제 → 링크 CASCADE, request 삭제 → revision/링크 CASCADE)
  await withTenant(tenantId, async (tx) => {
    await tx`DELETE FROM deployment WHERE version = ${VERSION} AND site_id = ${setup.siteId}::uuid`;
    await tx`DELETE FROM request WHERE id = ${setup.requestId}::uuid`;
  });

  console.log(failures === 0 ? "\n✅ 배포연동 통합테스트 통과" : `\n❌ ${failures}건 실패`);
} catch (err) {
  console.error("✖ 배포연동 테스트 오류:", err);
  failures++;
} finally {
  await sql.end({ timeout: 5 });
  process.exit(failures === 0 ? 0 : 1);
}
