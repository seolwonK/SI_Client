// 순수 SQL 마이그레이션 러너. sql/*.sql 을 정렬 순서대로 1회씩 적용하고 _migrations 에 기록.
import postgres from "postgres";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const sqlDir = join(__dirname, "..", "sql");
const url = process.env.DIRECT_URL || process.env.DATABASE_URL;

if (!url) {
  console.error("✖ DATABASE_URL / DIRECT_URL 환경변수가 없습니다. (.env 확인)");
  process.exit(1);
}

const sql = postgres(url, { onnotice: () => {}, max: 1 });

try {
  await sql`CREATE TABLE IF NOT EXISTS _migrations (
    name text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`;

  const files = (await readdir(sqlDir)).filter((f) => f.endsWith(".sql")).sort();
  let applied = 0;

  for (const file of files) {
    const [{ exists }] = await sql`
      SELECT EXISTS(SELECT 1 FROM _migrations WHERE name = ${file}) AS exists`;
    if (exists) {
      console.log(`• skip   ${file}`);
      continue;
    }
    const content = await readFile(join(sqlDir, file), "utf8");
    await sql.unsafe(content);
    await sql`INSERT INTO _migrations (name) VALUES (${file})`;
    console.log(`✔ apply  ${file}`);
    applied++;
  }

  console.log(`\n완료: ${applied}개 마이그레이션 적용 (${files.length}개 중).`);
} catch (err) {
  console.error("✖ 마이그레이션 실패:", err);
  process.exitCode = 1;
} finally {
  await sql.end();
}
