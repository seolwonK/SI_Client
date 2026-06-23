import { sql, withTenant } from "@si/db";
import { triageRequest } from "@si/ai";
import { QUEUE, type TriageJobData, type RequestType } from "@si/shared";
import { Queue } from "bullmq";
import { connection } from "../connection";

const dedupeQueue = new Queue(QUEUE.DEDUPE, { connection });

const modelLabel = process.env.ANTHROPIC_API_KEY
  ? (process.env.ANTHROPIC_TRIAGE_MODEL ?? "claude-sonnet-4-6")
  : "heuristic";

/**
 * ai.triage: 요청을 분류·요약·태깅하여 ai_triage 에 "제안"으로 저장하고,
 * RECEIVED 였다면 TRIAGED 로 전이(변경이력 append). 이어서 dedupe 잡을 enqueue.
 * AI 는 제안만 하며 원본 요청 본문은 수정하지 않는다.
 */
export async function handleTriage(data: TriageJobData): Promise<void> {
  const { tenantId, requestId } = data;

  await withTenant(tenantId, async (tx) => {
    const [req] = await tx<
      { title: string; body: string; type: RequestType; status: string }[]
    >`SELECT title, body, type, status FROM request WHERE id = ${requestId}::uuid`;
    if (!req) return;

    const result = await triageRequest({
      title: req.title,
      body: req.body,
      type: req.type,
    });

    await tx`
      INSERT INTO ai_triage
        (tenant_id, request_id, model, suggested_type, suggested_priority,
         summary, suggested_tags, confidence, raw_response)
      VALUES
        (${tenantId}::uuid, ${requestId}::uuid, ${modelLabel},
         ${result.suggestedType}::request_type, ${result.suggestedPriority}::priority,
         ${result.summary}, ${result.suggestedTags}::text[], ${result.confidence},
         ${sql.json(result)})
    `;

    if (req.status === "RECEIVED") {
      await tx`UPDATE request SET status = 'TRIAGED'::request_status WHERE id = ${requestId}::uuid`;
      await tx`
        INSERT INTO request_revision (tenant_id, request_id, changed_by_user_id, diff)
        VALUES (${tenantId}::uuid, ${requestId}::uuid, NULL,
                ${sql.json([{ field: "status", from: req.status, to: "TRIAGED" }])})
      `;
    }
  });

  await dedupeQueue.add(QUEUE.DEDUPE, { tenantId, requestId });
}
