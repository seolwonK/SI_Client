// US-005 E2E: 위젯 캡처 API. widgetKey+Origin 검증 → request+element_capture 생성.
// 전제: portal(3000) 구동 중. DB 직접조회는 소유자(DIRECT_URL, RLS 우회)로 검증.
import postgres from "postgres";

const PORTAL = process.env.PORTAL_URL || "http://localhost:3000";
const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
const sql = postgres(url, { onnotice: () => {}, max: 1 });

let failures = 0;
const ok = (c, m) => { console.log(`${c ? "✔" : "✖"} ${m}`); if (!c) failures++; };

const capture = {
  pageUrl: "https://goodshop.example.com/checkout",
  cssSelector: "#pay-btn",
  xpath: "/html/body[1]/main[1]/button[1]",
  textSnippet: "결제하기",
  boundingBoxPct: { xPct: 40, yPct: 80, wPct: 20, hPct: 6 },
  viewport: { w: 1440, h: 900, dpr: 2, scrollX: 0, scrollY: 200 },
  computedStyles: { color: "#fff", backgroundColor: "#4f46e5", fontSize: "16px" },
  outerHtmlSnippet: "<button id='pay-btn'>결제하기</button>",
  domPathHumanized: "main > button#pay-btn",
  screenshotDataUrl: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAEBAQ==",
};

const post = (key, origin) =>
  fetch(`${PORTAL}/api/widget/captures`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ widgetKey: key, title: "결제 버튼 색상 변경", comment: "더 잘 보이게", capture }),
  });

try {
  const [site] = await sql`SELECT widget_key, domain, tenant_id FROM site LIMIT 1`;
  ok(!!site, `시드 사이트 widget_key 확보 (${site?.domain})`);

  // 1) 정상 캡처
  const good = await post(site.widget_key, `https://${site.domain}`);
  const goodBody = await good.json();
  ok(good.status === 201 && goodBody.ok, `정상 캡처 201 (실제 ${good.status})`);
  ok(!!goodBody.requestId, "requestId 반환");

  // DB 검증 (소유자 조회, RLS 우회)
  const [reqRow] = await sql`SELECT id, title, type, author_user_id FROM request WHERE id = ${goodBody.requestId}::uuid`;
  ok(!!reqRow && reqRow.author_user_id === null, "요청 생성됨 (author_user_id NULL = 위젯)");
  const [cap] = await sql`SELECT css_selector, page_url, screenshot_attachment_id FROM element_capture WHERE request_id = ${goodBody.requestId}::uuid`;
  ok(cap?.css_selector === "#pay-btn", `element_capture 저장됨 (selector=${cap?.css_selector})`);

  // 스크린샷 → attachment 저장 + element_capture 연결 검증
  const [att] = await sql`SELECT id, kind, mime FROM attachment WHERE request_id = ${goodBody.requestId}::uuid`;
  ok(!!att && att.kind === "ELEMENT_SHOT" && att.mime === "image/jpeg", `스크린샷 attachment 생성 (kind=${att?.kind})`);
  ok(!!cap?.screenshot_attachment_id && cap.screenshot_attachment_id === att?.id, "element_capture.screenshot_attachment_id 연결됨");

  // 2) 잘못된 widgetKey → 401
  const badKey = await post("wk_invalid_xxxxx", `https://${site.domain}`);
  ok(badKey.status === 401, `잘못된 키 거부 401 (실제 ${badKey.status})`);

  // 3) 잘못된 Origin → 403
  const badOrigin = await post(site.widget_key, "https://evil.example.org");
  ok(badOrigin.status === 403, `등록 외 Origin 거부 403 (실제 ${badOrigin.status})`);

  // 4) US-D2: request.get 가 요소 캡처를 반환하는지 (PM 로그인 후 tRPC)
  const jar = new Map();
  const ck = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  const absorb = (r) => {
    for (const c of r.headers.getSetCookie?.() ?? []) {
      const [p] = c.split(";"); const i = p.indexOf("="); jar.set(p.slice(0, i), p.slice(i + 1));
    }
  };
  const csrf = await fetch(`${PORTAL}/api/auth/csrf`); absorb(csrf);
  const { csrfToken } = await csrf.json();
  await fetch(`${PORTAL}/api/auth/callback/credentials`, {
    method: "POST",
    headers: { cookie: ck(), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrfToken, email: "pm@acme.dev", password: "password123", callbackUrl: PORTAL }),
    redirect: "manual",
  }).then(absorb);
  const getUrl = `${PORTAL}/api/trpc/request.get?batch=1&input=${encodeURIComponent(JSON.stringify({ 0: { json: { id: goodBody.requestId } } }))}`;
  const detail = (await (await fetch(getUrl, { headers: { cookie: ck() } })).json())[0]?.result?.data?.json;
  ok(detail?.elementCaptures?.length >= 1, `request.get 에 요소 캡처 노출 (${detail?.elementCaptures?.length})`);
  ok(detail?.elementCaptures?.[0]?.css_selector === "#pay-btn", `캡처 셀렉터 일치 (${detail?.elementCaptures?.[0]?.css_selector})`);
  const shotUrl = detail?.elementCaptures?.[0]?.screenshot_url;
  ok(typeof shotUrl === "string" && shotUrl.startsWith("data:image"), `request.get 에 screenshot_url 노출 (${(shotUrl ?? "").slice(0, 16)})`);

  console.log(failures === 0 ? "\n✅ US-005/D2 위젯 캡처 + 상세 노출 통과" : `\n❌ ${failures}건 실패`);
} catch (e) {
  console.error("✖ E2E 오류:", e);
  failures++;
} finally {
  await sql.end({ timeout: 5 });
  process.exitCode = failures === 0 ? 0 : 1;
}
