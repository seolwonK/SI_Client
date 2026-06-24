"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import {
  ArrowLeft,
  GitBranch,
  Sparkles,
  MousePointerClick,
  MessageSquare,
  History,
  ExternalLink,
  Send,
  CornerDownRight,
  Rocket,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { StatusBadge, TypeBadge, PriorityBadge } from "@/components/badges";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  requestStatusLabels,
  requestTypeLabels,
  priorityLabels,
  type RequestStatus,
} from "@si/shared";

const UNASSIGNED = "__none__";

export default function RequestDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: session } = useSession();
  const internal = session?.user?.isInternal ?? false;

  const utils = trpc.useUtils();
  const detail = trpc.request.get.useQuery({ id });
  const internalUsers = trpc.project.internalUsers.useQuery(undefined, { enabled: internal });
  const quotes = trpc.quote.listByRequest.useQuery({ requestId: id });
  const deployments = trpc.deployment.listByRequest.useQuery({ requestId: id });

  const refresh = () => utils.request.get.invalidate({ id });
  const refreshQuote = () => {
    utils.quote.listByRequest.invalidate({ requestId: id });
    refresh();
  };

  const updateStatus = trpc.request.updateStatus.useMutation({
    onSuccess: () => { refresh(); toast.success("상태를 변경했습니다."); },
    onError: (e) => toast.error(e.message),
  });
  const assign = trpc.request.assign.useMutation({
    onSuccess: () => { refresh(); toast.success("담당자를 지정했습니다."); },
    onError: (e) => toast.error(e.message),
  });
  const acceptTriage = trpc.request.acceptTriage.useMutation({
    onSuccess: () => { refresh(); toast.success("AI 제안을 반영했습니다."); },
    onError: (e) => toast.error(e.message),
  });
  const addComment = trpc.request.addComment.useMutation({
    onSuccess: () => { setComment(""); refresh(); },
    onError: (e) => toast.error(e.message),
  });
  const createQuote = trpc.quote.create.useMutation({
    onSuccess: () => { setQHours(""); setQAmount(""); refreshQuote(); toast.success("견적을 발송했습니다."); },
    onError: (e) => toast.error(e.message),
  });
  const decideQuote = trpc.quote.decide.useMutation({
    onSuccess: () => { refreshQuote(); toast.success("견적을 처리했습니다."); },
    onError: (e) => toast.error(e.message),
  });
  const markDeployed = trpc.deployment.markDeployed.useMutation({
    onSuccess: () => {
      setDepVersion(""); setDepNotes("");
      utils.deployment.listByRequest.invalidate({ requestId: id });
      refresh();
      toast.success("배포 반영을 기록했습니다.");
    },
    onError: (e) => toast.error(e.message),
  });

  const [comment, setComment] = useState("");
  const [qHours, setQHours] = useState("");
  const [qAmount, setQAmount] = useState("");
  const [depVersion, setDepVersion] = useState("");
  const [depNotes, setDepNotes] = useState("");

  if (detail.isLoading) return <p className="text-sm text-muted-foreground">불러오는 중...</p>;
  if (detail.error) return <p className="text-sm text-destructive">{detail.error.message}</p>;
  if (!detail.data) return null;

  const { request, children, revisions, comments, aiTriage, duplicates, elementCaptures } = detail.data;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3 text-sm">
        <Link href="/dashboard" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" />요청 목록
        </Link>
        {request.parent_id && (
          <Link href={`/requests/${request.parent_id}`} className="text-muted-foreground hover:text-foreground">
            상위 요청 보기
          </Link>
        )}
      </div>

      {/* 헤더 */}
      <Card>
        <CardContent className="p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                <TypeBadge type={request.type} />
                <StatusBadge status={request.status} />
                <PriorityBadge priority={request.priority} />
              </div>
              <h1 className="text-xl font-semibold tracking-tight">{request.title}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {request.project_name} · 요청자 {request.author_name ?? "위젯"} · 담당{" "}
                {request.owner_name ?? "미배정"}
              </p>
            </div>
            <Button asChild variant="outline" size="sm" className="shrink-0">
              <Link href={`/requests/new?parent=${request.id}&project=${request.project_id}`}>
                <GitBranch className="size-4" />파생 요청
              </Link>
            </Button>
          </div>

          {request.body && (
            <p className="mt-4 whitespace-pre-wrap rounded-lg bg-muted/50 p-4 text-sm leading-relaxed text-foreground/90">
              {request.body}
            </p>
          )}

          {internal && (
            <>
              <Separator className="my-4" />
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground">상태</span>
                  <Select
                    value={request.status}
                    onValueChange={(v) => updateStatus.mutate({ requestId: request.id, status: v as RequestStatus })}
                  >
                    <SelectTrigger className="h-8 w-36"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(Object.keys(requestStatusLabels) as RequestStatus[]).map((s) => (
                        <SelectItem key={s} value={s}>{requestStatusLabels[s]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground">담당</span>
                  <Select
                    value={request.owner_user_id ?? UNASSIGNED}
                    onValueChange={(v) =>
                      assign.mutate({ requestId: request.id, ownerUserId: v === UNASSIGNED ? null : v })
                    }
                  >
                    <SelectTrigger className="h-8 w-36"><SelectValue placeholder="미배정" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={UNASSIGNED}>미배정</SelectItem>
                      {internalUsers.data?.map((u) => (
                        <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* AI 제안 */}
      {aiTriage && (
        <Card className="border-accent">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Sparkles className="size-4 text-brand" />
                AI 제안
                <span className="text-xs font-normal text-muted-foreground">
                  {aiTriage.model} · 신뢰도 {Math.round((aiTriage.confidence ?? 0) * 100)}%
                </span>
                {aiTriage.accepted_by_user_id && <Badge variant="success">반영됨</Badge>}
              </CardTitle>
              {internal && !aiTriage.accepted_by_user_id && (
                <Button
                  size="sm"
                  variant="brand"
                  onClick={() => acceptTriage.mutate({ requestId: request.id, triageId: aiTriage.id })}
                >
                  제안 반영
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 pt-0">
            {aiTriage.summary && <p className="text-sm text-foreground/90">{aiTriage.summary}</p>}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {aiTriage.suggested_type && (
                <Badge variant="outline">유형 · {requestTypeLabels[aiTriage.suggested_type]}</Badge>
              )}
              {aiTriage.suggested_priority && (
                <Badge variant="outline">우선순위 · {priorityLabels[aiTriage.suggested_priority]}</Badge>
              )}
              {aiTriage.suggested_tags?.map((t) => (
                <Badge key={t} variant="brand">#{t}</Badge>
              ))}
            </div>
            {duplicates.length > 0 && (
              <div className="rounded-lg border bg-muted/40 p-3">
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">중복 · 관련 후보</p>
                <ul className="flex flex-col gap-1">
                  {duplicates.map((d) => (
                    <li key={d.candidate_request_id}>
                      <Link href={`/requests/${d.candidate_request_id}`} className="inline-flex items-center gap-1.5 text-sm text-brand hover:underline">
                        <Badge variant={d.relation === "DUPLICATE" ? "warning" : "info"}>
                          {d.relation === "DUPLICATE" ? "중복" : "관련"}
                        </Badge>
                        {d.candidate_title}
                        <span className="text-xs text-muted-foreground">{Math.round((d.score ?? 0) * 100)}%</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* 요소 캡처 (위젯) */}
      {elementCaptures.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <MousePointerClick className="size-4 text-brand" />
              화면에서 지정한 요소 ({elementCaptures.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 pt-0">
            {elementCaptures.map((cap) => (
              <div key={cap.id} className="rounded-lg border bg-muted/30 p-4">
                {cap.screenshot_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={cap.screenshot_url}
                    alt="요소 캡처"
                    className="mb-3 max-h-64 w-full rounded-md border bg-background object-contain"
                  />
                )}
                {cap.dom_path_humanized && (
                  <p className="text-sm font-medium">{cap.dom_path_humanized}</p>
                )}
                {cap.css_selector && (
                  <code className="mt-1 block w-fit rounded bg-foreground/5 px-2 py-1 font-mono text-xs text-foreground/80">
                    {cap.css_selector}
                  </code>
                )}
                {cap.computed_styles && (
                  <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
                    {Object.entries(cap.computed_styles)
                      .filter(([, v]) => v)
                      .slice(0, 6)
                      .map(([k, v]) => (
                        <span key={k} className="inline-flex items-center gap-1.5">
                          {/^#|rgb|oklch|hsl/.test(v) && (
                            <span
                              className="size-3 rounded-full border"
                              style={{ background: v }}
                            />
                          )}
                          <span className="font-mono">{k}:</span>
                          <span className="text-foreground/80">{v}</span>
                        </span>
                      ))}
                  </div>
                )}
                {cap.page_url && (
                  <a
                    href={cap.page_url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex items-center gap-1 text-xs text-brand hover:underline"
                  >
                    <ExternalLink className="size-3" />
                    {cap.page_url}
                  </a>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* 배포 반영 (요청 ↔ 배포 추적) */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Rocket className="size-4 text-brand" />배포 반영
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 pt-0">
          {deployments.data && deployments.data.length > 0 ? (
            <ul className="flex flex-col gap-1.5 text-sm">
              {deployments.data.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-2">
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{d.version ?? "—"}</code>
                  <span className="text-xs text-muted-foreground">
                    {d.deployed_at ? new Date(d.deployed_at).toLocaleString("ko-KR") : ""}
                  </span>
                  {d.notes && <span className="text-foreground/80">{d.notes}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">아직 연결된 배포가 없습니다.</p>
          )}
          {internal && (
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <Input
                value={depVersion}
                onChange={(e) => setDepVersion(e.target.value)}
                placeholder="배포 버전 (예: v1.3.0)"
                className="w-44"
              />
              <Input
                value={depNotes}
                onChange={(e) => setDepNotes(e.target.value)}
                placeholder="비고 (선택)"
                className="min-w-48 flex-1"
              />
              <Button
                size="sm"
                disabled={markDeployed.isPending || depVersion.trim().length === 0}
                onClick={() =>
                  markDeployed.mutate({
                    requestId: id,
                    version: depVersion.trim(),
                    notes: depNotes.trim() || undefined,
                  })
                }
              >
                <Rocket className="size-4" />반영 완료 처리
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 파생 요청 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">파생 요청 ({children.length})</CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          {children.length === 0 ? (
            <p className="text-sm text-muted-foreground">아직 파생된 요청이 없습니다.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {children.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/requests/${c.id}`}
                    className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-accent/40"
                  >
                    <CornerDownRight className="size-3.5 text-muted-foreground/60" />
                    <span className="flex-1 truncate font-medium">{c.title}</span>
                    <StatusBadge status={c.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* 견적 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">견적</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 pt-0">
          {quotes.data && quotes.data.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {quotes.data.map((q) => {
                const labels: Record<string, string> = {
                  DRAFT: "작성중", SENT: "발송됨", APPROVED: "승인됨", REJECTED: "반려됨", EXPIRED: "만료",
                };
                return (
                  <li key={q.id} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm">
                    <div className="flex items-baseline gap-2">
                      <span className="font-semibold">
                        {Number(q.amount ?? 0).toLocaleString("ko-KR")} {q.currency}
                      </span>
                      <span className="text-xs text-muted-foreground">예상 {q.estimated_hours ?? 0}h</span>
                      <Badge variant={q.status === "APPROVED" ? "success" : q.status === "REJECTED" ? "danger" : "info"}>
                        {labels[q.status] ?? q.status}
                      </Badge>
                    </div>
                    {q.status === "SENT" && (
                      <div className="flex gap-1.5">
                        <Button size="sm" variant="brand" onClick={() => decideQuote.mutate({ quoteId: q.id, decision: "APPROVED" })}>
                          승인
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => decideQuote.mutate({ quoteId: q.id, decision: "REJECTED" })}>
                          반려
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">아직 견적이 없습니다.</p>
          )}

          {internal && (
            <div className="flex flex-wrap items-end gap-2 border-t pt-3">
              <div className="flex flex-col gap-1">
                <label className="text-xs text-muted-foreground">예상 공수(h)</label>
                <Input type="number" value={qHours} onChange={(e) => setQHours(e.target.value)} className="h-8 w-24" />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs text-muted-foreground">금액(KRW)</label>
                <Input type="number" value={qAmount} onChange={(e) => setQAmount(e.target.value)} className="h-8 w-32" />
              </div>
              <Button
                size="sm"
                disabled={createQuote.isPending}
                onClick={() =>
                  qHours && qAmount &&
                  createQuote.mutate({ requestId: request.id, estimatedHours: Number(qHours), amount: Number(qAmount), currency: "KRW", breakdown: [] })
                }
              >
                견적 발송
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 코멘트 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <MessageSquare className="size-4 text-muted-foreground" />코멘트
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 pt-0">
          {comments.length > 0 ? (
            comments.map((c) => (
              <div key={c.id} className="rounded-lg bg-muted/40 p-3 text-sm">
                <p className="text-foreground/90">{c.body}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {c.author_name ?? "-"} · {new Date(c.created_at).toLocaleString("ko-KR")}
                </p>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">아직 코멘트가 없습니다.</p>
          )}
          <div className="flex gap-2">
            <Input
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="코멘트 입력..."
              onKeyDown={(e) => {
                if (e.key === "Enter" && comment.trim()) addComment.mutate({ requestId: request.id, body: comment.trim() });
              }}
            />
            <Button
              size="icon"
              disabled={addComment.isPending}
              onClick={() => comment.trim() && addComment.mutate({ requestId: request.id, body: comment.trim() })}
            >
              <Send className="size-4" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 활동 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <History className="size-4 text-muted-foreground" />활동
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <ul className="flex flex-col gap-2.5 text-sm">
            {revisions.map((rev) => (
              <li key={rev.id} className="flex items-start gap-2.5">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand/60" />
                <div className="min-w-0">
                  <span className="text-foreground/90">
                    {rev.diff.map((d) => `${d.field}: ${d.from ?? "—"} → ${d.to ?? "—"}`).join(", ")}
                  </span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {rev.changed_by_name ?? "시스템"} · {new Date(rev.created_at).toLocaleString("ko-KR")}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
