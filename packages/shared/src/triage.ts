import { z } from "zod";
import { requestTypeEnum, priorityEnum } from "./enums";

/**
 * AI 트리아지 결과 (Claude tool-use 로 JSON 강제).
 * AI는 "제안"만 한다 — 원본을 수정하지 않으며 PM 승인 전까지 비파괴.
 */
export const triageResult = z.object({
  suggestedType: requestTypeEnum,
  suggestedPriority: priorityEnum,
  summary: z.string().max(2000).describe("한국어 한두 문장 요약"),
  suggestedTags: z.array(z.string()).max(10),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().max(2000).optional(),
});
export type TriageResult = z.infer<typeof triageResult>;

/** Claude tool-use 입력 스키마 (JSON Schema 로 변환해 tool 정의에 사용) */
export const triageToolName = "submit_triage";

/** 중복/관련 후보 판정 결과 */
export const dedupeVerdict = z.object({
  candidateRequestId: z.string().uuid(),
  relation: z.enum(["DUPLICATE", "RELATED", "UNRELATED"]),
  score: z.number().min(0).max(1),
  reason: z.string().max(1000).optional(),
});
export type DedupeVerdict = z.infer<typeof dedupeVerdict>;
