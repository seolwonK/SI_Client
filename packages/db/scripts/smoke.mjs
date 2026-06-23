// 스모크 테스트: ltree 트리 경로 + RLS 멀티테넌트 격리 검증.
import postgres from "postgres";

const url = process.env.DATABASE_URL || process.env.DIRECT_URL;
const sql = postgres(url, { onnotice: () => {}, max: 1 });

let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "✔" : "✖"} ${msg}`);
  if (!cond) failures++;
};

try {
  const [t] = await sql`SELECT id FROM tenant WHERE name = 'Acme SI' LIMIT 1`;
  const tenantId = t.id;

  // 1) 테넌트 컨텍스트에서 요청 트리 확인
  const rows = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    return tx`SELECT id, parent_id, path::text AS path, title FROM request ORDER BY path`;
  });
  ok(rows.length === 3, `요청 3건 조회됨 (실제 ${rows.length})`);

  const root = rows.find((r) => r.parent_id === null);
  const children = rows.filter((r) => r.parent_id !== null);
  ok(!!root && root.path && !root.path.includes("."), `루트 path 단일 라벨: ${root?.path}`);
  ok(
    children.length === 2 && children.every((c) => c.path.startsWith(root.path + ".")),
    `자식 2건이 루트 경로 하위(1-1, 1-2): ${children.map((c) => c.path).join(" , ")}`,
  );

  // 2) ltree 서브트리 질의 (root 의 모든 자손)
  const desc = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    return tx`SELECT count(*)::int AS n FROM request WHERE path <@ ${root.path}::ltree`;
  });
  ok(desc[0].n === 3, `루트 서브트리(자신+자손) 3건 (실제 ${desc[0].n})`);

  // 3) RLS: 잘못된 테넌트로는 0건
  const wrong = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.tenant_id', ${"00000000-0000-0000-0000-000000000000"}, true)`;
    return tx`SELECT count(*)::int AS n FROM request`;
  });
  ok(wrong[0].n === 0, `타 테넌트 컨텍스트에서 요청 0건 (RLS 격리, 실제 ${wrong[0].n})`);

  // 4) RLS: 컨텍스트 미설정이면 0건 (기본 거부)
  const none = await sql.begin(async (tx) => {
    return tx`SELECT count(*)::int AS n FROM request`;
  });
  ok(none[0].n === 0, `테넌트 미설정 시 요청 0건 (기본 거부, 실제 ${none[0].n})`);

  console.log(failures === 0 ? "\n✅ 모든 스모크 테스트 통과" : `\n❌ ${failures}건 실패`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (err) {
  console.error("✖ 스모크 실패:", err);
  process.exitCode = 1;
} finally {
  await sql.end();
}
