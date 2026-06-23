// US-003 E2E: 요청 생성 → 워커 트리아지 → AI 제안 노출 → PM 승인 반영.
// 전제: portal(3000) + workers 구동 중, DB/Redis 가동.
const BASE = process.env.BASE_URL || "http://localhost:3000";
const jar = new Map();
const cookieHeader = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
const absorb = (res) => {
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [pair] = c.split(";");
    const i = pair.indexOf("=");
    jar.set(pair.slice(0, i), pair.slice(i + 1));
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, m) => { console.log(`${c ? "✔" : "✖"} ${m}`); if (!c) failures++; };

const trpcGet = async (path, input) => {
  const url = `${BASE}/api/trpc/${path}?batch=1&input=${encodeURIComponent(JSON.stringify({ 0: { json: input ?? null } }))}`;
  const res = await fetch(url, { headers: { cookie: cookieHeader() } });
  return (await res.json())[0]?.result?.data?.json;
};
const trpcPost = async (path, input) => {
  const res = await fetch(`${BASE}/api/trpc/${path}?batch=1`, {
    method: "POST",
    headers: { cookie: cookieHeader(), "content-type": "application/json" },
    body: JSON.stringify({ 0: { json: input } }),
  });
  const body = await res.json();
  if (body[0]?.error) throw new Error(body[0].error.json?.message ?? "trpc error");
  return body[0]?.result?.data?.json;
};

try {
  const csrf = await fetch(`${BASE}/api/auth/csrf`); absorb(csrf);
  const { csrfToken } = await csrf.json();
  const login = await fetch(`${BASE}/api/auth/callback/credentials`, {
    method: "POST",
    headers: { cookie: cookieHeader(), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrfToken, email: "pm@acme.dev", password: "password123", callbackUrl: BASE }),
    redirect: "manual",
  });
  absorb(login);
  ok([...jar.keys()].some((k) => k.includes("session-token")), "PM 로그인");

  const projects = await trpcGet("project.list");
  const projectId = projects[0].id;

  const created = await trpcPost("request.create", {
    projectId,
    type: "GENERAL",
    title: "체크아웃 결제가 안 되는 긴급 장애",
    body: "결제 버튼을 눌러도 반응이 없습니다. 긴급 수정 부탁드립니다.",
  });
  ok(!!created?.id, "요청 생성 (triage enqueue)");

  // 워커 트리아지 비동기 완료까지 폴링 (제안 노출 + 상태 전이가 모두 반영된 종단 상태)
  let detail = null;
  for (let i = 0; i < 30; i++) {
    detail = await trpcGet("request.get", { id: created.id });
    if (detail?.aiTriage && detail?.request?.status === "TRIAGED") break;
    await sleep(500);
  }
  ok(!!detail?.aiTriage, "AI 제안이 request.get 에 노출됨");
  ok(detail?.aiTriage?.suggested_priority === "URGENT", `AI 우선순위 제안 = ${detail?.aiTriage?.suggested_priority}`);
  ok(detail?.request?.status === "TRIAGED", `상태 TRIAGED (실제 ${detail?.request?.status})`);

  // PM 승인 → 요청에 반영
  await trpcPost("request.acceptTriage", { requestId: created.id, triageId: detail.aiTriage.id });
  const after = await trpcGet("request.get", { id: created.id });
  ok(after?.request?.priority === "URGENT", `승인 후 요청 우선순위 반영 = ${after?.request?.priority}`);
  ok(!!after?.aiTriage?.accepted_by_user_id, "AI 제안 accepted_by 기록됨");

  console.log(failures === 0 ? "\n✅ US-003 AI 승인 플로우 통과" : `\n❌ ${failures}건 실패`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error("✖ E2E 오류:", e.message);
  process.exitCode = 1;
}
