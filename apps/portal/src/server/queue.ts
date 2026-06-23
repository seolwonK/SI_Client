import { Queue } from "bullmq";
import IORedis from "ioredis";
import { QUEUE } from "@si/shared";

const connection = new IORedis(
  process.env.REDIS_URL ?? "redis://localhost:6379",
  { maxRetriesPerRequest: null, lazyConnect: false },
);

const triageQueue = new Queue(QUEUE.TRIAGE, { connection });
const snapshotQueue = new Queue(QUEUE.SNAPSHOT, { connection });

/**
 * 트리아지 잡 enqueue. Redis 장애가 요청 접수를 막지 않도록 실패를 삼킨다
 * (설계 원칙: AI 지연/실패가 접수를 차단하지 않음).
 */
export async function enqueueTriage(tenantId: string, requestId: string): Promise<void> {
  try {
    await triageQueue.add(QUEUE.TRIAGE, { tenantId, requestId });
  } catch (err) {
    console.error("[queue] triage enqueue 실패 (요청 접수는 정상 처리됨):", err);
  }
}

/** 사이트 스냅샷(Playwright 캡처) 잡 enqueue. */
export async function enqueueSnapshot(tenantId: string, snapshotId: string): Promise<void> {
  await snapshotQueue.add(QUEUE.SNAPSHOT, { tenantId, snapshotId });
}
