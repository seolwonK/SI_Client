import { withTenant } from "@si/db";
import { embed, toVectorLiteral } from "@si/ai";
import type { DedupeJobData } from "@si/shared";

const DUP_THRESHOLD = 0.95; // 코사인 유사도 ≥ 0.95 → DUPLICATE
const REL_THRESHOLD = 0.8; // ≥ 0.8 → RELATED

/**
 * ai.dedupe: 요청 임베딩을 저장하고, 같은 프로젝트 내 기존 요청과 코사인 유사도로
 * 중복/관련 후보를 찾아 duplicate_link 에 제안. 사람(PM)이 최종 확인한다.
 */
export async function handleDedupe(data: DedupeJobData): Promise<void> {
  const { tenantId, requestId } = data;

  await withTenant(tenantId, async (tx) => {
    const [req] = await tx<{ title: string; body: string; project_id: string }[]>`
      SELECT title, body, project_id FROM request WHERE id = ${requestId}::uuid
    `;
    if (!req) return;

    const vec = await embed(`${req.title}\n${req.body}`);
    const lit = toVectorLiteral(vec);

    await tx`
      INSERT INTO embedding (request_id, tenant_id, vector)
      VALUES (${requestId}::uuid, ${tenantId}::uuid, ${lit}::vector)
      ON CONFLICT (request_id) DO UPDATE SET vector = EXCLUDED.vector
    `;

    const candidates = await tx<{ request_id: string; score: number }[]>`
      SELECT e.request_id, 1 - (e.vector <=> ${lit}::vector) AS score
      FROM embedding e
      JOIN request r ON r.id = e.request_id
      WHERE e.request_id <> ${requestId}::uuid
        AND r.project_id = ${req.project_id}::uuid
      ORDER BY e.vector <=> ${lit}::vector ASC
      LIMIT 5
    `;

    for (const c of candidates) {
      if (c.score < REL_THRESHOLD) continue;
      const relation = c.score >= DUP_THRESHOLD ? "DUPLICATE" : "RELATED";
      await tx`
        INSERT INTO duplicate_link
          (tenant_id, request_id, candidate_request_id, score, relation)
        VALUES (${tenantId}::uuid, ${requestId}::uuid, ${c.request_id}::uuid,
                ${c.score}, ${relation}::dup_relation)
        ON CONFLICT (request_id, candidate_request_id)
        DO UPDATE SET score = EXCLUDED.score, relation = EXCLUDED.relation
      `;
    }
  });
}
