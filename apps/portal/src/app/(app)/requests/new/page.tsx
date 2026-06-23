"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { GitBranch } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  requestTypeLabels,
  priorityLabels,
  type RequestType,
  type Priority,
} from "@si/shared";

const NONE = "__none__";

function NewRequestForm() {
  const router = useRouter();
  const params = useSearchParams();
  const parentId = params.get("parent") ?? undefined;
  const presetProject = params.get("project") ?? undefined;

  const projects = trpc.project.list.useQuery();
  const create = trpc.request.create.useMutation({
    onSuccess: ({ id }) => {
      toast.success("요청이 접수되었습니다.");
      router.push(`/requests/${id}`);
      router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  const [projectId, setProjectId] = useState(presetProject ?? "");
  const [type, setType] = useState<RequestType>("GENERAL");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [priority, setPriority] = useState<Priority | "">("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId) {
      toast.error("프로젝트를 선택하세요.");
      return;
    }
    if (title.trim().length < 2) {
      toast.error("제목을 2자 이상 입력하세요.");
      return;
    }
    create.mutate({ projectId, type, title: title.trim(), body, parentId, priority: priority || undefined });
  };

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-5">
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
          {parentId && <GitBranch className="size-5 text-brand" />}
          {parentId ? "파생 요청 추가" : "새 요청"}
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {parentId
            ? "상위 요청에서 이어지는 후속 작업을 등록합니다."
            : "요청 내용을 적으면 접수 후 자동으로 분류·정리됩니다."}
        </p>
      </header>

      <Card>
        <CardContent className="p-6">
          <form onSubmit={submit} className="flex flex-col gap-5">
            <div className="flex flex-col gap-1.5">
              <Label>프로젝트</Label>
              <Select value={projectId} onValueChange={setProjectId} disabled={!!presetProject}>
                <SelectTrigger><SelectValue placeholder="프로젝트 선택" /></SelectTrigger>
                <SelectContent>
                  {projects.data?.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.organization_name} · {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>요청 유형</Label>
              <div className="flex gap-2">
                {(Object.keys(requestTypeLabels) as RequestType[]).map((t) => (
                  <button
                    type="button"
                    key={t}
                    onClick={() => setType(t)}
                    className={cn(
                      "flex-1 rounded-md border px-3 py-2 text-sm font-medium transition-colors",
                      type === t
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-card text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                    )}
                  >
                    {requestTypeLabels[t]}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="title">제목</Label>
              <Input id="title" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: 메인 배너 문구 변경" />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="body">상세 내용</Label>
              <Textarea
                id="body"
                rows={5}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="원하시는 변경/요청 내용을 적어주세요. (사이트에 설치된 위젯으로 화면 요소를 직접 짚어 첨부할 수도 있습니다)"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>우선순위 <span className="font-normal text-muted-foreground">(선택)</span></Label>
              <Select value={priority || NONE} onValueChange={(v) => setPriority(v === NONE ? "" : (v as Priority))}>
                <SelectTrigger className="w-44"><SelectValue placeholder="미지정" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>미지정</SelectItem>
                  {(Object.keys(priorityLabels) as Priority[]).map((p) => (
                    <SelectItem key={p} value={p}>{priorityLabels[p]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" onClick={() => router.back()}>취소</Button>
              <Button type="submit" disabled={create.isPending}>요청 등록</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default function NewRequestPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">불러오는 중...</p>}>
      <NewRequestForm />
    </Suspense>
  );
}
