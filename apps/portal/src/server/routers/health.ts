import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { withTenant } from "@si/db";
import { router, protectedProcedure, internalProcedure } from "../trpc";

interface SiteHealthRow {
  id: string;
  domain: string;
  org_name: string;
  latest: {
    uptime_ok: boolean | null;
    response_ms: number | null;
    tests_passed: number | null;
    tests_failed: number | null;
    checked_at: string;
  } | null;
  deployments: { version: string | null; deployed_at: string | null; notes: string | null }[];
  recent: { uptime_ok: boolean | null; response_ms: number | null; checked_at: string }[];
}

export const healthRouter = router({
  // 사이트별 헬스/배포 현황 (내부=전체 / 클라=자기 조직, 클라 가시)
  list: protectedProcedure.query(async ({ ctx }) => {
    const u = ctx.user;
    return withTenant(u.tenantId, (tx) =>
      tx<SiteHealthRow[]>`
        SELECT s.id, s.domain, o.name AS org_name,
          (SELECT row_to_json(h) FROM (
              SELECT uptime_ok, response_ms, tests_passed, tests_failed, checked_at
              FROM health_result WHERE site_id = s.id ORDER BY checked_at DESC LIMIT 1
            ) h) AS latest,
          (SELECT COALESCE(json_agg(d), '[]'::json) FROM (
              SELECT version, deployed_at, notes
              FROM deployment WHERE site_id = s.id ORDER BY deployed_at DESC LIMIT 10
            ) d) AS deployments,
          (SELECT COALESCE(json_agg(r), '[]'::json) FROM (
              SELECT uptime_ok, response_ms, checked_at
              FROM health_result WHERE site_id = s.id ORDER BY checked_at DESC LIMIT 20
            ) r) AS recent
        FROM site s
        JOIN organization o ON o.id = s.organization_id
        WHERE (${u.isInternal} OR s.organization_id = ANY(${u.orgIds}::uuid[]))
        ORDER BY s.domain
      `,
    );
  }),

  // 즉시 헬스 체크 (내부 전용): 사이트 URL HTTP 핑 → health_result insert
  runCheck: internalProcedure
    .input(z.object({ siteId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user;
      return withTenant(u.tenantId, async (tx) => {
        const [site] = await tx<{ domain: string }[]>`
          SELECT domain FROM site WHERE id = ${input.siteId}::uuid
        `;
        if (!site) throw new TRPCError({ code: "NOT_FOUND" });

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

        const [row] = await tx<
          { id: string; uptime_ok: boolean; response_ms: number; checked_at: string }[]
        >`
          INSERT INTO health_result (tenant_id, site_id, uptime_ok, response_ms, tests_passed, tests_failed)
          VALUES (${u.tenantId}::uuid, ${input.siteId}::uuid, ${uptimeOk}, ${responseMs}, 0, 0)
          RETURNING id, uptime_ok, response_ms, checked_at
        `;
        return row;
      });
    }),
});
