"use client";

import { useState } from "react";
import Link from "next/link";
import { CornerDownRight, Plus, Inbox } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { StatusBadge, TypeBadge, PriorityBadge } from "@/components/badges";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { requestStatusLabels, type RequestStatus } from "@si/shared";

export default function DashboardPage() {
  const [projectId, setProjectId] = useState<string | undefined>();
  const [status, setStatus] = useState<RequestStatus | undefined>();

  const projects = trpc.project.list.useQuery();
  const requests = trpc.request.list.useQuery({ projectId, status, limit: 100, offset: 0 });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">요청</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            클라이언트 요청을 한눈에 보고 처리하세요.
          </p>
        </div>
        <Button asChild>
          <Link href="/requests/new">
            <Plus className="size-4" />새 요청
          </Link>
        </Button>
      </header>

      <div className="flex flex-wrap gap-2">
        <Select
          value={projectId ?? "all"}
          onValueChange={(v) => setProjectId(v === "all" ? undefined : v)}
        >
          <SelectTrigger className="w-56">
            <SelectValue placeholder="프로젝트" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">전체 프로젝트</SelectItem>
            {projects.data?.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.organization_name} · {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={status ?? "all"}
          onValueChange={(v) => setStatus(v === "all" ? undefined : (v as RequestStatus))}
        >
          <SelectTrigger className="w-40">
            <SelectValue placeholder="상태" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">전체 상태</SelectItem>
            {(Object.keys(requestStatusLabels) as RequestStatus[]).map((s) => (
              <SelectItem key={s} value={s}>
                {requestStatusLabels[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Card className="overflow-hidden">
        {requests.isLoading ? (
          <div className="divide-y">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-4 px-5 py-3.5">
                <Skeleton className="h-4 w-64" />
                <Skeleton className="ml-auto h-5 w-16 rounded-full" />
                <Skeleton className="h-5 w-12 rounded-full" />
              </div>
            ))}
          </div>
        ) : requests.data && requests.data.length > 0 ? (
          <ul className="divide-y">
            {requests.data.map((r) => {
              const depth = r.path ? r.path.split(".").length - 1 : 0;
              return (
                <li key={r.id}>
                  <Link
                    href={`/requests/${r.id}`}
                    className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-accent/40"
                  >
                    <span
                      className="flex min-w-0 flex-1 items-center gap-2"
                      style={{ paddingLeft: depth * 18 }}
                    >
                      {depth > 0 && (
                        <CornerDownRight className="size-3.5 shrink-0 text-muted-foreground/60" />
                      )}
                      <span className="truncate text-sm font-medium">{r.title}</span>
                      <TypeBadge type={r.type} />
                    </span>
                    <PriorityBadge priority={r.priority} />
                    <StatusBadge status={r.status} />
                    <span className="hidden w-24 truncate text-right text-xs text-muted-foreground sm:block">
                      {r.owner_name ?? "미배정"}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex flex-col items-center gap-3 px-5 py-16 text-center">
            <span className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Inbox className="size-5" />
            </span>
            <div>
              <p className="text-sm font-medium">표시할 요청이 없습니다</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                첫 요청을 등록하면 여기에 나타납니다.
              </p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/requests/new">
                <Plus className="size-4" />새 요청
              </Link>
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
