import { withTenant } from "@si/db";
import type { HealthJobData } from "@si/shared";

/**
 * site.health: 사이트 URL HTTP 핑 → health_result insert.
 * (스케줄러/크론에서 사이트별로 주기 enqueue 하는 합성 모니터링의 워커 경로)
 */
export async function handleHealth(data: HealthJobData): Promise<void> {
  const { tenantId, siteId } = data;
  await withTenant(tenantId, async (tx) => {
    const [site] = await tx<{ domain: string }[]>`
      SELECT domain FROM site WHERE id = ${siteId}::uuid
    `;
    if (!site) return;

    const started = Date.now();
    let uptimeOk = false;
    try {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(`https://${site.domain}`, { signal: ctrl.signal });
      clearTimeout(to);
      uptimeOk = res.ok;
    } catch {
      uptimeOk = false;
    }
    const responseMs = Date.now() - started;

    await tx`
      INSERT INTO health_result (tenant_id, site_id, uptime_ok, response_ms, tests_passed, tests_failed)
      VALUES (${tenantId}::uuid, ${siteId}::uuid, ${uptimeOk}, ${responseMs}, 0, 0)
    `;
  });
}
