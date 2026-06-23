-- 인앱 알림. audience: INTERNAL(내부 담당자 전체) / ORG(특정 클라이언트 조직)
CREATE TABLE IF NOT EXISTS notification (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  organization_id  uuid REFERENCES organization(id) ON DELETE CASCADE,
  audience         text NOT NULL DEFAULT 'ORG',
  title            text NOT NULL,
  body             text,
  request_id       uuid REFERENCES request(id) ON DELETE CASCADE,
  read             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notification_tenant ON notification(tenant_id, created_at DESC);

ALTER TABLE notification ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON notification;
CREATE POLICY tenant_isolation ON notification
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON notification TO si_app;
