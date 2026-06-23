import { Badge } from "@/components/ui/badge";
import {
  requestStatusLabels,
  requestTypeLabels,
  priorityLabels,
  type RequestStatus,
  type RequestType,
  type Priority,
} from "@si/shared";

type Variant = "default" | "success" | "warning" | "danger" | "info" | "outline" | "brand";

const statusVariant: Record<RequestStatus, Variant> = {
  RECEIVED: "default",
  TRIAGED: "info",
  IN_REVIEW: "info",
  QUOTED: "warning",
  APPROVED: "success",
  IN_PROGRESS: "info",
  DONE: "success",
  REJECTED: "danger",
};

const priorityVariant: Record<Priority, Variant> = {
  LOW: "default",
  MEDIUM: "info",
  HIGH: "warning",
  URGENT: "danger",
};

export function StatusBadge({ status }: { status: RequestStatus }) {
  return <Badge variant={statusVariant[status]}>{requestStatusLabels[status]}</Badge>;
}

export function TypeBadge({ type }: { type: RequestType }) {
  return <Badge variant="outline">{requestTypeLabels[type]}</Badge>;
}

export function PriorityBadge({ priority }: { priority: Priority | null }) {
  if (!priority) return null;
  return <Badge variant={priorityVariant[priority]}>{priorityLabels[priority]}</Badge>;
}
