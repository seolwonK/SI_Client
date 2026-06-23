import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { sql, withTenant, type QuoteStatus } from "@si/db";
import { quoteCreateInput, quoteDecideInput } from "@si/shared";
import { router, protectedProcedure, internalProcedure } from "../trpc";
import { notify } from "../notify";

export const quoteRouter = router({
  // 견적 생성 (내부 전용) → 요청 상태 QUOTED
  create: internalProcedure
    .input(quoteCreateInput)
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user;
      const validUntil = input.validUntilDays
        ? new Date(Date.now() + input.validUntilDays * 86_400_000)
        : null;

      return withTenant(u.tenantId, async (tx) => {
        const [req] = await tx<
          { status: string; organization_id: string; title: string }[]
        >`
          SELECT status, organization_id, title FROM request WHERE id = ${input.requestId}::uuid
        `;
        if (!req) throw new TRPCError({ code: "NOT_FOUND", message: "요청을 찾을 수 없습니다." });

        const [quote] = await tx<{ id: string }[]>`
          INSERT INTO quote
            (tenant_id, request_id, estimated_hours, amount, currency, breakdown, status, created_by_user_id, valid_until)
          VALUES
            (${u.tenantId}::uuid, ${input.requestId}::uuid, ${input.estimatedHours}, ${input.amount},
             ${input.currency}, ${sql.json(input.breakdown)}, 'SENT'::quote_status, ${u.id}::uuid, ${validUntil})
          RETURNING id
        `;

        if (req.status !== "QUOTED") {
          await tx`UPDATE request SET status = 'QUOTED'::request_status WHERE id = ${input.requestId}::uuid`;
          await tx`
            INSERT INTO request_revision (tenant_id, request_id, changed_by_user_id, diff)
            VALUES (${u.tenantId}::uuid, ${input.requestId}::uuid, ${u.id}::uuid,
                    ${sql.json([{ field: "status", from: req.status, to: "QUOTED" }])})
          `;
        }

        // 클라이언트 조직에 견적 도착 알림
        await notify(tx, u.tenantId, {
          audience: "ORG",
          organizationId: req.organization_id,
          title: `새 견적 도착: ${req.title}`,
          body: `${input.amount.toLocaleString("ko-KR")} ${input.currency}`,
          requestId: input.requestId,
        });
        return { id: quote!.id };
      });
    }),

  listByRequest: protectedProcedure
    .input(z.object({ requestId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const u = ctx.user;
      return withTenant(u.tenantId, async (tx) => {
        const [req] = await tx<{ organization_id: string }[]>`
          SELECT organization_id FROM request WHERE id = ${input.requestId}::uuid
        `;
        if (!req) throw new TRPCError({ code: "NOT_FOUND" });
        if (!u.isInternal && !u.orgIds.includes(req.organization_id)) {
          throw new TRPCError({ code: "FORBIDDEN" });
        }
        return tx<
          {
            id: string;
            estimated_hours: number | null;
            amount: string | null;
            currency: string;
            breakdown: unknown;
            status: QuoteStatus;
            valid_until: Date | null;
            created_at: Date;
          }[]
        >`
          SELECT id, estimated_hours, amount, currency, breakdown, status, valid_until, created_at
          FROM quote WHERE request_id = ${input.requestId}::uuid
          ORDER BY created_at DESC
        `;
      });
    }),

  // 견적 승인/반려 (해당 조직 클라이언트 또는 내부) → 승인 시 요청 APPROVED
  decide: protectedProcedure
    .input(quoteDecideInput)
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user;
      return withTenant(u.tenantId, async (tx) => {
        const [q] = await tx<
          { request_id: string; organization_id: string; status: QuoteStatus }[]
        >`
          SELECT q.request_id, r.organization_id, q.status
          FROM quote q JOIN request r ON r.id = q.request_id
          WHERE q.id = ${input.quoteId}::uuid
        `;
        if (!q) throw new TRPCError({ code: "NOT_FOUND", message: "견적을 찾을 수 없습니다." });
        if (!u.isInternal && !u.orgIds.includes(q.organization_id)) {
          throw new TRPCError({ code: "FORBIDDEN", message: "이 견적을 결정할 권한이 없습니다." });
        }
        // 상태 머신 가드: 발송(SENT)된 견적만 결정 가능 (이미 처리/만료된 견적 재결정 방지)
        if (q.status !== "SENT") {
          throw new TRPCError({ code: "BAD_REQUEST", message: "이미 처리되었거나 결정할 수 없는 견적입니다." });
        }

        await tx`UPDATE quote SET status = ${input.decision}::quote_status WHERE id = ${input.quoteId}::uuid`;
        await tx`
          INSERT INTO quote_approval (tenant_id, quote_id, decided_by_user_id, decision, signature)
          VALUES (${u.tenantId}::uuid, ${input.quoteId}::uuid, ${u.id}::uuid, ${input.decision}::quote_status,
                  ${sql.json({ by: u.email ?? u.id, role: u.role })})
        `;

        if (input.decision === "APPROVED") {
          const [req] = await tx<{ status: string }[]>`SELECT status FROM request WHERE id = ${q.request_id}::uuid`;
          if (req && req.status !== "APPROVED") {
            await tx`UPDATE request SET status = 'APPROVED'::request_status WHERE id = ${q.request_id}::uuid`;
            await tx`
              INSERT INTO request_revision (tenant_id, request_id, changed_by_user_id, diff)
              VALUES (${u.tenantId}::uuid, ${q.request_id}::uuid, ${u.id}::uuid,
                      ${sql.json([{ field: "status", from: req.status, to: "APPROVED" }])})
            `;
          }
        }
        return { ok: true };
      });
    }),
});
