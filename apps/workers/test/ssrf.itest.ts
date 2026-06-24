// US-004 SSRF 통합테스트: 차단 대상 URL 에 대해 handleSnapshot 이 캡처를 거부한다.
// (운영 enqueue 경로 = trustLocalUrl 미지정 → urlBlockReason + DNS 핀으로 내부망/메타데이터/비-http 차단)
// 차단 시 status=FAILED 로 기록하고 throw 하는지 핸들러 레벨에서 end-to-end 검증.
import { sql, withTenant } from "@si/db";
import { handleSnapshot } from "../src/handlers/snapshot";

let failures = 0;
const ok = (c: boolean, m: string) => {
  console.log(`${c ? "✔" : "✖"} ${m}`);
  if (!c) failures++;
};

const blockedUrls = [
  "http://127.0.0.1:9000/",
  "http://localhost/admin",
  "http://169.254.169.254/latest/meta-data/",
  "http://[::1]/",
  "file:///etc/passwd",
];

try {
  const [tenant] = await sql<{ id: string }[]>`SELECT id FROM tenant WHERE name = 'Acme SI' LIMIT 1`;
  const tenantId = tenant!.id;

  for (const url of blockedUrls) {
    const snapshotId = await withTenant(tenantId, async (tx) => {
      const [r] = await tx<{ id: string }[]>`
        INSERT INTO site_snapshot (tenant_id, page_url, status)
        VALUES (${tenantId}::uuid, ${url}, 'PENDING') RETURNING id`;
      return r!.id;
    });

    let threw = false;
    try {
      await handleSnapshot({ tenantId, snapshotId }); // SSRF 가드 적용 (trustLocalUrl 없음)
    } catch {
      threw = true;
    }

    const [snap] = await withTenant(tenantId, (tx) =>
      tx<{ status: string }[]>`SELECT status FROM site_snapshot WHERE id = ${snapshotId}::uuid`,
    );
    ok(threw, `차단 URL 거부(throw): ${url}`);
    ok(snap!.status === "FAILED", `status=FAILED 기록: ${url} (실제 ${snap!.status})`);

    await withTenant(tenantId, (tx) => tx`DELETE FROM site_snapshot WHERE id = ${snapshotId}::uuid`);
  }

  console.log(failures === 0 ? "\n✅ SSRF 통합테스트 통과" : `\n❌ ${failures}건 실패`);
} catch (err) {
  console.error("✖ SSRF 테스트 오류:", err);
  failures++;
} finally {
  await sql.end({ timeout: 5 });
  process.exit(failures === 0 ? 0 : 1);
}
