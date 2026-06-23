-- ─────────────────────────────────────────────────────────────
-- 런타임 애플리케이션 롤 (NON-superuser → RLS 적용 대상).
--
-- 중요: superuser 및 BYPASSRLS 롤은 RLS 정책을 우회한다(FORCE 여도 superuser는 면제).
-- 따라서 마이그레이션/시드는 소유자 롤(예: si)로, 런타임 앱은 반드시 이 si_app 롤로
-- 접속해야 멀티테넌트 격리가 실제로 강제된다.
--   - DIRECT_URL  → 소유자(si)        : 마이그레이션/시드 (DDL)
--   - DATABASE_URL→ si_app            : 런타임 앱 (RLS 강제)
-- ─────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'si_app') THEN
    CREATE ROLE si_app LOGIN PASSWORD 'si_app_pw'
      NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO si_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO si_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO si_app;

-- 이후 소유자가 만드는 객체도 자동 권한 부여
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO si_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO si_app;
