-- 디자인 임포트: 사이트 스냅샷(PageSnapshot) + 변환된 편집가능 디자인(DesignDoc)
CREATE TABLE IF NOT EXISTS site_snapshot (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  site_id            uuid REFERENCES site(id) ON DELETE SET NULL,
  page_url           text NOT NULL,
  status             text NOT NULL DEFAULT 'PENDING',  -- PENDING | READY | FAILED
  tree               jsonb,                            -- PageSnapshot (노드 트리 + computed + rect)
  screenshot_s3_key  text,
  error              text,
  created_by_user_id uuid,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_snapshot_tenant ON site_snapshot(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS design_doc (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  snapshot_id        uuid REFERENCES site_snapshot(id) ON DELETE CASCADE,
  request_id         uuid REFERENCES request(id) ON DELETE SET NULL,
  name               text NOT NULL,
  doc                jsonb NOT NULL,                   -- DesignDoc IR
  created_by_user_id uuid,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_designdoc_tenant ON design_doc(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_designdoc_snapshot ON design_doc(snapshot_id);

DO $$
DECLARE
  t text;
  scoped text[] := ARRAY['site_snapshot', 'design_doc'];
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
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO si_app;', t);
  END LOOP;
END $$;
