import Link from "next/link";
import { requireAuth } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTimeHe } from "@/lib/core/dates";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ActionButton } from "@/components/app/action-button";
import { markAlertAction, markAllAlertsReadAction } from "@/app/(app)/actions";

export const dynamic = "force-dynamic";
const SEV: Record<string, { label: string; v: "destructive" | "warning" | "info" }> = { CRITICAL: { label: "קריטי", v: "destructive" }, WARNING: { label: "אזהרה", v: "warning" }, INFO: { label: "מידע", v: "info" } };
const LINK: Record<string, string> = { Transaction: "/transactions/", TransactionMatch: "/matches", RecurringPayment: "/subscriptions", Category: "/budgets", FinancialConnection: "/accounts" };

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const ctx = await requireAuth();
  const sp = await searchParams;
  const alerts = await db.alert.findMany({ where: { householdId: ctx.householdId, ...(sp.all ? {} : { isRead: false }) }, orderBy: [{ isRead: "asc" }, { createdAt: "desc" }], take: 200 });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h1 className="text-xl font-bold sm:text-2xl">התראות</h1><p className="text-xs text-muted-foreground">ניצול תקציב (75%/90%/100%), חריגה צפויה, חיוב חריג, מנוי חדש, התייקרות, יתרה צפויה נמוכה, סנכרון שנכשל, עסקאות לא מסווגות, חשד לכפילות</p></div>
        <div className="flex gap-2">
          <Link href={sp.all ? "/alerts" : "/alerts?all=1"} className="text-sm text-primary underline">{sp.all ? "רק לא נקראו" : "הצגת הכל"}</Link>
          <ActionButton size="sm" variant="outline" action={markAllAlertsReadAction}>סימון הכל כנקרא</ActionButton>
        </div>
      </div>
      <div className="space-y-2">
        {alerts.map((a) => {
          const href = a.entityType ? (a.entityType === "Transaction" ? `${LINK.Transaction}${a.entityId}` : LINK[a.entityType]) : a.type === "UNCLASSIFIED" ? "/transactions?unclassified=1" : a.type === "LOW_PROJECTED_BALANCE" ? "/cashflow" : undefined;
          return (
            <Card key={a.id} className={`flex items-start justify-between gap-3 p-3 ${a.isRead ? "opacity-60" : ""}`}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2"><Badge variant={SEV[a.severity]!.v}>{SEV[a.severity]!.label}</Badge><span className="font-medium">{href ? <Link href={href} className="hover:underline">{a.title}</Link> : a.title}</span></div>
                <p className="mt-1 text-sm text-muted-foreground">{a.body}</p>
                <p className="text-[11px] text-muted-foreground">{formatDateTimeHe(a.createdAt)}</p>
              </div>
              <ActionButton size="sm" variant="ghost" action={markAlertAction.bind(null, a.id, !a.isRead)}>{a.isRead ? "סמן כלא נקרא" : "נקרא"}</ActionButton>
            </Card>
          );
        })}
        {alerts.length === 0 ? <p className="text-sm text-muted-foreground">אין התראות חדשות.</p> : null}
      </div>
    </div>
  );
}
