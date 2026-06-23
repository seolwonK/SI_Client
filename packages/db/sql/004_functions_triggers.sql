-- ── updated_at 자동 갱신 ──
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_request_updated_at ON request;
CREATE TRIGGER trg_request_updated_at
  BEFORE UPDATE ON request
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── 요청 트리 ltree path 자동 유지 ──
-- ltree 라벨은 [A-Za-z0-9_]만 허용 → uuid 하이픈을 _ 로 치환.
-- 기본값(gen_random_uuid)은 BEFORE INSERT 트리거 이전에 적용되므로 NEW.id 사용 가능.
CREATE OR REPLACE FUNCTION set_request_path() RETURNS trigger AS $$
DECLARE
  parent_path ltree;
  label text := replace(NEW.id::text, '-', '_');
BEGIN
  IF NEW.parent_id IS NULL THEN
    NEW.path := text2ltree(label);
  ELSE
    SELECT path INTO parent_path FROM request WHERE id = NEW.parent_id;
    IF parent_path IS NULL THEN
      NEW.path := text2ltree(label);
    ELSE
      NEW.path := parent_path || text2ltree(label);
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_request_set_path ON request;
CREATE TRIGGER trg_request_set_path
  BEFORE INSERT ON request
  FOR EACH ROW EXECUTE FUNCTION set_request_path();
