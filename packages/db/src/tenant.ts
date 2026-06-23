import type postgres from "postgres";
import { sql } from "./client";

/** 트랜잭션 범위 SQL 핸들 (RLS 세션변수가 설정된 상태) */
export type TenantSql = postgres.TransactionSql<Record<string, never>>;

/**
 * 테넌트 범위 트랜잭션을 실행한다.
 * 트랜잭션 시작 직후 `app.tenant_id` 를 SET LOCAL 하여, 안에서 도는 모든 쿼리가
 * Postgres RLS 정책에 의해 해당 테넌트의 행만 보이도록 강제한다.
 *
 * @example
 * const rows = await withTenant(tenantId, (tx) =>
 *   tx`SELECT * FROM request WHERE project_id = ${projectId}`
 * );
 */
export async function withTenant<T>(
  tenantId: string,
  fn: (tx: TenantSql) => Promise<T>,
): Promise<T> {
  return sql.begin(async (tx) => {
    // is_local = true → SET LOCAL (트랜잭션 종료 시 자동 해제)
    await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    return fn(tx as unknown as TenantSql);
  }) as Promise<T>;
}
