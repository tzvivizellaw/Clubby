/**
 * מנוע תקציב.
 * יתרת תקציב = (תקציב מתוכנן + יתרה שהועברה) − הוצאות תקציביות שנזקפו לתקופה − התחייבויות ידועות עד סוף התקופה.
 * אין שימוש ביתרת הבנק בחישוב.
 * תחזית לסוף התקופה = בפועל + התחייבויות + קצב הוצאה משתנה × ימים שנותרו (מסומן כהערכה).
 */
import { diffDays, type ISODate } from "@/lib/core/dates";
import { ratioBps } from "@/lib/core/money";
import type { BudgetEntry } from "./ledger";

export interface AllocationInput { categoryId: string; plannedMinor: number; rolledInMinor: number; rollover: boolean }

export interface CategoryBudgetStatus {
  categoryId: string;
  plannedMinor: number;
  availableMinor: number; // planned + rolledIn
  actualMinor: number;
  commitmentsMinor: number;
  remainingMinor: number;
  utilizationBps: number | null; // actual / available
  forecastEndMinor: number;
  forecastIsEstimate: boolean;
  txCount: number;
}

export interface BudgetSummary {
  categories: CategoryBudgetStatus[];
  totalPlannedMinor: number;
  totalAvailableMinor: number;
  totalActualMinor: number;
  totalCommitmentsMinor: number;
  totalRemainingMinor: number;
  unbudgetedActualMinor: number; // הוצאות בקטגוריות ללא תקציב
  forecastEndMinor: number;
}

export function computeBudget(params: {
  allocations: AllocationInput[];
  entries: BudgetEntry[]; // כבר מסוננים לתקופה (ולבן משפחה אם רלוונטי)
  periodStart: ISODate;
  periodEnd: ISODate;
  today: ISODate;
  commitmentsByCategory?: Map<string, number>;
  recurringTxIds?: Set<string>;
}): BudgetSummary {
  const { allocations, entries, periodStart, periodEnd, today } = params;
  const commitments = params.commitmentsByCategory ?? new Map<string, number>();
  const recurringIds = params.recurringTxIds ?? new Set<string>();

  const actualBy = new Map<string, number>();
  const variableBy = new Map<string, number>();
  const countBy = new Map<string, number>();
  for (const e of entries) {
    const k = e.categoryId ?? "__none__";
    actualBy.set(k, (actualBy.get(k) ?? 0) + e.spendMinor);
    countBy.set(k, (countBy.get(k) ?? 0) + 1);
    if (!recurringIds.has(e.txId)) variableBy.set(k, (variableBy.get(k) ?? 0) + e.spendMinor);
  }

  const totalDays = diffDays(periodStart, periodEnd) + 1;
  const isCurrent = today >= periodStart && today <= periodEnd;
  const elapsed = isCurrent ? diffDays(periodStart, today) + 1 : today > periodEnd ? totalDays : 0;
  const remainingDays = Math.max(totalDays - elapsed, 0);

  const categories: CategoryBudgetStatus[] = allocations.map((a) => {
    const actual = actualBy.get(a.categoryId) ?? 0;
    const commit = commitments.get(a.categoryId) ?? 0;
    const available = a.plannedMinor + a.rolledInMinor;
    const variable = Math.max(variableBy.get(a.categoryId) ?? 0, 0);
    const pace = isCurrent && elapsed > 0 ? Math.round((variable / elapsed) * remainingDays) : 0;
    return {
      categoryId: a.categoryId, plannedMinor: a.plannedMinor, availableMinor: available, actualMinor: actual,
      commitmentsMinor: commit, remainingMinor: available - actual - commit,
      utilizationBps: ratioBps(actual, available), forecastEndMinor: actual + commit + pace,
      forecastIsEstimate: pace > 0, txCount: countBy.get(a.categoryId) ?? 0,
    };
  });

  const budgeted = new Set(allocations.map((a) => a.categoryId));
  let unbudgeted = 0;
  for (const [k, v] of actualBy) if (!budgeted.has(k)) unbudgeted += v;

  const sum = (f: (c: CategoryBudgetStatus) => number) => categories.reduce((s, c) => s + f(c), 0);
  return {
    categories,
    totalPlannedMinor: sum((c) => c.plannedMinor),
    totalAvailableMinor: sum((c) => c.availableMinor),
    totalActualMinor: sum((c) => c.actualMinor),
    totalCommitmentsMinor: sum((c) => c.commitmentsMinor),
    totalRemainingMinor: sum((c) => c.remainingMinor),
    unbudgetedActualMinor: unbudgeted,
    forecastEndMinor: sum((c) => c.forecastEndMinor),
  };
}

/** יתרה להעברה לתקופה הבאה (רק אם rollover פעיל). חריגה מועברת כשלילית. */
export function computeRollover(status: CategoryBudgetStatus, rollover: boolean): number {
  if (!rollover) return 0;
  return status.availableMinor - status.actualMinor;
}

export const BUDGET_THRESHOLDS = [7500, 9000, 10000] as const;

export function crossedThresholds(utilizationBps: number | null): number[] {
  if (utilizationBps === null) return [];
  return BUDGET_THRESHOLDS.filter((t) => utilizationBps >= t);
}
