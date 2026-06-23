// 개발용 DB 초기화: public 스키마를 통째로 드롭 후 재생성. (운영 금지)
import postgres from "postgres";

const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) {
  console.error("✖ DATABASE_URL / DIRECT_URL 환경변수가 없습니다.");
  process.exit(1);
}
if (process.env.NODE_ENV === "production") {
  console.error("✖ NODE_ENV=production 에서는 reset 을 실행할 수 없습니다.");
  process.exit(1);
}

const sql = postgres(url, { onnotice: () => {}, max: 1 });
try {
  await sql.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  console.log("✔ public 스키마 초기화 완료. 이제 `pnpm db:migrate` 를 실행하세요.");
} catch (err) {
  console.error("✖ reset 실패:", err);
  process.exitCode = 1;
} finally {
  await sql.end();
}
