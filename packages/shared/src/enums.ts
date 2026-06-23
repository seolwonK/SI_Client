import { z } from "zod";

export const requestTypeEnum = z.enum(["GENERAL", "CHANGE", "NEW_DEV_PROPOSAL"]);
export type RequestType = z.infer<typeof requestTypeEnum>;

export const requestStatusEnum = z.enum([
  "RECEIVED",
  "TRIAGED",
  "IN_REVIEW",
  "QUOTED",
  "APPROVED",
  "IN_PROGRESS",
  "DONE",
  "REJECTED",
]);
export type RequestStatus = z.infer<typeof requestStatusEnum>;

export const priorityEnum = z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]);
export type Priority = z.infer<typeof priorityEnum>;

export const roleEnum = z.enum([
  "CLIENT_USER",
  "INTERNAL_PM",
  "INTERNAL_DEV",
  "ADMIN",
]);
export type Role = z.infer<typeof roleEnum>;

/** 비개발자용 한국어 라벨 */
export const requestTypeLabels: Record<RequestType, string> = {
  GENERAL: "일반 요청",
  CHANGE: "변경 요청",
  NEW_DEV_PROPOSAL: "추가 개발 제안",
};

export const requestStatusLabels: Record<RequestStatus, string> = {
  RECEIVED: "접수됨",
  TRIAGED: "분류됨",
  IN_REVIEW: "검토 중",
  QUOTED: "견적 발송",
  APPROVED: "승인됨",
  IN_PROGRESS: "작업 중",
  DONE: "완료",
  REJECTED: "반려",
};

export const priorityLabels: Record<Priority, string> = {
  LOW: "낮음",
  MEDIUM: "보통",
  HIGH: "높음",
  URGENT: "긴급",
};

/** 내부(SI) 롤 여부 */
export const isInternalRole = (role: Role): boolean =>
  role === "INTERNAL_PM" || role === "INTERNAL_DEV" || role === "ADMIN";
