-- ─────────────────────────────────────────────────────────────
-- 위젯(요소 피커) 지원.
-- 1) 위젯 캡처는 로그인 사용자 없이 들어올 수 있으므로 author_user_id 를 NULL 허용.
-- 2) 위젯 인증: widget_key 로 사이트/테넌트를 RLS 우회 조회 (SECURITY DEFINER).
--    런타임(si_app)은 테넌트를 모른 채 키만 가지고 호출 → 해석 후 withTenant 진입.
-- ─────────────────────────────────────────────────────────────
ALTER TABLE request ALTER COLUMN author_user_id DROP NOT NULL;

CREATE OR REPLACE FUNCTION widget_resolve(p_key text)
RETURNS TABLE (
  tenant_id        uuid,
  site_id          uuid,
  organization_id  uuid,
  domain           text
)
SECURITY DEFINER
SET search_path = public
LANGUAGE sql
STABLE
AS $$
  SELECT s.tenant_id, s.id, s.organization_id, s.domain
  FROM site s
  WHERE s.widget_key = p_key
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION widget_resolve(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION widget_resolve(text) TO si_app;
