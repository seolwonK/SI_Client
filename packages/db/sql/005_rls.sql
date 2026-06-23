-- ─────────────────────────────────────────────────────────────
-- Row-Level Security: 멀티테넌트 물리 격리.
-- 런타임은 매 트랜잭션 시작 시 SELECT set_config('app.tenant_id', <uuid>, true) 를 호출.
-- (src/tenant.ts 의 withTenant 헬퍼)
--
-- FORCE 를 거는 이유: 테이블 owner(애플리케이션 접속 롤)도 정책 적용 대상이 되게 함.
-- 정책 미설정(NULL) 시 current_setting(..., true) = NULL → 어떤 행도 매칭 안 됨(기본 거부).
-- ─────────────────────────────────────────────────────────────

DO $$
DECLARE
  t text;
  scoped text[] := ARRAY[
    'organization','app_user','membership','site','project','request',
    'request_revision','element_capture','attachment','ai_triage',
    'duplicate_link','embedding','comment','quote','quote_approval',
    'deployment','request_deployment_link','health_result'
  ];
BEGIN
  FOREACH t IN ARRAY scoped LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I;', t);
    EXECUTE format($f$
      CREATE POLICY tenant_isolation ON %I
        USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
        WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
    $f$, t);
  END LOOP;
END $$;
