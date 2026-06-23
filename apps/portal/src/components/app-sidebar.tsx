"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { Inbox, SquarePen, Globe, Bell, Wand2, LogOut, ChevronsUpDown } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const roleLabels: Record<string, string> = {
  ADMIN: "관리자",
  INTERNAL_PM: "PM",
  INTERNAL_DEV: "개발자",
  CLIENT_USER: "클라이언트",
};

const nav = [
  { href: "/dashboard", label: "요청", icon: Inbox, match: (p: string) => p === "/dashboard" || p.startsWith("/requests") },
  { href: "/requests/new", label: "새 요청", icon: SquarePen, match: (p: string) => p === "/requests/new" },
  { href: "/import", label: "디자인 임포트", icon: Wand2, match: (p: string) => p.startsWith("/import") },
  { href: "/sites", label: "사이트 현황", icon: Globe, match: (p: string) => p.startsWith("/sites") },
  { href: "/notifications", label: "알림", icon: Bell, match: (p: string) => p.startsWith("/notifications") },
] as const;

export function AppSidebar({
  user,
}: {
  user: { name?: string | null; email?: string | null; role: string };
}) {
  const pathname = usePathname();
  const unread = trpc.notification.unreadCount.useQuery(undefined, { refetchInterval: 20_000 });
  const initials = (user.name ?? user.email ?? "?").trim().slice(0, 2);

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar">
      {/* 브랜드 */}
      <div className="flex h-14 items-center gap-2.5 px-5">
        <span className="flex size-7 items-center justify-center rounded-md bg-primary text-[13px] font-bold text-primary-foreground">
          SI
        </span>
        <span className="text-sm font-semibold tracking-tight">클라이언트 포털</span>
      </div>

      {/* 네비 */}
      <nav className="flex flex-1 flex-col gap-0.5 px-3 py-2">
        {nav.map((item) => {
          const active = item.match(pathname);
          const Icon = item.icon;
          const showBadge = item.href === "/notifications" && (unread.data ?? 0) > 0;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "group flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground",
              )}
            >
              <Icon className="size-4" />
              <span className="flex-1">{item.label}</span>
              {showBadge && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-[11px] font-semibold text-brand-foreground">
                  {unread.data! > 99 ? "99+" : unread.data}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* 유저 메뉴 */}
      <div className="p-3">
        <DropdownMenu>
          <DropdownMenuTrigger className="flex w-full items-center gap-2.5 rounded-md p-2 text-left transition-colors hover:bg-sidebar-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Avatar>
              <AvatarFallback>{initials}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{user.name}</p>
              <p className="truncate text-xs text-muted-foreground">
                {roleLabels[user.role] ?? user.role}
              </p>
            </div>
            <ChevronsUpDown className="size-4 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" className="w-52">
            <DropdownMenuLabel className="truncate font-normal text-muted-foreground">
              {user.email}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => signOut({ redirectTo: "/login" })}>
              <LogOut className="size-4" />
              로그아웃
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  );
}
