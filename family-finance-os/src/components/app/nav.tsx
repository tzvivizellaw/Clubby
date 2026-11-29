"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wallet, MoreHorizontal } from "lucide-react";
import { NAV } from "./nav-items";
import { cn } from "@/lib/utils";


const MOBILE = ["/", "/transactions", "/budgets", "/cashflow"];

function active(path: string, href: string) { return href === "/" ? path === "/" : path.startsWith(href); }

export function Sidebar({ householdName, unread }: { householdName: string; unread: number }) {
  const path = usePathname();
  return (
    <aside className="no-print sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-l bg-card lg:flex">
      <div className="flex items-center gap-2 border-b p-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Wallet className="h-5 w-5" /></div>
        <div className="min-w-0"><div className="text-sm font-bold">Family Finance OS</div><div className="truncate text-xs text-muted-foreground">{householdName}</div></div>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {NAV.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className={cn("flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors", active(path, href) ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground")}>
            <Icon className="h-4 w-4" /><span className="flex-1">{label}</span>
            {href === "/alerts" && unread > 0 ? <span className="rounded-full bg-red-500 px-1.5 text-[10px] font-semibold text-white">{unread}</span> : null}
          </Link>
        ))}
      </nav>
    </aside>
  );
}

export function BottomNav({ unread }: { unread: number }) {
  const path = usePathname();
  const items = NAV.filter((n) => MOBILE.includes(n.href));
  const moreActive = !MOBILE.some((m) => active(path, m));
  return (
    <nav className="no-print fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      <div className="grid grid-cols-5">
        {items.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px]", active(path, href) ? "text-primary" : "text-muted-foreground")}>
            <Icon className="h-5 w-5" />{label}
          </Link>
        ))}
        <Link href="/more" className={cn("relative flex flex-col items-center gap-0.5 py-2 text-[11px]", moreActive ? "text-primary" : "text-muted-foreground")}>
          <MoreHorizontal className="h-5 w-5" />עוד
          {unread > 0 ? <span className="absolute right-1/4 top-1 h-2 w-2 rounded-full bg-red-500" /> : null}
        </Link>
      </div>
    </nav>
  );
}
