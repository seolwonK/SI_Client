import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { withTenant } from "@si/db";
import { resolveImageUrl } from "@si/storage";
import { convertToDesignDoc } from "@si/design-import";
import { urlBlockReason, hostMatchesAnyDomain } from "@si/shared";
import type { PageSnapshot, SnapshotNode, DesignDoc } from "@si/shared";
import { router, protectedProcedure } from "../trpc";
import { enqueueSnapshot } from "../queue";

/** postgres.js 가 jsonb 를 문자열로 돌려줄 수 있어 방어적으로 파싱 */
function asObj<T>(v: T | string | null): T | null {
  if (v == null) return null;
  return typeof v === "string" ? (JSON.parse(v) as T) : v;
}

/** 사용자 URL 파싱 + SSRF 구문 검증(스킴/내부망/로컬 차단). 통과 시 URL 반환 */
function parseSafeUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new TRPCError({ code: "BAD_REQUEST", message: "URL 형식이 올바르지 않습니다." });
  }
  const reason = urlBlockReason(url);
  if (reason) throw new TRPCError({ code: "BAD_REQUEST", message: reason });
  return url;
}

/** nodePath(자식 인덱스 배열)로 스냅샷 트리에서 서브트리 선택 */
function pickNode(root: SnapshotNode, path?: number[]): SnapshotNode {
  let node = root;
  for (const idx of path ?? []) {
    const next = node.children[idx];
    if (!next) throw new TRPCError({ code: "BAD_REQUEST", message: "잘못된 요소 경로입니다." });
    node = next;
  }
  return node;
}

export const designRouter = router({
  // URL 입력 → 스냅샷 행 생성 + 캡처 잡 enqueue
  createSnapshot: protectedProcedure
    .input(z.object({ pageUrl: z.string().url(), siteId: z.string().uuid().optional() }))
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user;
      const url = parseSafeUrl(input.pageUrl); // SSRF: 스킴/내부망/로컬 차단
      const created = await withTenant(u.tenantId, async (tx) => {
        // 자사 사이트 전제: 등록된 사이트 도메인(또는 그 서브도메인)으로만 임포트 허용.
        // RLS 로 테넌트 소유 site 만 조회됨. siteId 지정 시 해당 사이트로 한정.
        const sites = input.siteId
          ? await tx<{ domain: string }[]>`SELECT domain FROM site WHERE id = ${input.siteId}::uuid`
          : await tx<{ domain: string }[]>`SELECT domain FROM site`;
        if (input.siteId && sites.length === 0)
          throw new TRPCError({ code: "NOT_FOUND", message: "사이트를 찾을 수 없습니다." });
        const domains = sites.map((s) => s.domain);
        if (domains.length === 0)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "등록된 사이트가 없습니다. 사이트를 먼저 등록한 뒤 임포트하세요.",
          });
        if (!hostMatchesAnyDomain(url.hostname, domains))
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "등록된 자사 사이트 도메인만 임포트할 수 있습니다.",
          });

        const [row] = await tx<{ id: string }[]>`
          INSERT INTO site_snapshot (tenant_id, site_id, page_url, status, created_by_user_id)
          VALUES (${u.tenantId}::uuid, ${input.siteId ?? null}::uuid, ${input.pageUrl}, 'PENDING', ${u.id}::uuid)
          RETURNING id`;
        return row!;
      });
      await enqueueSnapshot(u.tenantId, created.id);
      return { id: created.id };
    }),

  getSnapshot: protectedProcedure
    .input(z.object({ id: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const u = ctx.user;
      const rows = await withTenant(u.tenantId, (tx) =>
        tx<
          {
            id: string;
            page_url: string;
            status: string;
            tree: PageSnapshot | null;
            screenshot_s3_key: string | null;
            error: string | null;
            created_at: Date;
          }[]
        >`SELECT id, page_url, status, tree, screenshot_s3_key, error, created_at
          FROM site_snapshot WHERE id = ${input.id}::uuid`,
      );
      const row = rows[0];
      if (!row) throw new TRPCError({ code: "NOT_FOUND" });
      // screenshot_s3_key(객체 KEY 또는 폴백 dataURL) → 표시가능 URL 로 해석해 반환
      return {
        ...row,
        tree: asObj<PageSnapshot>(row.tree),
        screenshot_s3_key: await resolveImageUrl(row.screenshot_s3_key),
      };
    }),

  listSnapshots: protectedProcedure.query(async ({ ctx }) => {
    const u = ctx.user;
    return withTenant(u.tenantId, (tx) =>
      tx<{ id: string; page_url: string; status: string; created_at: Date }[]>`
        SELECT id, page_url, status, created_at FROM site_snapshot
        ORDER BY created_at DESC LIMIT 30`,
    );
  }),

  // 선택 서브트리 → DesignDoc 변환 + 저장
  convert: protectedProcedure
    .input(
      z.object({
        snapshotId: z.string().uuid(),
        nodePath: z.array(z.number().int()).optional(),
        name: z.string().optional(),
        requestId: z.string().uuid().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user;
      return withTenant(u.tenantId, async (tx) => {
        const [snap] = await tx<{ tree: PageSnapshot | null; page_url: string }[]>`
          SELECT tree, page_url FROM site_snapshot WHERE id = ${input.snapshotId}::uuid`;
        if (!snap) throw new TRPCError({ code: "NOT_FOUND", message: "스냅샷을 찾을 수 없습니다." });
        const tree = asObj<PageSnapshot>(snap.tree);
        if (!tree) throw new TRPCError({ code: "BAD_REQUEST", message: "캡처가 아직 준비되지 않았습니다." });

        const node = pickNode(tree.root, input.nodePath);
        const doc: DesignDoc = convertToDesignDoc(node, input.name ?? snap.page_url);

        const [row] = await tx<{ id: string }[]>`
          INSERT INTO design_doc (tenant_id, snapshot_id, request_id, name, doc, created_by_user_id)
          VALUES (${u.tenantId}::uuid, ${input.snapshotId}::uuid, ${input.requestId ?? null}::uuid,
                  ${doc.name}, ${JSON.stringify(doc)}::jsonb, ${u.id}::uuid)
          RETURNING id`;
        return { id: row!.id, doc };
      });
    }),

  getDesignDoc: protectedProcedure
    .input(z.object({ id: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const u = ctx.user;
      const rows = await withTenant(u.tenantId, (tx) =>
        tx<{ id: string; name: string; doc: DesignDoc; snapshot_id: string | null; created_at: Date }[]>`
          SELECT id, name, doc, snapshot_id, created_at FROM design_doc WHERE id = ${input.id}::uuid`,
      );
      const row = rows[0];
      if (!row) throw new TRPCError({ code: "NOT_FOUND" });
      return { ...row, doc: asObj<DesignDoc>(row.doc)! };
    }),
});
