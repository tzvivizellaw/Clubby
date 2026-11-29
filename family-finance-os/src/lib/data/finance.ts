/**
 * שכבת חישובים מעל בסיס הנתונים — כל פונקציה מקבלת householdId שאומת בצד השרת.
 * הנוסחאות מתועדות ב-docs/FORMULAS.md.
 */
import type { Db } from "@/lib/db";
import { addDays, addMonths, diffDays, fromISODate, monthEnd, monthRange, monthStart, toISODate, type ISODate } from "@/lib/core/dates";
import { toLedgerTx } from "./mappers";
import { inPeriod, toBudgetEntries, toIncomeEntries, totalSpend, type BudgetEntry, type LedgerPolicy } from "@/lib/engines/ledger";
import { computeBudget, type BudgetSummary } from "@/lib/engines/budget";
import { buildForecast, type ForecastResult } from "@/lib/engines/forecast";
import { nextOccurrence } from "@/lib/engines/recurring";
import type { LedgerTx } from "@/lib/engines/types";

export async function loadLedger(db: Db, householdId: string) {
  const [rows, household] = await Promise.all([
    db.transaction.findMany({ where: { householdId }, include: { splits: true }, orderBy: { transactionDate: "asc" } }),
    db.household.findUniqueOrThrow({ where: { id: householdId } }),
  ]);
  const policy: LedgerPolicy = { installmentPolicy: household.installmentPolicy, refundPolicy: household.refundPolicy };
  const txs = rows.map(toLedgerTx);
  return { rows, txs, policy, household, entries: toBudgetEntries(txs, policy), income: toIncomeEntries(txs) };
}

export type Ledger = Awaited<ReturnType<typeof loadLedger>>;

export async function findBudgetForMonth(db: Db, householdId: string, year: number, month: number, memberId: string | null = null) {
  return db.monthlyBudget.findFirst({ where: { householdId, periodType: "MONTHLY", year, month, memberId }, include: { allocations: { include: { category: true } } } });
}

export async function budgetCommitments(db: Db, householdId: string, ledger: Ledger, start: ISODate, end: ISODate, today: ISODate): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  const recurring = await db.recurringPayment.findMany({ where: { householdId, isActive: true, direction: -1, status: { not: "DISMISSED" } } });
  for (const r of recurring) {
    if (!r.categoryId) continue;
    let d = toISODate(r.nextExpectedDate);
    const last = toISODate(r.lastChargeDate);
    let guard = 0;
    while ((d <= today || d <= last) && guard++ < 60) d = nextOccurrence(d, r.frequency, Number(last.slice(8, 10)));
    while (d <= end && guard++ < 120) {
      if (d >= start) m.set(r.categoryId, (m.get(r.categoryId) ?? 0) + r.expectedAmountMinor);
      d = nextOccurrence(d, r.frequency, Number(last.slice(8, 10)));
    }
  }
  if (ledger.policy.installmentPolicy === "PER_INSTALLMENT") {
    for (const p of installmentPlans(ledger.txs)) {
      if (!p.categoryId) continue;
      for (let k = 1; k <= p.remaining; k++) {
        const d = addMonths(p.lastBillingDate, k);
        if (d >= start && d <= end && d > today) m.set(p.categoryId, (m.get(p.categoryId) ?? 0) + p.amountMinor);
      }
    }
  }
  return m;
}

export function installmentPlans(txs: LedgerTx[]) {
  const plans = new Map<string, LedgerTx[]>();
  for (const t of txs) if (t.installmentPlanId && t.transactionStatus !== "CANCELLED") {
    const arr = plans.get(t.installmentPlanId) ?? []; arr.push(t); plans.set(t.installmentPlanId, arr);
  }
  return [...plans.entries()].map(([planId, list]) => {
    const last = list.reduce((a, b) => ((a.installmentNumber ?? 0) >= (b.installmentNumber ?? 0) ? a : b));
    const count = last.installmentCount ?? list.length;
    const paidAmounts = list.reduce((s, t) => s - t.amountMinor, 0);
    return {
      planId, cardId: last.cardId, description: last.originalDescription, categoryId: last.categoryId,
      amountMinor: -last.amountMinor, count, maxNumber: last.installmentNumber ?? list.length,
      remaining: Math.max(count - (last.installmentNumber ?? list.length), 0),
      lastBillingDate: last.billingDate ?? last.transactionDate, purchaseDate: last.transactionDate,
      totalMinor: last.installmentTotalMinor ?? -last.amountMinor * count, reportedMinor: paidAmounts,
    };
  });
}

export async function monthBudget(db: Db, householdId: string, ledger: Ledger, year: number, month: number, today: ISODate, memberId: string | null = null) {
  const { start, end } = monthRange(year, month);
  const budget = await findBudgetForMonth(db, householdId, year, month, memberId);
  let entries = inPeriod(ledger.entries, start, end);
  if (memberId) entries = entries.filter((e) => e.memberId === memberId);
  const recurringIds = await recurringTxIds(db, householdId, ledger);
  const commitments = await budgetCommitments(db, householdId, ledger, start, end, today);
  const summary: BudgetSummary | null = budget
    ? computeBudget({ allocations: budget.allocations.map((a) => ({ categoryId: a.categoryId, plannedMinor: a.plannedMinor, rolledInMinor: a.rolledInMinor, rollover: a.rollover })),
        entries, periodStart: start, periodEnd: end, today, commitmentsByCategory: commitments, recurringTxIds: recurringIds })
    : null;
  return { budget, summary, entries, start, end };
}

async function recurringTxIds(db: Db, householdId: string, ledger: Ledger): Promise<Set<string>> {
  const rec = await db.recurringPayment.findMany({ where: { householdId, isActive: true, status: { not: "DISMISSED" } }, select: { normalizedMerchant: true } });
  const names = new Set(rec.map((r) => r.normalizedMerchant));
  return new Set(ledger.txs.filter((t) => t.normalizedMerchant && names.has(t.normalizedMerchant)).map((t) => t.id));
}

export async function computeForecast(db: Db, householdId: string, ledger: Ledger, today: ISODate, horizonDays = 90) {
  const [accounts, cards, recurring, loans, manual] = await Promise.all([
    db.financialAccount.findMany({ where: { householdId, isActive: true } }),
    db.paymentCard.findMany({ where: { householdId, isActive: true } }),
    db.recurringPayment.findMany({ where: { householdId, isActive: true, status: { not: "DISMISSED" } }, include: { category: true } }),
    db.loan.findMany({ where: { householdId } }),
    db.forecastEntry.findMany({ where: { householdId, isActive: true } }),
  ]);
  const checking = accounts.filter((a) => a.accountType === "CHECKING");
  const known = checking.filter((a) => a.balanceMinor !== null);
  const startingBalanceMinor = known.reduce((s, a) => s + (a.balanceMinor ?? 0), 0);
  const missingBalances = checking.filter((a) => a.balanceMinor === null).map((a) => a.name);

  const cardById = new Map(cards.map((c) => [c.id, c]));
  const cycles = new Map<string, { cardId: string; billingDate: ISODate; knownMinor: number }>();
  for (const t of ledger.txs) {
    if (!t.cardId || t.transactionStatus === "CANCELLED") continue;
    const card = cardById.get(t.cardId);
    let bd = t.billingDate;
    if (!bd && card?.billingDay) { bd = addMonths(`${t.transactionDate.slice(0, 7)}-01`, 1, card.billingDay); }
    if (!bd || bd <= today) continue;
    const k = `${t.cardId}|${bd}`;
    const c = cycles.get(k) ?? { cardId: t.cardId, billingDate: bd, knownMinor: 0 };
    c.knownMinor += -t.amountMinor;
    cycles.set(k, c);
  }

  // ממוצע 3 מחזורי חיוב אחרונים שכבר חויבו
  const avgCard = new Map<string, number>();
  for (const card of cards) {
    const past = new Map<string, number>();
    for (const t of ledger.txs) if (t.cardId === card.id && t.billingDate && t.billingDate <= today && t.transactionStatus !== "CANCELLED")
      past.set(t.billingDate, (past.get(t.billingDate) ?? 0) - t.amountMinor);
    const last3 = [...past.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 3).map(([, v]) => v);
    if (last3.length) avgCard.set(card.id, Math.round(last3.reduce((s, v) => s + v, 0) / last3.length));
  }

  const loanCategoryIds = new Set(recurring.filter((r) => r.category?.systemKey === "loans").map((r) => r.id));
  const recurringNames = new Set(recurring.map((r) => r.normalizedMerchant));
  const recurringInput = recurring.filter((r) => !(loans.length > 0 && loanCategoryIds.has(r.id))).map((r) => ({
    id: r.id, name: r.merchantName, direction: (r.direction < 0 ? -1 : 1) as -1 | 1, amountMinor: r.expectedAmountMinor, frequency: r.frequency,
    lastChargeDate: toISODate(r.lastChargeDate), nextExpectedDate: toISODate(r.nextExpectedDate), cardId: r.cardId, confirmed: r.status === "CONFIRMED", isActive: r.isActive,
  }));

  // הוצאה משתנה מהעו"ש: 3 חודשים מלאים אחרונים, ללא חיובי כרטיס/העברות/הלוואות/חיסכון/חוזרים
  const from = monthStart(addMonths(today, -3));
  const to = addDays(monthStart(today), -1);
  const excludedTypes = new Set(["CARD_SETTLEMENT", "INTERNAL_TRANSFER", "LOAN_PAYMENT", "SAVINGS_DEPOSIT", "INVESTMENT"]);
  const bankVar = ledger.txs.filter((t) => t.accountId && !t.cardId && t.amountMinor < 0 && t.transactionStatus !== "CANCELLED" && !t.isInternalTransfer &&
    !excludedTypes.has(t.transactionType) && !(t.normalizedMerchant && recurringNames.has(t.normalizedMerchant)) && t.transactionDate >= from && t.transactionDate <= to)
    .reduce((s, t) => s - t.amountMinor, 0);
  const monthsCount = Math.max(1, Math.round(diffDays(from, to) / 30));

  const result: ForecastResult = buildForecast({
    today, horizonDays, startingBalanceMinor,
    cards: cards.map((c) => ({ id: c.id, name: c.name, billingDay: c.billingDay, cycleLagMonths: cycleLag(ledger.txs, c.id) })),
    cardCycles: [...cycles.values()],
    recurring: recurringInput,
    loans: loans.map((l) => ({ id: l.id, name: l.name, monthlyPaymentMinor: l.monthlyPaymentMinor, paymentDay: l.paymentDay, startDate: toISODate(l.startDate), endDate: l.endDate ? toISODate(l.endDate) : null })),
    manual: manual.map((m) => ({ id: m.id, description: m.description, date: toISODate(m.date), amountMinor: m.amountMinor, kind: m.kind, frequency: m.frequency, endDate: m.endDate ? toISODate(m.endDate) : null })),
    installments: installmentPlans(ledger.txs).filter((p) => p.remaining > 0).map((p) => ({ planId: p.planId, cardId: p.cardId, description: p.description, amountMinor: p.amountMinor, remaining: p.remaining, lastBillingDate: p.lastBillingDate })),
    avgMonthlyCardSpendMinor: avgCard,
    avgMonthlyBankVariableMinor: Math.round(bankVar / monthsCount),
  });
  return { ...result, startingBalanceMinor, missingBalances, balanceAsOf: known.map((a) => a.balanceAsOf).filter(Boolean).sort()[0] ?? null };
}

export interface DashboardKpis {
  checkingTotalMinor: number | null;
  checkingMissing: string[];
  balanceAsOf: Date | null;
  monthExpensesMinor: number;
  monthIncomeMinor: number;
  budgetRemainingMinor: number | null;
  luxuryMinor: number;
  wasteMinor: number;
  futureCardChargesMinor: number;
  expectedSavingsMinor: number | null;
  projectedFreeMinor: number | null;
  loanPaymentsMonthMinor: number;
  unclassifiedCount: number;
  txCountMonth: number;
}

export async function dashboard(db: Db, householdId: string, today: ISODate) {
  const ledger = await loadLedger(db, householdId);
  const [y, m] = today.split("-").map(Number) as [number, number];
  const { summary, entries, start, end, budget } = await monthBudget(db, householdId, ledger, y, m, today);
  const fc = await computeForecast(db, householdId, ledger, today);

  const monthIncome = inPeriod(ledger.income, start, end).reduce((s, e) => s + e.amountMinor, 0);
  const monthExpenses = totalSpend(entries);
  const luxury = entries.filter((e) => e.necessity === "discretionary" || e.necessity === "waste").reduce((s, e) => s + e.spendMinor, 0);
  const waste = entries.filter((e) => e.necessity === "waste").reduce((s, e) => s + e.spendMinor, 0);
  const futureCard = ledger.txs.filter((t) => t.cardId && t.transactionStatus !== "CANCELLED" && (t.billingDate === null || t.billingDate > today)).reduce((s, t) => s - t.amountMinor, 0);
  const loanMonth = ledger.txs.filter((t) => t.transactionType === "LOAN_PAYMENT" && t.transactionStatus !== "CANCELLED" && t.transactionDate >= start && t.transactionDate <= end).reduce((s, t) => s - t.amountMinor, 0);

  // חיסכון צפוי לחודש = הכנסות (בפועל + צפויות עד סוף החודש) − הוצאה צרכנית צפויה לסוף החודש − תשלומי הלוואות
  const restIncome = fc.items.filter((i) => i.date <= end && i.amountMinor > 0).reduce((s, i) => s + i.amountMinor, 0);
  const projectedSpend = summary ? summary.forecastEndMinor + summary.unbudgetedActualMinor : monthExpenses;
  const expectedSavings = monthIncome + restIncome - projectedSpend - loanMonth;

  const monthEndDay = fc.days.find((d) => d.date === end);
  const projectedFree = monthEndDay ? monthEndDay.base - (budget?.minSavingsMinor ?? 0) : null;
  const unclassified = ledger.rows.filter((r) => r.classificationSource === "NONE" && r.isBudgetRelevant && r.transactionStatus !== "CANCELLED").length;

  const kpis: DashboardKpis = {
    checkingTotalMinor: fc.missingBalances.length && fc.startingBalanceMinor === 0 ? null : fc.startingBalanceMinor,
    checkingMissing: fc.missingBalances, balanceAsOf: fc.balanceAsOf,
    monthExpensesMinor: monthExpenses, monthIncomeMinor: monthIncome,
    budgetRemainingMinor: summary ? summary.totalRemainingMinor : null,
    luxuryMinor: luxury, wasteMinor: waste, futureCardChargesMinor: futureCard,
    expectedSavingsMinor: expectedSavings, projectedFreeMinor: projectedFree,
    loanPaymentsMonthMinor: loanMonth, unclassifiedCount: unclassified,
    txCountMonth: ledger.rows.filter((r) => toISODate(r.transactionDate) >= start && toISODate(r.transactionDate) <= end).length,
  };

  // גרף: הוצאה מצטברת לאורך החודש מול החודש הקודם
  const prevStart = monthStart(addMonths(start, -1));
  const prevEnd = monthEnd(prevStart);
  const prevEntries = inPeriod(ledger.entries, prevStart, prevEnd);
  const daily: { day: number; current: number | null; previous: number }[] = [];
  let cur = 0, prev = 0;
  const lastDay = Number(end.slice(8));
  for (let d = 1; d <= lastDay; d++) {
    const ds = `${start.slice(0, 8)}${String(d).padStart(2, "0")}`;
    const pd = `${prevStart.slice(0, 8)}${String(d).padStart(2, "0")}`;
    cur += entries.filter((e) => e.date === ds).reduce((s, e) => s + e.spendMinor, 0);
    prev += prevEntries.filter((e) => e.date === pd).reduce((s, e) => s + e.spendMinor, 0);
    daily.push({ day: d, current: ds <= today ? cur : null, previous: prev });
  }

  return { kpis, summary, budget, entries, prevEntries, daily, forecast: fc, ledger, period: { start, end } };
}

export function groupByCategory(entries: BudgetEntry[]) {
  const m = new Map<string | null, number>();
  for (const e of entries) m.set(e.categoryId, (m.get(e.categoryId) ?? 0) + e.spendMinor);
  return m;
}

export { fromISODate };

/** פיגור המחזור החציוני (בחודשים) בין חודש הרכישה לחודש החיוב, לפי עסקאות שאינן בתשלומים. */
export function cycleLag(txs: LedgerTx[], cardId: string): number | null {
  const lags = txs.filter((t) => t.cardId === cardId && t.billingDate && !t.installmentPlanId)
    .map((t) => (Number(t.billingDate!.slice(0, 4)) * 12 + Number(t.billingDate!.slice(5, 7))) - (Number(t.transactionDate.slice(0, 4)) * 12 + Number(t.transactionDate.slice(5, 7))))
    .sort((a, b) => a - b);
  if (!lags.length) return null;
  return lags[Math.floor(lags.length / 2)]!;
}
