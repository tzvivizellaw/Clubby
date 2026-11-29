import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireAuth } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { budgetCommitments, loadLedger } from "@/lib/data/finance";
import { lookups } from "@/lib/data/lookups";
import { addMonths, formatDateHe, formatMonthHe, monthRange, todayIL, toISODate } from "@/lib/core/dates";
import { computeBudget } from "@/lib/engines/budget";
import { inPeriod } from "@/lib/engines/ledger";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Money } from "@/components/money";
import { AllocationEditor, CreateBudgetForm, MinSavingsEditor } from "@/components/app/budget-forms";

export const dynamic = "force-dynamic";

export default async function BudgetsPage({ searchParams }: { searchParams: Promise<{ m?: string; member?: string }> }) {
  const ctx = await requireAuth();
  const sp = await searchParams;
  const today = todayIL();
  const ym = sp.m && /^\d{4}-\d{2}$/.test(sp.m) ? sp.m : today.slice(0, 7);
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const memberId = sp.member || null;
  const [ledger, lk] = await Promise.all([loadLedger(db, ctx.householdId), lookups(db, ctx.householdId)]);
  const { start, end } = monthRange(y, m);
  const budgets = await db.monthlyBudget.findMany({
    where: { householdId: ctx.householdId, memberId, OR: [{ periodType: "MONTHLY", year: y, month: m }, { periodType: "YEARLY", year: y }, { periodType: "ONE_TIME", endDate: { gte: new Date(`${start}T00:00:00Z`) }, startDate: { lte: new Date(`${end}T00:00:00Z`) } }] },
    include: { allocations: true }, orderBy: [{ periodType: "asc" }, { startDate: "asc" }],
  });
  const catName = new Map(lk.categories.map((c) => [c.id, c]));
  const expenseCats = lk.categories.filter((c) => c.kind === "EXPENSE");
  const canEdit = ctx.role !== "VIEWER";

  const sections = await Promise.all(budgets.map(async (b) => {
    const s = toISODate(b.startDate), e = toISODate(b.endDate);
    let entries = inPeriod(ledger.entries, s, e);
    if (b.memberId) entries = entries.filter((x) => x.memberId === b.memberId);
    const commitments = await budgetCommitments(db, ctx.householdId, ledger, s, e, today);
    const summary = computeBudget({ allocations: b.allocations, entries, periodStart: s, periodEnd: e, today, commitmentsByCategory: commitments });
    const spentBy = new Map<string, number>();
    for (const en of entries) if (en.categoryId) spentBy.set(en.categoryId, (spentBy.get(en.categoryId) ?? 0) + en.spendMinor);
    const unbudgeted = [...spentBy.entries()].filter(([id, v]) => v > 0 && !b.allocations.some((a) => a.categoryId === id) && catName.get(id)?.kind === "EXPENSE");
    return { b, s, e, summary, unbudgeted };
  }));
  const hasMonthly = budgets.some((b) => b.periodType === "MONTHLY");
  const nav = (k: number) => `/budgets?m=${addMonths(`${ym}-01`, k).slice(0, 7)}${memberId ? `&member=${memberId}` : ""}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h1 className="text-xl font-bold sm:text-2xl">ניהול תקציבים</h1><p className="text-xs text-muted-foreground">יתרה = תקציב + יתרה שהועברה − הוצאות שנזקפו − התחייבויות ידועות עד סוף התקופה. לא מבוסס על יתרת הבנק.</p></div>
        <div className="flex items-center gap-1">
          <Button asChild size="icon" variant="outline"><Link href={nav(-1)} aria-label="חודש קודם"><ChevronRight /></Link></Button>
          <span className="min-w-28 text-center text-sm font-medium">{formatMonthHe(`${ym}-01`)}</span>
          <Button asChild size="icon" variant="outline"><Link href={nav(1)} aria-label="חודש הבא"><ChevronLeft /></Link></Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <Link href={`/budgets?m=${ym}`} className={`rounded-full border px-3 py-1 ${!memberId ? "border-primary bg-accent" : ""}`}>כל המשפחה</Link>
        {lk.members.map((mm) => <Link key={mm.id} href={`/budgets?m=${ym}&member=${mm.id}`} className={`rounded-full border px-3 py-1 ${memberId === mm.id ? "border-primary bg-accent" : ""}`}>{mm.name}</Link>)}
      </div>

      {sections.map(({ b, s, e, summary, unbudgeted }) => (
        <Card key={b.id}>
          <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>{b.name}</CardTitle>
              <CardDescription>{b.periodType === "MONTHLY" ? "תקציב חודשי" : b.periodType === "YEARLY" ? "תקציב שנתי" : "תקציב אירוע"} · {formatDateHe(s)} עד {formatDateHe(e)}</CardDescription>
            </div>
            <div className="grid grid-cols-3 gap-4 text-center text-sm">
              <div><div className="text-xs text-muted-foreground">מתוכנן</div><Money minor={summary.totalAvailableMinor} cents={false} className="font-semibold" /></div>
              <div><div className="text-xs text-muted-foreground">בפועל</div><Money minor={summary.totalActualMinor} cents={false} className="font-semibold" /></div>
              <div><div className="text-xs text-muted-foreground">יתרה</div><Money minor={summary.totalRemainingMinor} cents={false} className={`font-semibold ${summary.totalRemainingMinor < 0 ? "text-red-600" : "text-emerald-600"}`} /></div>
            </div>
          </CardHeader>
          <CardContent>
            {b.periodType === "MONTHLY" && canEdit ? <MinSavingsEditor budgetId={b.id} value={b.minSavingsMinor} /> : null}
            <div className="hidden grid-cols-[1.6fr_1fr_1fr_1fr_1fr_1fr_1.4fr] gap-2 border-b pb-2 text-xs text-muted-foreground md:grid">
              <span>קטגוריה</span><span>מתוכנן</span><span>בפועל</span><span>התחייבויות</span><span>יתרה זמינה</span><span>תחזית לסוף</span><span>ניצול</span>
            </div>
            <ul className="divide-y">
              {summary.categories.sort((a, c) => (c.utilizationBps ?? 0) - (a.utilizationBps ?? 0)).map((c) => {
                const alloc = b.allocations.find((a) => a.categoryId === c.categoryId)!;
                const cat = catName.get(c.categoryId);
                return (
                  <li key={c.categoryId} className="grid grid-cols-2 gap-2 py-2.5 text-sm md:grid-cols-[1.6fr_1fr_1fr_1fr_1fr_1fr_1.4fr] md:items-center">
                    <Link href={`/transactions?category=${c.categoryId}&from=${s}&to=${e}`} className="col-span-2 flex items-center gap-2 font-medium hover:underline md:col-span-1">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: cat?.color }} />{cat?.name}{alloc.rollover ? <span className="text-[10px] font-normal text-muted-foreground">(מתגלגל)</span> : null}
                    </Link>
                    <span>{canEdit ? <AllocationEditor budgetId={b.id} categoryId={c.categoryId} plannedMinor={c.plannedMinor} rollover={alloc.rollover} /> : <Money minor={c.plannedMinor} cents={false} />}{c.availableMinor !== c.plannedMinor ? <span className="block text-[11px] text-muted-foreground">+ הועבר <Money minor={c.availableMinor - c.plannedMinor} cents={false} /></span> : null}</span>
                    <span><span className="text-xs text-muted-foreground md:hidden">בפועל: </span><Money minor={c.actualMinor} cents={false} /></span>
                    <span><span className="text-xs text-muted-foreground md:hidden">התחייבויות: </span><Money minor={c.commitmentsMinor} cents={false} /></span>
                    <span className={c.remainingMinor < 0 ? "text-red-600" : ""}><span className="text-xs text-muted-foreground md:hidden">יתרה: </span><Money minor={c.remainingMinor} cents={false} /></span>
                    <span className={c.forecastEndMinor > c.availableMinor ? "text-amber-600" : ""}><span className="text-xs text-muted-foreground md:hidden">תחזית: </span><Money minor={c.forecastEndMinor} cents={false} />{c.forecastIsEstimate ? <span className="text-[10px] text-muted-foreground"> (הערכה)</span> : null}</span>
                    <span className="col-span-2 flex items-center gap-2 md:col-span-1"><Progress valueBps={c.utilizationBps} /><span className="num w-10 text-xs">{c.utilizationBps === null ? "—" : `${Math.round(c.utilizationBps / 100)}%`}</span></span>
                  </li>
                );
              })}
            </ul>
            {unbudgeted.length && b.periodType === "MONTHLY" ? (
              <div className="mt-3 rounded-md bg-secondary/60 p-3 text-sm">
                <div className="mb-1 font-medium">הוצאות בקטגוריות ללא תקציב</div>
                <ul className="space-y-1">
                  {unbudgeted.map(([id, v]) => <li key={id} className="flex items-center justify-between gap-2"><span>{catName.get(id)?.name}: <Money minor={v} cents={false} /></span>{canEdit ? <AllocationEditor budgetId={b.id} categoryId={id} plannedMinor={0} rollover={false} compact /> : null}</li>)}
                </ul>
              </div>
            ) : null}
            {canEdit ? (
              <details className="mt-3 text-sm"><summary className="cursor-pointer text-primary">הוספת קטגוריה לתקציב</summary>
                <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                  {expenseCats.filter((c) => !b.allocations.some((a) => a.categoryId === c.id)).map((c) => <li key={c.id} className="flex items-center justify-between gap-2"><span>{c.name}</span><AllocationEditor budgetId={b.id} categoryId={c.id} plannedMinor={0} rollover={false} compact /></li>)}
                </ul>
              </details>
            ) : null}
          </CardContent>
        </Card>
      ))}

      {sections.length === 0 ? <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">אין תקציב מוגדר לתקופה זו.</CardContent></Card> : null}
      {canEdit ? <CreateBudgetForm year={y} month={m} hasMonthly={hasMonthly} members={lk.members} memberId={memberId} /> : null}
    </div>
  );
}
