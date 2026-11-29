import Link from "next/link";
import { AlertTriangle, ArrowLeft, FileBarChart, Wrench } from "lucide-react";
import { requireAuth } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dashboard, groupByCategory } from "@/lib/data/finance";
import { lookups } from "@/lib/data/lookups";
import { formatDateTimeHe, formatMonthHe, todayIL } from "@/lib/core/dates";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Kpi } from "@/components/app/kpi";
import { SyncButton } from "@/components/app/sync-button";
import { AddTransactionDialog } from "@/components/app/add-transaction-dialog";
import { BudgetVsActualChart, CategoryPie, ForecastChart, SpendOverMonthChart } from "@/components/app/charts";
import { Money } from "@/components/money";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const ctx = await requireAuth();
  const today = todayIL();
  const [d, lk, lastSync, alerts] = await Promise.all([
    dashboard(db, ctx.householdId, today),
    lookups(db, ctx.householdId),
    db.financialConnection.findFirst({ where: { householdId: ctx.householdId, lastSuccessAt: { not: null } }, orderBy: { lastSuccessAt: "desc" } }),
    db.alert.findMany({ where: { householdId: ctx.householdId, isRead: false, severity: { in: ["WARNING", "CRITICAL"] } }, orderBy: { createdAt: "desc" }, take: 3 }),
  ]);
  const k = d.kpis;
  const catName = new Map(lk.categories.map((c) => [c.id, c]));
  const byCat = [...groupByCategory(d.entries).entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const pie = byCat.slice(0, 8).map(([id, v]) => ({ name: id ? catName.get(id)?.name ?? "אחר" : "ללא קטגוריה", value: v, color: id ? catName.get(id)?.color ?? "#94a3b8" : "#94a3b8" }));
  const prevTotal = d.prevEntries.reduce((s, e) => s + e.spendMinor, 0);
  const budgetBars = (d.summary?.categories ?? []).filter((c) => c.plannedMinor > 0).sort((a, b) => b.availableMinor - a.availableMinor).slice(0, 8)
    .map((c) => ({ name: catName.get(c.categoryId)?.name ?? "", planned: c.availableMinor, actual: Math.max(c.actualMinor, 0) }));
  const hasData = d.ledger.rows.length > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl">דשבורד · {formatMonthHe(today)}</h1>
          <p className="text-xs text-muted-foreground">סנכרון אחרון: {lastSync ? formatDateTimeHe(lastSync.lastSuccessAt) : "טרם בוצע"}{k.balanceAsOf ? ` · יתרות נכון ל-${formatDateTimeHe(k.balanceAsOf)}` : ""}</p>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          <SyncButton />
          <AddTransactionDialog lk={lk} today={today} />
          <Button asChild size="sm" variant="outline"><Link href="/transactions?unclassified=1"><Wrench />תיקון סיווג{k.unclassifiedCount ? ` (${k.unclassifiedCount})` : ""}</Link></Button>
          <Button asChild size="sm" variant="outline"><Link href="/alerts"><AlertTriangle />חריגות</Link></Button>
          <Button asChild size="sm" variant="outline"><Link href="/reports"><FileBarChart />דוח מפורט</Link></Button>
        </div>
      </div>

      {!hasData ? (
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          אין עדיין נתונים במשק הבית. <Link href="/settings/import" className="text-primary underline">ייבאו קובץ CSV</Link> או <Link href="/accounts" className="text-primary underline">הגדירו חשבונות</Link>. המערכת לא ממציאה נתונים — כל סכום יוצג רק לאחר שיתקבל ממקור.
        </CardContent></Card>
      ) : null}

      {alerts.length ? (
        <div className="space-y-2">
          {alerts.map((a) => (
            <Link key={a.id} href="/alerts" className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${a.severity === "CRITICAL" ? "border-red-200 bg-red-50" : "border-amber-200 bg-amber-50"}`}>
              <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${a.severity === "CRITICAL" ? "text-red-600" : "text-amber-600"}`} />
              <div><div className="font-medium">{a.title}</div><div className="text-xs text-muted-foreground">{a.body}</div></div>
            </Link>
          ))}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label='סך יתרות עו"ש' minor={k.checkingTotalMinor} href="/accounts" hint="סכום היתרות האחרונות שהתקבלו מחשבונות העו״ש. חשבון ללא יתרה ידועה אינו נספר." footnote={k.checkingMissing.length ? `חסרה יתרה: ${k.checkingMissing.join(", ")}` : undefined} />
        <Kpi label="הוצאות החודש" minor={k.monthExpensesMinor} href="/transactions" hint="הוצאות צרכניות שנזקפו לחודש: רכישות לפי תאריך עסקה, בניכוי זיכויים. לא כולל חיובי כרטיס בבנק, העברות פנימיות, הלוואות וחיסכון." footnote={prevTotal ? `חודש קודם: ${new Intl.NumberFormat("he-IL", { maximumFractionDigits: 0 }).format(prevTotal / 100)} ₪` : undefined} />
        <Kpi label="הכנסות החודש" minor={k.monthIncomeMinor} hint="תקבולים מסוג הכנסה בחשבונות הבנק בחודש הנוכחי, ללא העברות בין חשבונות המשפחה." tone="good" />
        <Kpi label="יתרה בתקציב" minor={k.budgetRemainingMinor} href="/budgets" hint="תקציב מוגדר + יתרות שהועברו − הוצאות תקציביות − התחייבויות ידועות עד סוף החודש. לא מחושב מיתרת הבנק." tone={k.budgetRemainingMinor !== null && k.budgetRemainingMinor < 0 ? "bad" : undefined} footnote={k.budgetRemainingMinor === null ? "לא הוגדר תקציב לחודש" : undefined} />
        <Kpi label="מותרות ובזבוזים" minor={k.luxuryMinor} href="/waste" hint="הוצאות החודש שסומנו 'לא חיוני' או 'בזבוז'." footnote={k.wasteMinor ? `מתוכן בזבוז: ${new Intl.NumberFormat("he-IL", { maximumFractionDigits: 0 }).format(k.wasteMinor / 100)} ₪` : undefined} tone="warn" />
        <Kpi label="חיובי אשראי עתידיים" minor={k.futureCardChargesMinor} href="/cashflow" hint="סכום עסקאות כרטיס (כולל ממתינות) שמועד החיוב שלהן בבנק טרם הגיע." />
        <Kpi label="חיסכון צפוי החודש" minor={k.expectedSavingsMinor} hint="הכנסות (בפועל + צפויות עד סוף החודש) − הוצאה צרכנית צפויה לסוף החודש − תשלומי הלוואות." estimate tone={k.expectedSavingsMinor !== null && k.expectedSavingsMinor < 0 ? "bad" : "good"} />
        <Kpi label="יתרה פנויה חזויה" minor={k.projectedFreeMinor} href="/cashflow" hint="יתרת העו״ש החזויה לסוף החודש (תחזית בסיס) פחות סכום החיסכון המינימלי שהוגדר בתקציב." estimate />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>הוצאות לאורך החודש</CardTitle><CardDescription>מצטבר, מול החודש הקודם</CardDescription></CardHeader>
          <CardContent><SpendOverMonthChart data={d.daily} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>הוצאות לפי קטגוריה</CardTitle><CardDescription>החודש</CardDescription></CardHeader>
          <CardContent className="grid items-center gap-2 sm:grid-cols-2">
            {pie.length ? <CategoryPie data={pie} /> : <p className="py-8 text-center text-sm text-muted-foreground">אין הוצאות החודש</p>}
            <ul className="space-y-1.5 text-sm">
              {byCat.slice(0, 7).map(([id, v]) => (
                <li key={id ?? "none"} className="flex items-center justify-between gap-2">
                  <Link href={`/transactions?category=${id ?? ""}&from=${d.period.start}&to=${d.period.end}`} className="flex items-center gap-2 hover:underline">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: id ? catName.get(id)?.color : "#94a3b8" }} />{id ? catName.get(id)?.name : "ללא קטגוריה"}
                  </Link>
                  <Money minor={v} cents={false} className="font-medium" />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>תקציב מול ביצוע</CardTitle><CardDescription>{d.budget ? d.budget.name : "לא הוגדר תקציב לחודש"}</CardDescription></CardHeader>
          <CardContent>{budgetBars.length ? <BudgetVsActualChart data={budgetBars} /> : <Link href="/budgets" className="text-sm text-primary underline">הגדרת תקציב</Link>}</CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-start justify-between">
            <div><CardTitle>יתרות צפויות · 90 יום</CardTitle><CardDescription>בסיס, אופטימי ושמרני · שפל בסיס: <Money minor={d.forecast.minBase.balanceMinor} cents={false} /></CardDescription></div>
            <Link href="/cashflow" className="text-xs text-primary">פירוט<ArrowLeft className="inline h-3 w-3" /></Link>
          </CardHeader>
          <CardContent><ForecastChart data={d.forecast.days} /></CardContent>
        </Card>
      </div>
    </div>
  );
}
