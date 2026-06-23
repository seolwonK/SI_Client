import { z } from "zod";
import { requestTypeEnum, priorityEnum, requestStatusEnum } from "./enums";

/**
 * 요청 생성 입력 (가이드형 폼 + 위젯 공통).
 * 비개발자 친화: title/body 만 필수, 나머지는 선택.
 */
export const createRequestInput = z.object({
  projectId: z.string().uuid(),
  type: requestTypeEnum.default("GENERAL"),
  title: z.string().min(2, "제목을 2자 이상 입력하세요").max(200),
  body: z.string().max(10_000).default(""),
  priority: priorityEnum.optional(),
  parentId: z.string().uuid().optional(), // 파생요청(1 → 1-1)
  // 첨부(스크린샷/요소캡처)는 별도 단계에서 연결 — id 만 받음
  attachmentIds: z.array(z.string().uuid()).optional(),
  elementCaptureId: z.string().uuid().optional(),
});
export type CreateRequestInput = z.infer<typeof createRequestInput>;

export const updateRequestStatusInput = z.object({
  requestId: z.string().uuid(),
  status: requestStatusEnum,
});
export type UpdateRequestStatusInput = z.infer<typeof updateRequestStatusInput>;

export const assignRequestInput = z.object({
  requestId: z.string().uuid(),
  ownerUserId: z.string().uuid().nullable(),
  priority: priorityEnum.optional(),
});
export type AssignRequestInput = z.infer<typeof assignRequestInput>;

export const listRequestsInput = z.object({
  projectId: z.string().uuid().optional(),
  status: requestStatusEnum.optional(),
  parentId: z.string().uuid().nullable().optional(),
  search: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(200).default(50),
  offset: z.number().int().min(0).default(0),
});
export type ListRequestsInput = z.infer<typeof listRequestsInput>;
