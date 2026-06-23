import IORedis from "ioredis";

/** BullMQ 공용 Redis 연결 (워커는 maxRetriesPerRequest=null 필요) */
export const connection = new IORedis(
  process.env.REDIS_URL ?? "redis://localhost:6379",
  { maxRetriesPerRequest: null },
);
