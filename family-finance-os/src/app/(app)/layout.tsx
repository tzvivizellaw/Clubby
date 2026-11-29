import Link from "next/link";
import { Bell, LogOut } from "lucide-react";
import { requireAuth } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { BottomNav, Sidebar } from "@/components/app/nav";
import { logoutAction } from "@/app/auth-actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireAuth();
  const [household, unread] = await Promise.all([
    db.household.findUniqueOrThrow({ where: { id: ctx.householdId } }),
    db.alert.count({ where: { householdId: ctx.householdId, isRead: false } }),
  ]);
  return (
    <div className="flex min-h-dvh">
      <Sidebar householdName={household.name} unread={unread} />
      <div className="flex min-w-0 flex-1 flex-col">
        {household.isDemo ? (
          <div className="no-print bg-amber-100 px-4 py-1.5 text-center text-xs font-medium text-amber-900">
            מצב דמה: כל הנתונים במשק בית זה פיקטיביים ונוצרו על ידי ספק דמה. אין חיבור לבנק או לחברת אשראי אמיתיים.
          </div>
        ) : null}
        <header className="no-print sticky top-0 z-30 flex items-center justify-between border-b bg-background/90 px-4 py-2 backdrop-blur lg:px-6">
          <div className="text-sm text-muted-foreground lg:hidden">{household.name}</div>
          <div className="hidden text-sm text-muted-foreground lg:block">שלום, {ctx.displayName}</div>
          <div className="flex items-center gap-1">
            <Link href="/alerts" className="relative rounded-md p-2 hover:bg-secondary" aria-label="התראות">
              <Bell className="h-5 w-5" />
              {unread > 0 ? <span className="absolute -top-0.5 left-0 rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">{unread}</span> : null}
            </Link>
            <form action={logoutAction}><button className="rounded-md p-2 hover:bg-secondary" aria-label="יציאה" title="יציאה"><LogOut className="h-5 w-5" /></button></form>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 pt-4 lg:px-6 lg:pb-8">{children}</main>
      </div>
      <BottomNav unread={unread} />
    </div>
  );
}
