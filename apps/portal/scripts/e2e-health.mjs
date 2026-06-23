// US-006 E2E: 사이트 헬스/배포 현황 + 즉시 점검.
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
  // 클라이언트도 자기 사이트 현황을 볼 수 있어야 함
  const client = makeClient();
  ok(await client.login("client@goodshop.com", "password123"), "클라이언트 로그인");
  const list = await client.get("health.list");
  ok(Array.isArray(list) && list.length >= 1, `사이트 현황 조회 (${list?.length})`);
  const site = list[0];
  ok(!!site?.latest, "최근 헬스 결과 존재");
  ok(site?.deployments?.length >= 2, `배포 이력 ${site?.deployments?.length}건`);
  ok(site?.recent?.length >= 6, `최근 점검 ${site?.recent?.length}건`);

  // 내부 즉시 점검 → 새 결과 적재
  const pm = makeClient();
  await pm.login("pm@acme.dev", "password123");
  const before = (await pm.get("health.list"))[0].recent.length;
  const checked = await pm.post("health.runCheck", { siteId: site.id });
  ok(typeof checked?.response_ms === "number", `즉시 점검 실행 (response_ms=${checked?.response_ms})`);
  const after = (await pm.get("health.list"))[0].recent.length;
  ok(after === before + 1, `점검 결과 1건 추가 (${before}→${after})`);

  console.log(failures === 0 ? "\n✅ US-006 헬스 대시보드 통과" : `\n❌ ${failures}건 실패`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (e) {
  console.error("✖ E2E 오류:", e.message);
  process.exitCode = 1;
}
