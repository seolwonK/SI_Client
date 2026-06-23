// US-002 통합 테스트: 실제 BullMQ + Redis + 핸들러 + DB 라운드트립.
// 요청 생성 → triage 잡 처리 → ai_triage 행 + status=TRIAGED + embedding 확인.
import { sql, withTenant } from "@si/db";
import { Queue, Worker, QueueEvents } from "bullmq";
import { QUEUE, type TriageJobData, type DedupeJobData } from "@si/shared";
import { connection } from "../src/connection";
import { handleTriage } from "../src/handlers/triage";
import { handleDedupe } from "../src/handlers/dedupe";

let failures = 0;
const ok = (cond: boolean, msg: string) => {
  console.log(`${cond ? "✔" : "✖"} ${msg}`);
  if (!cond) failures++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const triageWorker = new Worker(
  QUEUE.TRIAGE,
  (job) => handleTriage(job.data as TriageJobData),
  { connection },
);
const dedupeWorker = new Worker(
  QUEUE.DEDUPE,
  (job) => handleDedupe(job.data as DedupeJobData),
  { connection },
);
const triageQueue = new Queue(QUEUE.TRIAGE, { connection });
const events = new QueueEvents(QUEUE.TRIAGE, { connection });

try {
  await events.waitUntilReady();
  await triageWorker.waitUntilReady();
  await dedupeWorker.waitUntilReady();

  const [tenant] = await sql<{ id: string }[]>`SELECT id FROM tenant WHERE name = 'Acme SI' LIMIT 1`;
  const tenantId = tenant!.id;

  // 신규 요청 생성 (RECEIVED)
  const requestId = await withTenant(tenantId, async (tx) => {
    const [p] = await tx<{ id: string; organization_id: string }[]>`SELECT id, organization_id FROM project LIMIT 1`;
    const [u] = await tx<{ id: string }[]>`SELECT id FROM app_user WHERE email = 'client@goodshop.com' LIMIT 1`;
    const [r] = await tx<{ id: string }[]>`
      INSERT INTO request (tenant_id, project_id, organization_id, type, title, body, status, author_user_id)
      VALUES (${tenantId}::uuid, ${p!.id}::uuid, ${p!.organization_id}::uuid, 'GENERAL',
              '결제가 안 되는 긴급 장애', '체크아웃에서 결제 버튼 눌러도 안 됨. 긴급 수정 요청',
              'RECEIVED', ${u!.id}::uuid)
      RETURNING id`;
    return r!.id;
  });
  ok(!!requestId, `테스트 요청 생성 (${requestId.slice(0, 8)}…)`);

  // triage 잡 enqueue + 완료 대기
  const job = await triageQueue.add(QUEUE.TRIAGE, { tenantId, requestId });
  await job.waitUntilFinished(events);

  // ai_triage + status 확인
  const after = await withTenant(tenantId, async (tx) => {
    const [r] = await tx<{ status: string }[]>`SELECT status FROM request WHERE id = ${requestId}::uuid`;
    const triage = await tx<{ suggested_type: string; suggested_priority: string; confidence: number }[]>`
      SELECT suggested_type, suggested_priority, confidence FROM ai_triage WHERE request_id = ${requestId}::uuid`;
    return { status: r!.status, triage };
  });
  ok(after.triage.length === 1, `ai_triage 제안 생성됨 (${after.triage.length})`);
  ok(after.status === "TRIAGED", `상태 RECEIVED→TRIAGED (실제 ${after.status})`);
  ok(
    after.triage[0]?.suggested_priority === "URGENT",
    `긴급 키워드 → URGENT 제안 (실제 ${after.triage[0]?.suggested_priority})`,
  );

  // dedupe(embedding) 는 triage 가 enqueue → 잠시 대기 후 확인
  let embedFound = false;
  for (let i = 0; i < 20; i++) {
    const rows = await withTenant(tenantId, (tx) =>
      tx<{ n: number }[]>`SELECT count(*)::int AS n FROM embedding WHERE request_id = ${requestId}::uuid`,
    );
    if (rows[0]!.n === 1) { embedFound = true; break; }
    await sleep(300);
  }
  ok(embedFound, "dedupe 워커가 embedding 생성");

  console.log(failures === 0 ? "\n✅ 워커 통합 테스트 통과" : `\n❌ ${failures}건 실패`);
} catch (err) {
  console.error("✖ 통합 테스트 오류:", err);
  failures++;
} finally {
  await triageWorker.close();
  await dedupeWorker.close();
  await events.close();
  await triageQueue.close();
  await connection.quit();
  await sql.end();
  process.exit(failures === 0 ? 0 : 1);
}
