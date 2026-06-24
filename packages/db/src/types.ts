// DB 행 타입 (SQL 스키마와 1:1). raw SQL 결과에 타입을 입히는 데 사용.

export type Role = "CLIENT_USER" | "INTERNAL_PM" | "INTERNAL_DEV" | "ADMIN";
export type RequestType = "GENERAL" | "CHANGE" | "NEW_DEV_PROPOSAL";
export type RequestStatus =
  | "RECEIVED"
  | "TRIAGED"
  | "IN_REVIEW"
  | "QUOTED"
  | "APPROVED"
  | "IN_PROGRESS"
  | "DONE"
  | "REJECTED";
export type Priority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type AttachmentKind =
  | "ELEMENT_SHOT"
  | "FULLPAGE_SHOT"
  | "FILE"
  | "ANNOTATED_IMG";
export type QuoteStatus =
  | "DRAFT"
  | "SENT"
  | "APPROVED"
  | "REJECTED"
  | "EXPIRED";
export type DupRelation = "DUPLICATE" | "RELATED";

export interface Tenant {
  id: string;
  name: string;
  created_at: Date;
}

export interface Organization {
  id: string;
  tenant_id: string;
  name: string;
  is_internal: boolean;
  created_at: Date;
}

export interface AppUser {
  id: string;
  tenant_id: string;
  email: string;
  hashed_password: string | null;
  name: string | null;
  created_at: Date;
}

export interface Membership {
  id: string;
  tenant_id: string;
  user_id: string;
  organization_id: string;
  role: Role;
  created_at: Date;
}

export interface Site {
  id: string;
  tenant_id: string;
  organization_id: string;
  domain: string;
  widget_key: string;
  embed_secret: string;
  created_at: Date;
}

export interface Project {
  id: string;
  tenant_id: string;
  organization_id: string;
  name: string;
  site_id: string | null;
  created_at: Date;
}

export interface Request {
  id: string;
  tenant_id: string;
  project_id: string;
  organization_id: string;
  parent_id: string | null;
  path: string | null; // ltree (텍스트로 직렬화)
  type: RequestType;
  title: string;
  body: string;
  status: RequestStatus;
  priority: Priority | null;
  author_user_id: string | null; // 위젯 익명 캡처는 NULL (008_widget.sql: DROP NOT NULL)
  owner_user_id: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface RequestRevision {
  id: string;
  tenant_id: string;
  request_id: string;
  changed_by_user_id: string | null;
  diff: RevisionDiff[];
  created_at: Date;
}

export interface RevisionDiff {
  field: string;
  from: unknown;
  to: unknown;
}

export interface ElementCapture {
  id: string;
  tenant_id: string;
  request_id: string;
  site_id: string | null;
  page_url: string | null;
  css_selector: string | null;
  xpath: string | null;
  text_snippet: string | null;
  bounding_box_pct: BoundingBoxPct | null;
  viewport: Viewport | null;
  computed_styles: Record<string, string> | null;
  outer_html_snippet: string | null;
  dom_path_humanized: string | null;
  screenshot_attachment_id: string | null;
  created_at: Date;
}

export interface BoundingBoxPct {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

export interface Viewport {
  w: number;
  h: number;
  dpr: number;
  scrollX: number;
  scrollY: number;
}

export interface Attachment {
  id: string;
  tenant_id: string;
  request_id: string;
  kind: AttachmentKind;
  s3_key: string;
  mime: string | null;
  width: number | null;
  height: number | null;
  created_at: Date;
}

export interface AiTriage {
  id: string;
  tenant_id: string;
  request_id: string;
  model: string;
  suggested_type: RequestType | null;
  suggested_project_id: string | null;
  suggested_priority: Priority | null;
  summary: string | null;
  suggested_tags: string[] | null;
  confidence: number | null;
  accepted_by_user_id: string | null;
  raw_response: unknown;
  created_at: Date;
}

export interface DuplicateLink {
  id: string;
  tenant_id: string;
  request_id: string;
  candidate_request_id: string;
  score: number | null;
  relation: DupRelation;
  confirmed_by_user_id: string | null;
  created_at: Date;
}

export interface Comment {
  id: string;
  tenant_id: string;
  request_id: string;
  author_user_id: string;
  body: string;
  created_at: Date;
}

export interface Quote {
  id: string;
  tenant_id: string;
  request_id: string;
  estimated_hours: number | null;
  amount: string | null; // numeric → string
  currency: string;
  breakdown: unknown;
  status: QuoteStatus;
  created_by_user_id: string | null;
  valid_until: Date | null;
  created_at: Date;
}

export interface QuoteApproval {
  id: string;
  tenant_id: string;
  quote_id: string;
  decided_by_user_id: string | null;
  decision: QuoteStatus | null;
  signature: unknown;
  decided_at: Date;
}

export interface Deployment {
  id: string;
  tenant_id: string;
  site_id: string;
  version: string | null;
  deployed_at: Date | null;
  notes: string | null;
  created_at: Date;
}

export interface RequestDeploymentLink {
  tenant_id: string;
  request_id: string;
  deployment_id: string;
}

export interface HealthResult {
  id: string;
  tenant_id: string;
  site_id: string;
  checked_at: Date;
  uptime_ok: boolean | null;
  response_ms: number | null;
  tests_passed: number | null;
  tests_failed: number | null;
  details: unknown;
}

export interface Notification {
  id: string;
  tenant_id: string;
  organization_id: string | null;
  audience: "INTERNAL" | "ORG";
  title: string;
  body: string | null;
  request_id: string | null;
  read: boolean;
  created_at: Date;
}
