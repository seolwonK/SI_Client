import { sql, withTenant } from "@si/db";
import { widgetSubmitInput } from "@si/shared";
import { persistImageDataUrl } from "@si/storage";
import { enqueueTriage } from "@/server/queue";

function originHost(origin: string | null): string | null {
  if (!origin) return null;
  try {
    return new URL(origin).hostname;
  } catch {
    return null;
  }
}

function originAllowed(host: string | null, domain: string): boolean {
  if (!host) return false;
  if (host === domain || host.endsWith("." + domain)) return true;
  // 개발 편의: localhost 허용
  return host === "localhost" || host === "127.0.0.1";
}

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin ?? "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get("origin")) });
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const cors = corsHeaders(origin);
  const json = (body: unknown, status: number) =>
    Response.json(body, { status, headers: cors });

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "invalid json" }, 400);
  }

  const parsed = widgetSubmitInput.safeParse(payload);
  if (!parsed.success) {
    return json({ error: "validation", issues: parsed.error.flatten() }, 400);
  }
  const { widgetKey, title, comment, capture } = parsed.data;

  // 1) widget_key → 사이트/테넌트 해석 (RLS 우회 SECURITY DEFINER)
  const [site] = await sql<
    { tenant_id: string; site_id: string; organization_id: string; domain: string }[]
  >`SELECT * FROM widget_resolve(${widgetKey})`;
  if (!site) return json({ error: "invalid widget key" }, 401);

  // 2) Origin 화이트리스트 검증
  if (!originAllowed(originHost(origin), site.domain)) {
    return json({ error: "origin not allowed" }, 403);
  }

  // 3) 테넌트 컨텍스트에서 요청 + 요소캡처 생성
  const requestId = await withTenant(site.tenant_id, async (tx) => {
    const [project] = await tx<{ id: string }[]>`
      SELECT id FROM project
      WHERE organization_id = ${site.organization_id}::uuid
      ORDER BY (site_id = ${site.site_id}::uuid) DESC NULLS LAST, created_at ASC
      LIMIT 1
    `;
    if (!project) throw new Error("no project for organization");

    const [reqRow] = await tx<{ id: string }[]>`
      INSERT INTO request
        (tenant_id, project_id, organization_id, type, title, body, status, author_user_id)
      VALUES
        (${site.tenant_id}::uuid, ${project.id}::uuid, ${site.organization_id}::uuid,
         'CHANGE'::request_type, ${title}, ${comment}, 'RECEIVED'::request_status, NULL)
      RETURNING id
    `;
    const reqId = reqRow!.id;

    // 스크린샷(클라이언트 캡처 dataURL)이 있으면 객체 스토리지에 적재 후 attachment 로 저장하고 캡처에 연결.
    // 단일 요소(cssSelector)면 ELEMENT_SHOT, 영역 선택이면 ANNOTATED_IMG.
    // 스토리지 구성 시 s3_key 에는 객체 KEY 가, 미구성 시 dataURL 이 그대로 저장된다(폴백).
    let screenshotAttachmentId: string | null = null;
    if (capture.screenshotDataUrl) {
      const kind = capture.cssSelector ? "ELEMENT_SHOT" : "ANNOTATED_IMG";
      const s3Key = await persistImageDataUrl(capture.screenshotDataUrl, "captures");
      const [att] = await tx<{ id: string }[]>`
        INSERT INTO attachment (tenant_id, request_id, kind, s3_key, mime)
        VALUES (${site.tenant_id}::uuid, ${reqId}::uuid, ${kind}::attachment_kind,
                ${s3Key}, 'image/jpeg')
        RETURNING id
      `;
      screenshotAttachmentId = att!.id;
    }

    await tx`
      INSERT INTO element_capture
        (tenant_id, request_id, site_id, page_url, css_selector, xpath, text_snippet,
         bounding_box_pct, viewport, computed_styles, outer_html_snippet, dom_path_humanized,
         screenshot_attachment_id)
      VALUES
        (${site.tenant_id}::uuid, ${reqId}::uuid, ${site.site_id}::uuid, ${capture.pageUrl},
         ${capture.cssSelector ?? null}, ${capture.xpath ?? null}, ${capture.textSnippet ?? null},
         ${capture.boundingBoxPct ? sql.json(capture.boundingBoxPct) : null},
         ${capture.viewport ? sql.json(capture.viewport) : null},
         ${capture.computedStyles ? sql.json(capture.computedStyles) : null},
         ${capture.outerHtmlSnippet ?? null}, ${capture.domPathHumanized ?? null},
         ${screenshotAttachmentId}::uuid)
    `;
    return reqId;
  });

  await enqueueTriage(site.tenant_id, requestId);
  return json({ ok: true, requestId }, 201);
}
