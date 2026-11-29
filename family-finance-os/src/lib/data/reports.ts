import type { Db } from "@/lib/db";
import { addMonths, formatMonthHe, monthEnd, toISODate } from "@/lib/core/dates";
import { inPeriod } from "@/lib/engines/ledger";
import { computeBudget } from "@/lib/engines/budget";
import { loadLedger } from "./finance";

/** דוח חודשי/שנתי: הכנסות מול הוצאות, קטגוריות, בזבוזים, השוואה בין חודשים, חיסכון, תחזית (תקציב) מול ביצוע. */
export async function buildReport(db: Db, householdId: string, opts: { year: number; month: number | null; today: string }) {
  const ledger = await loadLedger(db, householdId);
  const categories = await db.category.findMany({ where: { householdId } });
  const catName = new Map(categories.map((c) => [c.id, c]));
  const start = opts.month ? `${opts.year}-${String(opts.month).padStart(2, "0")}-01` : `${opts.year}-01-01`;
  const end = opts.month ? monthEnd(start) : `${opts.year}-12-31`;
  const entries = inPeriod(ledger.entries, start, end);
  const income = inPeriod(ledger.income, start, end).reduce((s, e) => s + e.amountMinor, 0);
  const expenses = entries.reduce((s, e) => s + e.spendMinor, 0);
  const savingsDeposits = ledger.txs.filter((t) => t.transactionType === "SAVINGS_DEPOSIT" && t.transactionStatus !== "CANCELLED" && t.transactionDate >= start && t.transactionDate <= end).reduce((s, t) => s - t.amountMinor, 0);
  const loanPayments = ledger.txs.filter((t) => t.transactionType === "LOAN_PAYMENT" && t.transactionStatus !== "CANCELLED" && t.transactionDate >= start && t.transactionDate <= end).reduce((s, t) => s - t.amountMinor, 0);

  const byCategory = new Map<string, number>();
  for (const e of entries) { const k = e.categoryId ?? "none"; byCategory.set(k, (byCategory.get(k) ?? 0) + e.spendMinor); }
  const categoryRows = [...byCategory.entries()].filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1])
    .map(([id, v]) => ({ id, name: id === "none" ? "ללא קטגוריה" : catName.get(id)?.name ?? "—", color: catName.get(id)?.color ?? "#94a3b8", amountMinor: v, shareBps: expenses ? Math.round((v / expenses) * 10000) : 0 }));
  const necessity = { essential: 0, discretionary: 0, waste: 0, unreviewed: 0 } as Record<string, number>;
  for (const e of entries) necessity[e.necessity] = (necessity[e.necessity] ?? 0) + e.spendMinor;

  // השוואה בין חודשים — 12 חודשים אחורה מסוף התקופה
  const months = Array.from({ length: opts.month ? 6 : 12 }, (_, i) => addMonths(`${end.slice(0, 7)}-01`, -(opts.month ? 5 : 11) + i));
  const monthly = months.map((m) => {
    const me = monthEnd(m);
    const ex = inPeriod(ledger.entries, m, me).reduce((s, e) => s + e.spendMinor, 0);
    const inc = inPeriod(ledger.income, m, me).reduce((s, e) => s + e.amountMinor, 0);
    const waste = inPeriod(ledger.entries, m, me).filter((e) => e.necessity === "waste" || e.necessity === "discretionary").reduce((s, e) => s + e.spendMinor, 0);
    return { key: m.slice(0, 7), month: formatMonthHe(m), income: inc, expenses: ex, net: inc - ex, luxury: waste, hasData: ledger.txs.some((t) => t.transactionDate >= m && t.transactionDate <= me) };
  });

  // תקציב (תחזית) מול ביצוע
  const budgets = await db.monthlyBudget.findMany({ where: { householdId, memberId: null, periodType: "MONTHLY", ...(opts.month ? { year: opts.year, month: opts.month } : { year: opts.year }) }, include: { allocations: true } });
  const planVsActual = budgets.map((b) => {
    const s = toISODate(b.startDate), e = toISODate(b.endDate);
    const sum = computeBudget({ allocations: b.allocations, entries: inPeriod(ledger.entries, s, e), periodStart: s, periodEnd: e, today: opts.today });
    return { name: b.name, planned: sum.totalAvailableMinor, actual: sum.totalActualMinor, unbudgeted: sum.unbudgetedActualMinor };
  });
  const goals = await db.savingsGoal.findMany({ where: { householdId } });

  return { start, end, income, expenses, net: income - expenses, savingsDeposits, loanPayments, categoryRows, necessity, monthly, planVsActual, goals, txCount: entries.length };
}
export type Report = Awaited<ReturnType<typeof buildReport>>;
