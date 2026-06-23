"use client";

import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { Globe, RefreshCw, Rocket } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

export default function SitesPage() {
  const { data: session } = useSession();
  const internal = session?.user?.isInternal ?? false;
  const utils = trpc.useUtils();
  const sites = trpc.health.list.useQuery();
  const runCheck = trpc.health.runCheck.useMutation({
    onSuccess: () => { utils.health.list.invalidate(); toast.success("점검을 완료했습니다."); },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight">사이트 현황</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">가동 상태와 배포 이력을 확인하세요.</p>
      </header>

      {sites.isLoading ? (
        <p className="text-sm text-muted-foreground">불러오는 중...</p>
      ) : sites.data && sites.data.length > 0 ? (
        <div className="flex flex-col gap-4">
          {sites.data.map((s) => {
            const up = s.latest?.uptime_ok;
            return (
              <Card key={s.id}>
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "inline-flex size-2.5 rounded-full",
                            up === true ? "bg-emerald-500" : up === false ? "bg-rose-500" : "bg-muted-foreground/40",
                          )}
                        />
                        <Globe className="size-4 text-muted-foreground" />
                        <h2 className="font-medium">{s.domain}</h2>
                        <span className="text-xs text-muted-foreground">{s.org_name}</span>
                      </div>
                      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                        <div className="flex items-baseline gap-1.5">
                          <dt className="text-muted-foreground">상태</dt>
                          <dd className={cn("font-medium", up === true ? "text-emerald-600" : up === false ? "text-rose-600" : "")}>
                            {up === true ? "정상" : up === false ? "장애" : "미점검"}
                          </dd>
                        </div>
                        <div className="flex items-baseline gap-1.5">
                          <dt className="text-muted-foreground">응답</dt>
                          <dd>{s.latest?.response_ms != null ? `${s.latest.response_ms}ms` : "—"}</dd>
                        </div>
                        <div className="flex items-baseline gap-1.5">
                          <dt className="text-muted-foreground">테스트</dt>
                          <dd>{s.latest?.tests_passed ?? 0} 통과 / {s.latest?.tests_failed ?? 0} 실패</dd>
                        </div>
                      </dl>
                    </div>
                    {internal && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={runCheck.isPending}
                        onClick={() => runCheck.mutate({ siteId: s.id })}
                      >
                        <RefreshCw className={cn("size-4", runCheck.isPending && "animate-spin")} />
                        지금 점검
                      </Button>
                    )}
                  </div>

                  {s.recent.length > 0 && (
                    <div className="mt-4 flex items-end gap-1" aria-label="최근 점검 추이">
                      {[...s.recent].reverse().map((r, i) => (
                        <span
                          key={i}
                          title={`${r.response_ms ?? "—"}ms`}
                          className={cn("h-6 w-2 rounded-sm", r.uptime_ok ? "bg-emerald-400" : "bg-rose-400")}
                        />
                      ))}
                    </div>
                  )}

                  {s.deployments.length > 0 && (
                    <>
                      <Separator className="my-4" />
                      <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                        <Rocket className="size-3.5" />배포·변경 이력
                      </p>
                      <ul className="flex flex-col gap-1.5 text-sm">
                        {s.deployments.map((d, i) => (
                          <li key={i} className="flex items-center gap-2">
                            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{d.version ?? "—"}</code>
                            <span className="text-xs text-muted-foreground">
                              {d.deployed_at ? new Date(d.deployed_at).toLocaleDateString("ko-KR") : ""}
                            </span>
                            <span className="text-foreground/80">{d.notes}</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card><CardContent className="p-10 text-center text-sm text-muted-foreground">등록된 사이트가 없습니다.</CardContent></Card>
      )}
    </div>
  );
}
