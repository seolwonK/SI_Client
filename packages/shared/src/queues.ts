/** BullMQ 큐 이름 (portal=producer, workers=consumer 공유) */
export const QUEUE = {
  TRIAGE: "ai.triage",
  DEDUPE: "ai.dedupe",
  HEALTH: "site.health",
  SNAPSHOT: "site.snapshot",
} as const;

export type QueueName = (typeof QUEUE)[keyof typeof QUEUE];

export interface TriageJobData {
  tenantId: string;
  requestId: string;
}
export interface DedupeJobData {
  tenantId: string;
  requestId: string;
}
export interface HealthJobData {
  tenantId: string;
  siteId: string;
}
export interface SnapshotJobData {
  tenantId: string;
  snapshotId: string;
}
