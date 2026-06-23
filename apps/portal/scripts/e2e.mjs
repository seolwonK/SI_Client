// 런타임 E2E: Auth.js 로그인 → tRPC 로 요청 생성/조회/파생/상태변경 검증.
// 전제: `next start` 가 http://localhost:3000 에서 구동 중, DB 시드 완료.
const BASE = process.env.BASE_URL || "http://localhost:3000";

const jar = new Map();
const cookieHeader = () =>
  [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
const absorb = (res) => {
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [pair] = c.split(";");
    const idx = pair.indexOf("=");
    jar.set(pair.slice(0, idx), pair.slice(idx + 1));
  }
};

let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "✔" : "✖"} ${msg}`);
  if (!cond) failures++;
};

// superjson(batch) 헬퍼
const trpcGet = async (path, input) => {
  const url = `${BASE}/api/trpc/${path}?batch=1&input=${encodeURIComponent(
    JSON.stringify({ 0: { json: input ?? null } }),
  )}`;
  const res = await fetch(url, { headers: { cookie: cookieHeader() } });
  const body = await res.json();
  return body[0]?.result?.data?.json;
};
const trpcPost = async (path, input) => {
  const res = await fetch(`${BASE}/api/trpc/${path}?batch=1`, {
    method: "POST",
    headers: { cookie: cookieHeader(), "content-type": "application/json" },
    body: JSON.stringify({ 0: { json: input } }),
  });
  const body = await res.json();
  if (body[0]?.error) throw new Error(JSON.stringify(body[0].error.json?.message ?? body[0].error));
  return body[0]?.result?.data?.json;
};

try {
  // 1) CSRF
  const csrfRes = await fetch(`${BASE}/api/auth/csrf`);
  absorb(csrfRes);
  const { csrfToken } = await csrfRes.json();
  ok(!!csrfToken, "CSRF 토큰 획득");

  // 2) 로그인 (credentials)
  const loginRes = await fetch(`${BASE}/api/auth/callback/credentials`, {
    method: "POST",
    headers: { cookie: cookieHeader(), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      csrfToken,
      email: "pm@acme.dev",
      password: "password123",
      callbackUrl: `${BASE}/dashboard`,
    }),
    redirect: "manual",
  });
  absorb(loginRes);
  const hasSession = [...jar.keys()].some((k) => k.includes("session-token"));
  ok(hasSession, "PM 로그인 → 세션 쿠키 발급");

  // 3) 세션 확인
  const sessRes = await fetch(`${BASE}/api/auth/session`, { headers: { cookie: cookieHeader() } });
  const sess = await sessRes.json();
  ok(sess?.user?.email === "pm@acme.dev", `세션 사용자 = ${sess?.user?.email}`);
  ok(sess?.user?.isInternal === true, `PM 은 내부 사용자(isInternal=${sess?.user?.isInternal})`);

  // 4) 프로젝트 목록
  const projects = await trpcGet("project.list");
  ok(Array.isArray(projects) && projects.length >= 1, `프로젝트 조회 ${projects?.length}건`);
  const projectId = projects[0].id;

  // 5) 요청 생성
  const created = await trpcPost("request.create", {
    projectId,
    type: "GENERAL",
    title: "E2E 테스트 요청",
    body: "자동 검증으로 생성한 요청",
  });
  ok(!!created?.id, `요청 생성 (id=${created?.id?.slice(0, 8)}…)`);

  // 6) 파생 요청 생성 (트리)
  const child = await trpcPost("request.create", {
    projectId,
    type: "CHANGE",
    title: "E2E 파생 요청 (1-1)",
    body: "상위 요청에서 파생",
    parentId: created.id,
  });
  ok(!!child?.id, "파생 요청 생성");

  // 7) 상세 조회 + 트리 + 변경이력
  const detail = await trpcGet("request.get", { id: created.id });
  ok(detail?.request?.title === "E2E 테스트 요청", "상세 제목 일치");
  // 생성 직후엔 RECEIVED 이거나, 비동기 AI 트리아지가 이미 TRIAGED 로 전이했을 수 있음
  ok(
    ["RECEIVED", "TRIAGED"].includes(detail?.request?.status),
    `초기 상태 = ${detail?.request?.status} (RECEIVED 또는 자동 TRIAGED)`,
  );
  ok(detail?.children?.length === 1, `파생 요청 1건 연결됨 (실제 ${detail?.children?.length})`);
  ok(detail?.revisions?.length >= 1, "생성 시 변경이력 기록됨");

  // 8) 상태 변경 (내부 전용) → 이력 추가
  await trpcPost("request.updateStatus", { requestId: created.id, status: "IN_PROGRESS" });
  const detail2 = await trpcGet("request.get", { id: created.id });
  ok(detail2?.request?.status === "IN_PROGRESS", `상태 변경 반영 = ${detail2?.request?.status}`);
  ok(detail2?.revisions?.length >= 2, `상태변경 이력 누적 (${detail2?.revisions?.length}건)`);

  console.log(failures === 0 ? "\n✅ 런타임 E2E 전체 통과" : `\n❌ ${failures}건 실패`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (err) {
  console.error("✖ E2E 실패:", err.message);
  process.exitCode = 1;
}
