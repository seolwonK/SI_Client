import { withTenant } from "@si/db";
import { router, protectedProcedure } from "../trpc";

interface NotificationRow {
  id: string;
  title: string;
  body: string | null;
  request_id: string | null;
  read: boolean;
  audience: string;
  created_at: Date;
}

export const notificationRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const u = ctx.user;
    return withTenant(u.tenantId, (tx) =>
      tx<NotificationRow[]>`
        SELECT id, title, body, request_id, read, audience, created_at
        FROM notification
        WHERE (audience = 'INTERNAL' AND ${u.isInternal})
           OR organization_id = ANY(${u.orgIds}::uuid[])
        ORDER BY created_at DESC
        LIMIT 50
      `,
    );
  }),

  unreadCount: protectedProcedure.query(async ({ ctx }) => {
    const u = ctx.user;
    const rows = await withTenant(u.tenantId, (tx) =>
      tx<{ n: number }[]>`
        SELECT count(*)::int AS n FROM notification
        WHERE read = false
          AND ((audience = 'INTERNAL' AND ${u.isInternal})
               OR organization_id = ANY(${u.orgIds}::uuid[]))
      `,
    );
    return rows[0]?.n ?? 0;
  }),

  markAllRead: protectedProcedure.mutation(async ({ ctx }) => {
    const u = ctx.user;
    await withTenant(u.tenantId, (tx) =>
      tx`
        UPDATE notification SET read = true
        WHERE read = false
          AND ((audience = 'INTERNAL' AND ${u.isInternal})
               OR organization_id = ANY(${u.orgIds}::uuid[]))
      `,
    );
    return { ok: true };
  }),
});
