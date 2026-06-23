// US-004 E2E: PM 견적 생성(→QUOTED) → 클라이언트 승인(→APPROVED).
const BASE = process.env.BASE_URL || "http://localhost:3000";
let failures = 0;
const ok = (c, m) => { console.log(`${c ? "✔" : "✖"} ${m}`); if (!c) failures++; };

function makeClient() {
  const jar = new Map();
  const cookie = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  const absorb = (res) => {
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [p] = c.split(";"); const i = p.indexOf("="); jar.set(p.slice(0, i), p.slice(i + 1));
    }
  };
  return {
    async login(email, password) {
      const csrf = await fetch(`${BASE}/api/auth/csrf`); absorb(csrf);
      const { csrfToken } = await csrf.json();
      const r = await fetch(`${BASE}/api/auth/callback/credentials`, {
        method: "POST",
        headers: { cookie: cookie(), "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ csrfToken, email, password, callbackUrl: BASE }),
        redirect: "manual",
      });
      absorb(r);
      return [...jar.keys()].some((k) => k.includes("session-token"));
    },
    async get(path, input) {
      const url = `${BASE}/api/trpc/${path}?batch=1&input=${encodeURIComponent(JSON.stringify({ 0: { json: input ?? null } }))}`;
      const res = await fetch(url, { headers: { cookie: cookie() } });
      return (await res.json())[0]?.result?.data?.json;
    },
    async post(path, input) {
      const res = await fetch(`${BASE}/api/trpc/${path}?batch=1`, {
        method: "POST",
        headers: { cookie: cookie(), "content-type": "application/json" },
        body: JSON.stringify({ 0: { json: input } }),
      });
      const b = await res.json();
      if (b[0]?.error) throw new Error(b[0].error.json?.message ?? "trpc error");
      return b[0]?.result?.data?.json;
    },
  };
}

try {
  const pm = makeClient();
  ok(await pm.login("pm@acme.dev", "password123"), "PM 로그인");
  const projects = await pm.get("project.list");
  const projectId = projects[0].id;

  const req = await pm.post("request.create", {
    projectId, type: "NEW_DEV_PROPOSAL",
    title: "추가 결제수단(카카오페이) 연동", body: "카카오페이 결제 연동 추가 개발 요청",
  });
  ok(!!req?.id, "요청 생성");

  const quote = await pm.post("quote.create", {
    requestId: req.id, estimatedHours: 16, amount: 2400000, currency: "KRW", breakdown: [],
  });
  ok(!!quote?.id, "PM 견적 생성");

  const afterQuote = await pm.get("request.get", { id: req.id });
  ok(afterQuote?.request?.status === "QUOTED", `견적 후 상태 QUOTED (실제 ${afterQuote?.request?.status})`);

  // 클라이언트 승인
  const client = makeClient();
  ok(await client.login("client@goodshop.com", "password123"), "클라이언트 로그인");
  const clientQuotes = await client.get("quote.listByRequest", { requestId: req.id });
  ok(clientQuotes?.length >= 1, `클라이언트가 견적 조회 (${clientQuotes?.length})`);

  await client.post("quote.decide", { quoteId: quote.id, decision: "APPROVED" });
  const afterApprove = await client.get("request.get", { id: req.id });
  ok(afterApprove?.request?.status === "APPROVED", `승인 후 상태 APPROVED (실제 ${afterApprove?.request?.status})`);
  const ql = await client.get("quote.listByRequest", { requestId: req.id });
  ok(ql?.[0]?.status === "APPROVED", `견적 상태 APPROVED (실제 ${ql?.[0]?.status})`);

  // SENT 가드(하드닝): 이미 처리된 견적 재결정 시도 → 거부되어야 함
  let blocked = false;
  try {
    await client.post("quote.decide", { quoteId: quote.id, decision: "REJECTED" });
  } catch {
    blocked = true;
  }
  ok(blocked, "이미 처리된 견적 재결정 거부 (SENT 상태 가드)");

  console.log(failures === 0 ? "\n✅ US-004 견적 플로우 통과" : `\n❌ ${failures}건 실패`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error("✖ E2E 오류:", e.message);
  process.exitCode = 1;
}
