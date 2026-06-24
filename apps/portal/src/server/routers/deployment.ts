import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { sql, withTenant } from "@si/db";
import { router, protectedProcedure, internalProcedure } from "../trpc";
import { notify } from "../notify";

/**
 * 배포 ↔ 요청 연동 (request_deployment_link 활용).
 * "어떤 요청이 어느 배포로 충족되었는가"를 추적해 완료 투명성을 닫는다(Phase 3).
 */
export const deploymentRouter = router({
  // 요청을 특정 배포로 반영 처리 (내부 전용).
  // 프로젝트 사이트에 deployment 행 생성 → request_deployment_link 연결 →
  // 요청 상태 DONE 전이(+변경이력) → 클라 조직 알림.
  markDeployed: internalProcedure
    .input(
      z.object({
        requestId: z.string().uuid(),
        version: z.string().min(1).max(100),
        notes: z.string().max(2000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user;
      return withTenant(u.tenantId, async (tx) => {
        const [req] = await tx<
          {
            status: string;
            organization_id: string;
            title: string;
            site_id: string | null;
          }[]
        >`
          SELECT r.status, r.organization_id, r.title, p.site_id
          FROM request r JOIN project p ON p.id = r.project_id
          WHERE r.id = ${input.requestId}::uuid
        `;
        if (!req) throw new TRPCError({ code: "NOT_FOUND", message: "요청을 찾을 수 없습니다." });
        if (!req.site_id) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "이 요청의 프로젝트에 연결된 사이트가 없어 배포를 기록할 수 없습니다.",
          });
        }

        // 배포는 사이트 단위 이벤트 — 같은 (site_id, version) 이면 재사용해 중복 배포 행을 막는다
        // (여러 요청이 같은 배포 vX.Y.Z 로 충족될 수 있고, 같은 요청에 재호출돼도 행이 늘지 않음).
        const [existing] = await tx<{ id: string }[]>`
          SELECT id FROM deployment
          WHERE site_id = ${req.site_id}::uuid AND version = ${input.version}
          ORDER BY deployed_at DESC NULLS LAST LIMIT 1
        `;
        let deploymentId: string;
        if (existing) {
          deploymentId = existing.id;
          if (input.notes) {
            await tx`UPDATE deployment SET notes = ${input.notes} WHERE id = ${deploymentId}::uuid`;
          }
        } else {
          const [dep] = await tx<{ id: string }[]>`
            INSERT INTO deployment (tenant_id, site_id, version, deployed_at, notes)
            VALUES (${u.tenantId}::uuid, ${req.site_id}::uuid, ${input.version}, now(), ${input.notes ?? null})
            RETURNING id
          `;
          deploymentId = dep!.id;
        }

        // 링크 생성 — 이미 연결돼 있으면 RETURNING 이 비어 newlyLinked=false (재호출 시 중복 알림 방지)
        const linked = await tx<{ request_id: string }[]>`
          INSERT INTO request_deployment_link (tenant_id, request_id, deployment_id)
          VALUES (${u.tenantId}::uuid, ${input.requestId}::uuid, ${deploymentId}::uuid)
          ON CONFLICT (request_id, deployment_id) DO NOTHING
          RETURNING request_id
        `;
        const newlyLinked = linked.length > 0;

        // 완료 전이 (이미 DONE/REJECTED 면 상태는 유지하되 배포 기록은 남김)
        if (req.status !== "DONE" && req.status !== "REJECTED") {
          await tx`UPDATE request SET status = 'DONE'::request_status WHERE id = ${input.requestId}::uuid`;
          await tx`
            INSERT INTO request_revision (tenant_id, request_id, changed_by_user_id, diff)
            VALUES (${u.tenantId}::uuid, ${input.requestId}::uuid, ${u.id}::uuid, ${sql.json([
              { field: "status", from: req.status, to: "DONE" },
              { field: "deployment", from: null, to: input.version },
            ])})
          `;
        }

        // 신규 연결일 때만 클라 조직 알림 (동일 배포로 재호출 시 중복 알림 방지)
        if (newlyLinked) {
          await notify(tx, u.tenantId, {
            audience: "ORG",
            organizationId: req.organization_id,
            title: `요청 반영 완료: ${req.title}`,
            body: `배포 ${input.version} 에 반영되었습니다.`,
            requestId: input.requestId,
          });
        }
        return { deploymentId, linked: newlyLinked };
      });
    }),

  // 요청에 연결된 배포 목록 (조직 가시성 검증)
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
          { id: string; version: string | null; deployed_at: Date | null; notes: string | null }[]
        >`
          SELECT d.id, d.version, d.deployed_at, d.notes
          FROM request_deployment_link l
          JOIN deployment d ON d.id = l.deployment_id
          WHERE l.request_id = ${input.requestId}::uuid
          ORDER BY d.deployed_at DESC NULLS LAST
        `;
      });
    }),

  // 요청↔배포 연결 해제 (내부 전용)
  unlink: internalProcedure
    .input(z.object({ requestId: z.string().uuid(), deploymentId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user;
      return withTenant(u.tenantId, async (tx) => {
        await tx`
          DELETE FROM request_deployment_link
          WHERE request_id = ${input.requestId}::uuid AND deployment_id = ${input.deploymentId}::uuid
        `;
        return { ok: true };
      });
    }),
});
