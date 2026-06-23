import { withTenant } from "@si/db";
import { router, protectedProcedure } from "../trpc";

interface ProjectRow {
  id: string;
  name: string;
  organization_id: string;
  organization_name: string;
  site_id: string | null;
  created_at: Date;
}

export const projectRouter = router({
  // 사용자가 접근 가능한 프로젝트 (PM=전체 / 클라이언트=자기 조직)
  list: protectedProcedure.query(async ({ ctx }) => {
    const u = ctx.user;
    return withTenant(u.tenantId, (tx) =>
      tx<ProjectRow[]>`
        SELECT p.id, p.name, p.organization_id, o.name AS organization_name,
               p.site_id, p.created_at
        FROM project p
        JOIN organization o ON o.id = p.organization_id
        WHERE (${u.isInternal} OR p.organization_id = ANY(${u.orgIds}::uuid[]))
        ORDER BY p.created_at DESC
      `,
    );
  }),

  // 내부 담당자 목록 (요청 담당 지정용)
  internalUsers: protectedProcedure.query(async ({ ctx }) => {
    const u = ctx.user;
    if (!u.isInternal) return [];
    return withTenant(u.tenantId, (tx) =>
      tx<{ id: string; name: string | null; role: string }[]>`
        SELECT DISTINCT u.id, u.name, m.role
        FROM app_user u
        JOIN membership m ON m.user_id = u.id
        JOIN organization o ON o.id = m.organization_id
        WHERE o.is_internal = true
        ORDER BY u.name
      `,
    );
  }),
});
