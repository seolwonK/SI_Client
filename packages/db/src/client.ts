import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL 환경변수가 설정되지 않았습니다.");
}

/**
 * 애플리케이션 공용 Postgres 풀.
 * 테넌트 범위 쿼리는 반드시 `withTenant()` 로 감싸 RLS 세션변수를 설정할 것.
 */
export const sql = postgres(url, {
  max: Number(process.env.PG_POOL_MAX ?? 10),
  idle_timeout: 20,
  connect_timeout: 10,
  onnotice: () => {},
});

export type Database = typeof sql;
export { postgres };
