// US-007 E2E: 새 요청→내부 알림, 상태변경→클라 알림, 모두읽음.
const BASE = process.env.BASE_URL || "http://localhost:3000";
let failures = 0;
const ok = (c, m) => { console.log(`${c ? "✔" : "✖"} ${m}`); if (!c) failures++; };

function makeClient() {
  const jar = new Map();
  const cookie = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  const absorb = (r) => { for (const c of r.headers.getSetCookie?.() ?? []) { const [p] = c.split(";"); const i = p.indexOf("="); jar.set(p.slice(0, i), p.slice(i + 1)); } };
  return {
    async login(email, password) {
      const csrf = await fetch(`${BASE}/api/auth/csrf`); absorb(csrf);
      const { csrfToken } = await csrf.json();
      const r = await fetch(`${BASE}/api/auth/callback/credentials`, {
        method: "POST", headers: { cookie: cookie(), "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ csrfToken, email, password, callbackUrl: BASE }), redirect: "manual",
      });
      absorb(r);
      return [...jar.keys()].some((k) => k.includes("session-token"));
    },
    async get(path, input) {
      const url = `${BASE}/api/trpc/${path}?batch=1&input=${encodeURIComponent(JSON.stringify({ 0: { json: input ?? null } }))}`;
      return (await (await fetch(url, { headers: { cookie: cookie() } })).json())[0]?.result?.data?.json;
    },
    async post(path, input) {
      const res = await fetch(`${BASE}/api/trpc/${path}?batch=1`, {
        method: "POST", headers: { cookie: cookie(), "content-type": "application/json" },
        body: JSON.stringify({ 0: { json: input } }),
      });
      const b = await res.json();
      if (b[0]?.error) throw new Error(b[0].error.json?.message ?? "trpc error");
      return b[0]?.result?.data?.json;
    },
  };
}

try {
  const tag = "ALARM-TEST-" + Math.floor(performance.now());
  const pm = makeClient();
  await pm.login("pm@acme.dev", "password123");
  const projectId = (await pm.get("project.list"))[0].id;

  const req = await pm.post("request.create", { projectId, type: "GENERAL", title: tag, body: "알림 테스트" });
  ok(!!req?.id, "요청 생성");

  const pmList = await pm.get("notification.list");
  ok(pmList.some((n) => n.title.includes(tag)), "내부 담당자에게 '새 요청 접수' 알림 생성");

  // 상태 변경 → 클라이언트 조직 알림
  await pm.post("request.updateStatus", { requestId: req.id, status: "IN_REVIEW" });

  const client = makeClient();
  await client.login("client@goodshop.com", "password123");
  const clientList = await client.get("notification.list");
  ok(clientList.some((n) => n.title.includes("상태 변경") && n.title.includes(tag)), "클라이언트에게 '상태 변경' 알림 생성");

  const beforeUnread = await client.get("notification.unreadCount");
  ok(beforeUnread >= 1, `클라 미읽음 ${beforeUnread}건`);
  await client.post("notification.markAllRead");
  const afterUnread = await client.get("notification.unreadCount");
  ok(afterUnread === 0, `모두 읽음 후 0건 (실제 ${afterUnread})`);

  console.log(failures === 0 ? "\n✅ US-007 알림 플로우 통과" : `\n❌ ${failures}건 실패`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error("✖ E2E 오류:", e.message);
  process.exitCode = 1;
}
