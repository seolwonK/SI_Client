-- ─────────────────────────────────────────────────────────────
-- 스키마. 모든 테넌트 범위 테이블에 tenant_id (RLS 격리 키, 005_rls.sql).
-- ─────────────────────────────────────────────────────────────

-- 테넌트 (SaaS 대비 루트). RLS 미적용(레지스트리).
CREATE TABLE IF NOT EXISTS tenant (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- 조직 (클라이언트 회사 / SI 내부조직)
CREATE TABLE IF NOT EXISTS organization (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name         text NOT NULL,
  is_internal  boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_org_tenant ON organization(tenant_id);

-- 사용자
CREATE TABLE IF NOT EXISTS app_user (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  email            text NOT NULL,
  hashed_password  text,
  name             text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, email)
);

-- 멤버십 (사용자 ↔ 조직, 롤)
CREATE TABLE IF NOT EXISTS membership (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  user_id          uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  role             role NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, organization_id)
);
CREATE INDEX IF NOT EXISTS idx_membership_user ON membership(tenant_id, user_id);

-- 클라이언트 라이브 사이트 (위젯 임베드 대상)
CREATE TABLE IF NOT EXISTS site (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  domain           text NOT NULL,
  widget_key       text NOT NULL UNIQUE,   -- 공개 임베드 키
  embed_secret     text NOT NULL,          -- 서명검증용(서버 보관)
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_site_tenant ON site(tenant_id);

-- 프로젝트
CREATE TABLE IF NOT EXISTS project (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  name             text NOT NULL,
  site_id          uuid REFERENCES site(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_project_tenant_org ON project(tenant_id, organization_id);

-- 요청 (★ 트리: parent_id 자기참조 + ltree path)
CREATE TABLE IF NOT EXISTS request (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  project_id       uuid NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  parent_id        uuid REFERENCES request(id) ON DELETE SET NULL,
  path             ltree,                                  -- 1.1.2 … 빠른 서브트리 조회
  type             request_type NOT NULL DEFAULT 'GENERAL',
  title            text NOT NULL,
  body             text NOT NULL DEFAULT '',
  status           request_status NOT NULL DEFAULT 'RECEIVED',
  priority         priority,
  author_user_id   uuid NOT NULL REFERENCES app_user(id),
  owner_user_id    uuid REFERENCES app_user(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_request_tenant_proj_status ON request(tenant_id, project_id, status);
CREATE INDEX IF NOT EXISTS idx_request_tenant_parent ON request(tenant_id, parent_id);
CREATE INDEX IF NOT EXISTS idx_request_path_gist ON request USING gist(path);

-- 변경이력 (append-only → "유실 0")
CREATE TABLE IF NOT EXISTS request_revision (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  request_id          uuid NOT NULL REFERENCES request(id) ON DELETE CASCADE,
  changed_by_user_id  uuid,
  diff                jsonb NOT NULL,        -- [{field, from, to}]
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_revision_request ON request_revision(tenant_id, request_id);

-- 엘리먼트 피커 산출물 (Phase 2 위젯)
CREATE TABLE IF NOT EXISTS element_capture (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  request_id               uuid NOT NULL REFERENCES request(id) ON DELETE CASCADE,
  site_id                  uuid REFERENCES site(id) ON DELETE SET NULL,
  page_url                 text,
  css_selector             text,           -- @medv/finder
  xpath                    text,           -- 폴백 앵커
  text_snippet             text,           -- 퍼지 재앵커
  bounding_box_pct         jsonb,          -- {xPct,yPct,wPct,hPct}
  viewport                 jsonb,          -- {w,h,dpr,scrollX,scrollY}
  computed_styles          jsonb,
  outer_html_snippet       text,
  dom_path_humanized       text,           -- "헤더 > 로그인 버튼"
  screenshot_attachment_id uuid,
  created_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_capture_request ON element_capture(tenant_id, request_id);

-- 첨부 (스크린샷/파일, S3)
CREATE TABLE IF NOT EXISTS attachment (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  request_id  uuid NOT NULL REFERENCES request(id) ON DELETE CASCADE,
  kind        attachment_kind NOT NULL,
  s3_key      text NOT NULL,
  mime        text,
  width       int,
  height      int,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_attachment_request ON attachment(tenant_id, request_id);

-- AI 트리아지 제안 (원본과 분리 저장 → 비파괴)
CREATE TABLE IF NOT EXISTS ai_triage (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  request_id           uuid NOT NULL REFERENCES request(id) ON DELETE CASCADE,
  model                text NOT NULL,
  suggested_type       request_type,
  suggested_project_id uuid,
  suggested_priority   priority,
  summary              text,
  suggested_tags       text[],
  confidence           real,
  accepted_by_user_id  uuid,
  raw_response         jsonb,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_triage_request ON ai_triage(tenant_id, request_id);

-- 중복/관련 링크
CREATE TABLE IF NOT EXISTS duplicate_link (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  request_id            uuid NOT NULL REFERENCES request(id) ON DELETE CASCADE,
  candidate_request_id  uuid NOT NULL REFERENCES request(id) ON DELETE CASCADE,
  score                 real,
  relation              dup_relation NOT NULL,
  confirmed_by_user_id  uuid,
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, candidate_request_id)
);

-- 임베딩 (pgvector) — 1:1 request
CREATE TABLE IF NOT EXISTS embedding (
  request_id  uuid PRIMARY KEY REFERENCES request(id) ON DELETE CASCADE,
  tenant_id   uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  vector      vector(1024)
);
-- 근사최근접 인덱스 (코사인). 데이터 적재 후 생성 권장이나 스캐폴드에선 미리 정의.
CREATE INDEX IF NOT EXISTS idx_embedding_vec ON embedding USING hnsw (vector vector_cosine_ops);

-- 코멘트 (재확인/논의)
CREATE TABLE IF NOT EXISTS comment (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  request_id      uuid NOT NULL REFERENCES request(id) ON DELETE CASCADE,
  author_user_id  uuid NOT NULL,
  body            text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_comment_request ON comment(tenant_id, request_id);

-- 견적 (Phase 2)
CREATE TABLE IF NOT EXISTS quote (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  request_id         uuid NOT NULL REFERENCES request(id) ON DELETE CASCADE,
  estimated_hours    real,
  amount             numeric(12,2),
  currency           text NOT NULL DEFAULT 'KRW',
  breakdown          jsonb,
  status             quote_status NOT NULL DEFAULT 'DRAFT',
  created_by_user_id uuid,
  valid_until        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_quote_request ON quote(tenant_id, request_id);

CREATE TABLE IF NOT EXISTS quote_approval (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  quote_id           uuid NOT NULL REFERENCES quote(id) ON DELETE CASCADE,
  decided_by_user_id uuid,
  decision           quote_status,
  signature          jsonb,
  decided_at         timestamptz NOT NULL DEFAULT now()
);

-- 배포/변경 이력 (Phase 3)
CREATE TABLE IF NOT EXISTS deployment (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  site_id      uuid NOT NULL REFERENCES site(id) ON DELETE CASCADE,
  version      text,
  deployed_at  timestamptz,
  notes        text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_deployment_site ON deployment(tenant_id, site_id);

-- 요청 ↔ 배포 연결 (어떤 요청이 어느 배포로 충족)
CREATE TABLE IF NOT EXISTS request_deployment_link (
  tenant_id      uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  request_id     uuid NOT NULL REFERENCES request(id) ON DELETE CASCADE,
  deployment_id  uuid NOT NULL REFERENCES deployment(id) ON DELETE CASCADE,
  PRIMARY KEY (request_id, deployment_id)
);

-- 사이트 헬스 결과 (Phase 3 합성 모니터링)
CREATE TABLE IF NOT EXISTS health_result (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  site_id       uuid NOT NULL REFERENCES site(id) ON DELETE CASCADE,
  checked_at    timestamptz NOT NULL DEFAULT now(),
  uptime_ok     boolean,
  response_ms   int,
  tests_passed  int,
  tests_failed  int,
  details       jsonb
);
CREATE INDEX IF NOT EXISTS idx_health_site ON health_result(tenant_id, site_id, checked_at DESC);
