// 수동 캡처 헬퍼: node ... test/capture.ts <url>  → 스냅샷 행 생성+캡처 후 id 출력
import { sql, withTenant } from "@si/db";
import { handleSnapshot } from "../src/handlers/snapshot";

const url = process.argv[2];
if (!url) {
  console.error("usage: capture <url>");
  process.exit(1);
}

try {
  const [t] = await sql<{ id: string }[]>`SELECT id FROM tenant WHERE name = 'Acme SI' LIMIT 1`;
  const tenantId = t!.id;
  const id = await withTenant(tenantId, async (tx) => {
    const [r] = await tx<{ id: string }[]>`
      INSERT INTO site_snapshot (tenant_id, page_url, status)
      VALUES (${tenantId}::uuid, ${url}, 'PENDING') RETURNING id`;
    return r!.id;
  });
  // 수동 캡처 헬퍼는 신뢰 호출 — 로컬/임의 URL 도 허용(운영 enqueue 경로는 SSRF 가드 적용됨)
  await handleSnapshot({ tenantId, snapshotId: id }, { trustLocalUrl: true });
  const [s] = await withTenant(tenantId, (tx) =>
    tx<{ status: string }[]>`SELECT status FROM site_snapshot WHERE id = ${id}::uuid`,
  );
  console.log(`SNAPSHOT_ID=${id} status=${s!.status}`);
} catch (e) {
  console.error("capture error:", e);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
