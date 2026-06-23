"use client";

import Link from "next/link";
import { toast } from "sonner";
import { Bell, CheckCheck } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export default function NotificationsPage() {
  const utils = trpc.useUtils();
  const list = trpc.notification.list.useQuery();
  const markAll = trpc.notification.markAllRead.useMutation({
    onSuccess: () => {
      utils.notification.list.invalidate();
      utils.notification.unreadCount.invalidate();
      toast.success("모두 읽음 처리했습니다.");
    },
  });

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-5 flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight">알림</h1>
        <Button variant="outline" size="sm" onClick={() => markAll.mutate()} disabled={markAll.isPending}>
          <CheckCheck className="size-4" />모두 읽음
        </Button>
      </header>

      {list.isLoading ? (
        <p className="text-sm text-muted-foreground">불러오는 중...</p>
      ) : list.data && list.data.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {list.data.map((nt) => {
            const inner = (
              <Card className={cn("transition-colors", !nt.read && "border-accent bg-accent/30")}>
                <CardContent className="flex items-start gap-3 p-4">
                  <span
                    className={cn(
                      "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full",
                      nt.read ? "bg-muted text-muted-foreground" : "bg-brand/15 text-brand",
                    )}
                  >
                    <Bell className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{nt.title}</p>
                    {nt.body && <p className="mt-0.5 text-sm text-muted-foreground">{nt.body}</p>}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {new Date(nt.created_at).toLocaleString("ko-KR")}
                    </p>
                  </div>
                  {!nt.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand" />}
                </CardContent>
              </Card>
            );
            return (
              <li key={nt.id}>
                {nt.request_id ? <Link href={`/requests/${nt.request_id}`}>{inner}</Link> : inner}
              </li>
            );
          })}
        </ul>
      ) : (
        <Card><CardContent className="p-10 text-center text-sm text-muted-foreground">알림이 없습니다.</CardContent></Card>
      )}
    </div>
  );
}
