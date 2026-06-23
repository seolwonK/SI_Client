-- ─────────────────────────────────────────────────────────────
-- 로그인 조회용 SECURITY DEFINER 함수.
--
-- 로그인 시점에는 테넌트를 모르므로(이메일로 전역 조회) RLS 컨텍스트를 설정할 수 없다.
-- 이 함수는 소유자(si) 권한으로 실행되어 RLS를 안전하게 우회하되, 정확히 일치하는
-- 이메일에 대해서만 인증에 필요한 최소 정보를 반환한다. 런타임 롤(si_app)에 EXECUTE 부여.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION auth_find_user(p_email text)
RETURNS TABLE (
  user_id          uuid,
  tenant_id        uuid,
  hashed_password  text,
  name             text,
  memberships      jsonb
)
SECURITY DEFINER
SET search_path = public
LANGUAGE sql
STABLE
AS $$
  SELECT
    u.id,
    u.tenant_id,
    u.hashed_password,
    u.name,
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'organizationId', m.organization_id,
          'role', m.role,
          'organizationName', o.name,
          'isInternal', o.is_internal
        )
      ) FILTER (WHERE m.id IS NOT NULL),
      '[]'::jsonb
    ) AS memberships
  FROM app_user u
  LEFT JOIN membership m ON m.user_id = u.id
  LEFT JOIN organization o ON o.id = m.organization_id
  WHERE lower(u.email) = lower(p_email)
  GROUP BY u.id
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION auth_find_user(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_find_user(text) TO si_app;
