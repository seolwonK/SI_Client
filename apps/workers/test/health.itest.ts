// US-004 헬스 통합테스트: handleHealth 가 시드 사이트에 대해 health_result 행을 생성한다.
import { sql, withTenant } from "@si/db";
import { handleHealth } from "../src/handlers/health";

let failures = 0;
const ok = (c: boolean, m: string) => {
  console.log(`${c ? "✔" : "✖"} ${m}`);
  if (!c) failures++;
};

try {
  const [tenant] = await sql<{ id: string }[]>`SELECT id FROM tenant WHERE name = 'Acme SI' LIMIT 1`;
  const tenantId = tenant!.id;

  const siteId = await withTenant(tenantId, async (tx) => {
    const [s] = await tx<{ id: string }[]>`SELECT id FROM site LIMIT 1`;
    return s!.id;
  });
  ok(!!siteId, `시드 사이트 확인 (${siteId.slice(0, 8)}…)`);

  const [before] = await withTenant(tenantId, (tx) =>
    tx<{ n: number }[]>`SELECT count(*)::int AS n FROM health_result WHERE site_id = ${siteId}::uuid`,
  );

  await handleHealth({ tenantId, siteId });

  const [after] = await withTenant(tenantId, (tx) =>
    tx<{ n: number }[]>`SELECT count(*)::int AS n FROM health_result WHERE site_id = ${siteId}::uuid`,
  );
  const [row] = await withTenant(tenantId, (tx) =>
    tx<{ uptime_ok: boolean | null; response_ms: number | null }[]>`
      SELECT uptime_ok, response_ms FROM health_result
      WHERE site_id = ${siteId}::uuid ORDER BY checked_at DESC LIMIT 1`,
  );

  ok(after!.n === before!.n + 1, `health_result 1행 증가 (${before!.n}→${after!.n})`);
  ok(typeof row!.response_ms === "number", `response_ms 숫자 기록 (${row!.response_ms}ms)`);
  ok(typeof row!.uptime_ok === "boolean", `uptime_ok boolean 기록 (${row!.uptime_ok})`);

  console.log(failures === 0 ? "\n✅ 헬스 통합테스트 통과" : `\n❌ ${failures}건 실패`);
} catch (err) {
  console.error("✖ 헬스 테스트 오류:", err);
  failures++;
} finally {
  await sql.end({ timeout: 5 });
  process.exit(failures === 0 ? 0 : 1);
}
