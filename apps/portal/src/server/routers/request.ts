import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { sql, withTenant } from "@si/db";
import { resolveImageUrl } from "@si/storage";
import {
  createRequestInput,
  listRequestsInput,
  updateRequestStatusInput,
  assignRequestInput,
  type RequestStatus,
  type Priority,
  type RequestType,
} from "@si/shared";
import { router, protectedProcedure, internalProcedure } from "../trpc";
import { enqueueTriage } from "../queue";
import { notify } from "../notify";

interface RequestListRow {
  id: string;
  project_id: string;
  organization_id: string;
  parent_id: string | null;
  path: string | null;
  type: RequestType;
  title: string;
  status: RequestStatus;
  priority: Priority | null;
  author_name: string | null;
  owner_name: string | null;
  created_at: Date;
  updated_at: Date;
}

export const requestRouter = router({
  // 목록 (PM=전체 / 클라이언트=자기 조직)
  list: protectedProcedure
    .input(listRequestsInput)
    .query(async ({ ctx, input }) => {
      const u = ctx.user;
      return withTenant(u.tenantId, (tx) =>
        tx<RequestListRow[]>`
          SELECT r.id, r.project_id, r.organization_id, r.parent_id, r.path::text AS path,
                 r.type, r.title, r.status, r.priority,
                 au.name AS author_name, ou.name AS owner_name,
                 r.created_at, r.updated_at
          FROM request r
          LEFT JOIN app_user au ON au.id = r.author_user_id
          LEFT JOIN app_user ou ON ou.id = r.owner_user_id
          WHERE (${input.projectId ?? null}::uuid IS NULL OR r.project_id = ${input.projectId ?? null}::uuid)
            AND (${input.status ?? null}::request_status IS NULL OR r.status = ${input.status ?? null}::request_status)
            AND (
              ${input.parentId === undefined}
              OR (${input.parentId === null} AND r.parent_id IS NULL)
              OR r.parent_id = ${input.parentId ?? null}::uuid
            )
            AND (${u.isInternal} OR r.organization_id = ANY(${u.orgIds}::uuid[]))
            AND (${input.search ?? null}::text IS NULL OR r.title ILIKE ${"%" + (input.search ?? "") + "%"})
          ORDER BY r.path
          LIMIT ${input.limit} OFFSET ${input.offset}
        `,
      );
    }),

  // 상세 (요청 + 자식 + 변경이력 + 코멘트)
  get: protectedProcedure
    .input(z.object({ id: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const u = ctx.user;
      return withTenant(u.tenantId, async (tx) => {
        const [request] = await tx<
          (RequestListRow & {
            body: string;
            project_name: string;
            owner_user_id: string | null;
          })[]
        >`
          SELECT r.id, r.project_id, r.organization_id, r.parent_id, r.path::text AS path,
                 r.type, r.title, r.body, r.status, r.priority, r.owner_user_id,
                 au.name AS author_name, ou.name AS owner_name,
                 p.name AS project_name, r.created_at, r.updated_at
          FROM request r
          LEFT JOIN app_user au ON au.id = r.author_user_id
          LEFT JOIN app_user ou ON ou.id = r.owner_user_id
          LEFT JOIN project p ON p.id = r.project_id
          WHERE r.id = ${input.id}::uuid
        `;
        if (!request) {
          throw new TRPCError({ code: "NOT_FOUND", message: "요청을 찾을 수 없습니다." });
        }
        if (!u.isInternal && !u.orgIds.includes(request.organization_id)) {
          throw new TRPCError({ code: "FORBIDDEN" });
        }

        const children = await tx<RequestListRow[]>`
          SELECT r.id, r.project_id, r.organization_id, r.parent_id, r.path::text AS path,
                 r.type, r.title, r.status, r.priority,
                 au.name AS author_name, ou.name AS owner_name, r.created_at, r.updated_at
          FROM request r
          LEFT JOIN app_user au ON au.id = r.author_user_id
          LEFT JOIN app_user ou ON ou.id = r.owner_user_id
          WHERE r.parent_id = ${input.id}::uuid
          ORDER BY r.created_at
        `;

        const revisions = await tx<
          {
            id: string;
            diff: { field: string; from: unknown; to: unknown }[];
            created_at: Date;
            changed_by_name: string | null;
          }[]
        >`
          SELECT rev.id, rev.diff, rev.created_at, u.name AS changed_by_name
          FROM request_revision rev
          LEFT JOIN app_user u ON u.id = rev.changed_by_user_id
          WHERE rev.request_id = ${input.id}::uuid
          ORDER BY rev.created_at DESC
        `;

        const comments = await tx<
          {
            id: string;
            body: string;
            created_at: Date;
            author_name: string | null;
          }[]
        >`
          SELECT c.id, c.body, c.created_at, u.name AS author_name
          FROM comment c
          LEFT JOIN app_user u ON u.id = c.author_user_id
          WHERE c.request_id = ${input.id}::uuid
          ORDER BY c.created_at
        `;

        const [aiTriage] = await tx<
          {
            id: string;
            suggested_type: RequestType | null;
            suggested_priority: Priority | null;
            summary: string | null;
            suggested_tags: string[] | null;
            confidence: number | null;
            model: string;
            accepted_by_user_id: string | null;
            created_at: Date;
          }[]
        >`
          SELECT id, suggested_type, suggested_priority, summary, suggested_tags,
                 confidence, model, accepted_by_user_id, created_at
          FROM ai_triage
          WHERE request_id = ${input.id}::uuid
          ORDER BY created_at DESC
          LIMIT 1
        `;

        const duplicates = await tx<
          {
            candidate_request_id: string;
            score: number | null;
            relation: string;
            candidate_title: string;
            candidate_status: RequestStatus;
          }[]
        >`
          SELECT dl.candidate_request_id, dl.score, dl.relation,
                 r.title AS candidate_title, r.status AS candidate_status
          FROM duplicate_link dl
          JOIN request r ON r.id = dl.candidate_request_id
          WHERE dl.request_id = ${input.id}::uuid
          ORDER BY dl.score DESC NULLS LAST
        `;

        const elementCaptures = await tx<
          {
            id: string;
            page_url: string | null;
            css_selector: string | null;
            xpath: string | null;
            text_snippet: string | null;
            dom_path_humanized: string | null;
            bounding_box_pct: { xPct: number; yPct: number; wPct: number; hPct: number } | null;
            computed_styles: Record<string, string> | null;
            screenshot_attachment_id: string | null;
            screenshot_url: string | null;
            created_at: Date;
          }[]
        >`
          SELECT ec.id, ec.page_url, ec.css_selector, ec.xpath, ec.text_snippet, ec.dom_path_humanized,
                 ec.bounding_box_pct, ec.computed_styles, ec.screenshot_attachment_id,
                 a.s3_key AS screenshot_url, ec.created_at
          FROM element_capture ec
          LEFT JOIN attachment a
            ON a.id = ec.screenshot_attachment_id AND a.tenant_id = ec.tenant_id
          WHERE ec.request_id = ${input.id}::uuid
          ORDER BY ec.created_at DESC
        `;

        // s3_key(객체 KEY 또는 레거시/폴백 dataURL) → 표시가능 URL(presigned 또는 dataURL)
        const elementCapturesResolved = await Promise.all(
          elementCaptures.map(async (cap) => ({
            ...cap,
            screenshot_url: await resolveImageUrl(cap.screenshot_url),
          })),
        );

        return {
          request,
          children,
          revisions,
          comments,
          aiTriage: aiTriage ?? null,
          duplicates,
          elementCaptures: elementCapturesResolved,
        };
      });
    }),

  // AI 제안 승인 (내부 전용): 제안된 유형/우선순위를 요청에 반영
  acceptTriage: internalProcedure
    .input(z.object({ requestId: z.string().uuid(), triageId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user;
      return withTenant(u.tenantId, async (tx) => {
        const [t] = await tx<
          { suggested_type: RequestType | null; suggested_priority: Priority | null }[]
        >`
          SELECT suggested_type, suggested_priority FROM ai_triage
          WHERE id = ${input.triageId}::uuid AND request_id = ${input.requestId}::uuid
        `;
        if (!t) throw new TRPCError({ code: "NOT_FOUND", message: "AI 제안을 찾을 수 없습니다." });

        const [cur] = await tx<{ type: RequestType; priority: Priority | null }[]>`
          SELECT type, priority FROM request WHERE id = ${input.requestId}::uuid
        `;
        if (!cur) throw new TRPCError({ code: "NOT_FOUND" });

        // 실효값 계산 (제안이 NULL이면 기존값 유지) — 변경이력도 실효값으로 정확히 기록
        const newType = t.suggested_type ?? cur.type;
        const newPriority = t.suggested_priority ?? cur.priority;

        await tx`
          UPDATE request
          SET type = ${newType}::request_type,
              priority = ${newPriority ?? null}::priority
          WHERE id = ${input.requestId}::uuid
        `;
        await tx`UPDATE ai_triage SET accepted_by_user_id = ${u.id}::uuid WHERE id = ${input.triageId}::uuid`;
        await tx`
          INSERT INTO request_revision (tenant_id, request_id, changed_by_user_id, diff)
          VALUES (${u.tenantId}::uuid, ${input.requestId}::uuid, ${u.id}::uuid, ${sql.json([
            { field: "type", from: cur.type, to: newType },
            { field: "priority", from: cur.priority, to: newPriority },
            { field: "ai_triage", from: null, to: "accepted" },
          ])})
        `;
        return { ok: true };
      });
    }),

  // 생성 (가이드형 폼 / 파생요청)
  create: protectedProcedure
    .input(createRequestInput)
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user;
      const created = await withTenant(u.tenantId, async (tx) => {
        const [project] = await tx<{ id: string; organization_id: string }[]>`
          SELECT id, organization_id FROM project WHERE id = ${input.projectId}::uuid
        `;
        if (!project) {
          throw new TRPCError({ code: "NOT_FOUND", message: "프로젝트를 찾을 수 없습니다." });
        }
        if (!u.isInternal && !u.orgIds.includes(project.organization_id)) {
          throw new TRPCError({ code: "FORBIDDEN", message: "이 프로젝트에 요청할 권한이 없습니다." });
        }
        if (input.parentId) {
          const [parent] = await tx`
            SELECT id FROM request
            WHERE id = ${input.parentId}::uuid AND project_id = ${input.projectId}::uuid
          `;
          if (!parent) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "상위 요청이 올바르지 않습니다." });
          }
        }

        const [row] = await tx<{ id: string }[]>`
          INSERT INTO request
            (tenant_id, project_id, organization_id, parent_id, type, title, body, status, priority, author_user_id)
          VALUES
            (${u.tenantId}::uuid, ${input.projectId}::uuid, ${project.organization_id}::uuid,
             ${input.parentId ?? null}::uuid, ${input.type}::request_type, ${input.title},
             ${input.body}, 'RECEIVED'::request_status, ${input.priority ?? null}::priority, ${u.id}::uuid)
          RETURNING id
        `;

        await tx`
          INSERT INTO request_revision (tenant_id, request_id, changed_by_user_id, diff)
          VALUES (${u.tenantId}::uuid, ${row!.id}::uuid, ${u.id}::uuid,
                  ${sql.json([{ field: "status", from: null, to: "RECEIVED" }])})
        `;

        // 내부 담당자에게 새 요청 알림
        await notify(tx, u.tenantId, {
          audience: "INTERNAL",
          title: `새 요청 접수: ${input.title}`,
          requestId: row!.id,
        });

        // 첨부/요소캡처 연결 (Phase 2 위젯 산출물)
        // 같은 조직의 캡처/첨부만 재할당 (테넌트 내 타 조직 리소스 탈취 방지; RLS 위에 추가 방어)
        if (input.elementCaptureId) {
          await tx`
            UPDATE element_capture SET request_id = ${row!.id}::uuid
            WHERE id = ${input.elementCaptureId}::uuid
              AND request_id IN (SELECT id FROM request WHERE organization_id = ${project.organization_id}::uuid)`;
        }
        if (input.attachmentIds?.length) {
          await tx`
            UPDATE attachment SET request_id = ${row!.id}::uuid
            WHERE id = ANY(${input.attachmentIds}::uuid[])
              AND request_id IN (SELECT id FROM request WHERE organization_id = ${project.organization_id}::uuid)`;
        }

        return { id: row!.id };
      });

      // 커밋 후 AI 트리아지 enqueue (실패해도 접수는 유지)
      await enqueueTriage(u.tenantId, created.id);
      return created;
    }),

  // 상태 변경 (내부 전용) — 변경이력 append
  updateStatus: internalProcedure
    .input(updateRequestStatusInput)
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user;
      return withTenant(u.tenantId, async (tx) => {
        const [cur] = await tx<
          { status: RequestStatus; organization_id: string; title: string }[]
        >`
          SELECT status, organization_id, title FROM request WHERE id = ${input.requestId}::uuid
        `;
        if (!cur) throw new TRPCError({ code: "NOT_FOUND" });
        if (cur.status === input.status) return { ok: true };

        await tx`UPDATE request SET status = ${input.status}::request_status WHERE id = ${input.requestId}::uuid`;
        await tx`
          INSERT INTO request_revision (tenant_id, request_id, changed_by_user_id, diff)
          VALUES (${u.tenantId}::uuid, ${input.requestId}::uuid, ${u.id}::uuid,
                  ${sql.json([{ field: "status", from: cur.status, to: input.status }])})
        `;

        // 클라이언트 조직에 상태 변경 알림
        await notify(tx, u.tenantId, {
          audience: "ORG",
          organizationId: cur.organization_id,
          title: `요청 상태 변경: ${cur.title}`,
          body: `${cur.status} → ${input.status}`,
          requestId: input.requestId,
        });
        return { ok: true };
      });
    }),

  // 담당/우선순위 지정 (내부 전용)
  assign: internalProcedure
    .input(assignRequestInput)
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user;
      return withTenant(u.tenantId, async (tx) => {
        const [cur] = await tx<{ owner_user_id: string | null; priority: Priority | null }[]>`
          SELECT owner_user_id, priority FROM request WHERE id = ${input.requestId}::uuid
        `;
        if (!cur) throw new TRPCError({ code: "NOT_FOUND" });

        await tx`
          UPDATE request
          SET owner_user_id = ${input.ownerUserId ?? null}::uuid,
              priority = COALESCE(${input.priority ?? null}::priority, priority)
          WHERE id = ${input.requestId}::uuid
        `;
        await tx`
          INSERT INTO request_revision (tenant_id, request_id, changed_by_user_id, diff)
          VALUES (${u.tenantId}::uuid, ${input.requestId}::uuid, ${u.id}::uuid,
                  ${sql.json([{ field: "owner_user_id", from: cur.owner_user_id, to: input.ownerUserId ?? null }])})
        `;
        return { ok: true };
      });
    }),

  // 코멘트 추가
  addComment: protectedProcedure
    .input(z.object({ requestId: z.string().uuid(), body: z.string().min(1).max(10_000) }))
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user;
      return withTenant(u.tenantId, async (tx) => {
        await tx`
          INSERT INTO comment (tenant_id, request_id, author_user_id, body)
          VALUES (${u.tenantId}::uuid, ${input.requestId}::uuid, ${u.id}::uuid, ${input.body})
        `;
        return { ok: true };
      });
    }),
});
