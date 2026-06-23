import { Worker } from "bullmq";
import {
  QUEUE,
  type TriageJobData,
  type DedupeJobData,
  type HealthJobData,
  type SnapshotJobData,
} from "@si/shared";
import { connection } from "./connection";
import { handleTriage } from "./handlers/triage";
import { handleDedupe } from "./handlers/dedupe";
import { handleHealth } from "./handlers/health";
import { handleSnapshot } from "./handlers/snapshot";

const workers = [
  new Worker(QUEUE.TRIAGE, (job) => handleTriage(job.data as TriageJobData), {
    connection,
  }),
  new Worker(QUEUE.DEDUPE, (job) => handleDedupe(job.data as DedupeJobData), {
    connection,
  }),
  new Worker(QUEUE.HEALTH, (job) => handleHealth(job.data as HealthJobData), {
    connection,
  }),
  new Worker(QUEUE.SNAPSHOT, (job) => handleSnapshot(job.data as SnapshotJobData), {
    connection,
    // Playwright 캡처는 무겁다 — 동시성 1
    concurrency: 1,
  }),
];

for (const w of workers) {
  w.on("completed", (job) => console.log(`✔ [${w.name}] job ${job.id} 완료`));
  w.on("failed", (job, err) =>
    console.error(`✖ [${w.name}] job ${job?.id} 실패: ${err?.message}`),
  );
}

console.log(
  `🛠  워커 가동: ${workers.map((w) => w.name).join(", ")} (redis=${process.env.REDIS_URL ?? "redis://localhost:6379"})`,
);

const shutdown = async () => {
  console.log("\n워커 종료 중...");
  await Promise.all(workers.map((w) => w.close()));
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
