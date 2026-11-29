/** מנוע כללי התראות — מייצר מועמדים עם dedupeKey כך שהתראה לא תיווצר פעמיים. */
import { formatMinor } from "@/lib/core/money";
import { formatDateHe, type ISODate } from "@/lib/core/dates";
import type { CategoryBudgetStatus } from "./budget";
import { crossedThresholds } from "./budget";

export type AlertSeverity = "INFO" | "WARNING" | "CRITICAL";
export interface AlertCandidate { type: string; severity: AlertSeverity; title: string; body: string; dedupeKey: string; entityType?: string; entityId?: string }

export function budgetAlerts(period: string, statuses: (CategoryBudgetStatus & { categoryName: string })[]): AlertCandidate[] {
  const out: AlertCandidate[] = [];
  for (const s of statuses) {
    const crossed = crossedThresholds(s.utilizationBps);
    const top = crossed[crossed.length - 1];
    if (top !== undefined) {
      const pct = top / 100;
      out.push({ type: "BUDGET_THRESHOLD", severity: top >= 10000 ? "CRITICAL" : top >= 9000 ? "WARNING" : "INFO",
        title: top >= 10000 ? `חריגה מתקציב: ${s.categoryName}` : `ניצול ${pct}% מתקציב ${s.categoryName}`,
        body: `נוצלו ${formatMinor(s.actualMinor)} מתוך ${formatMinor(s.availableMinor)}.`,
        dedupeKey: `budget:${period}:${s.categoryId}:${top}`, entityType: "Category", entityId: s.categoryId });
    }
    if (s.forecastIsEstimate && s.forecastEndMinor > s.availableMinor && (s.utilizationBps ?? 0) < 10000) {
      out.push({ type: "BUDGET_PROJECTED_OVERRUN", severity: "WARNING", title: `צפויה חריגה: ${s.categoryName}`,
        body: `לפי קצב ההוצאה, צפי לסוף התקופה ${formatMinor(s.forecastEndMinor)} מול תקציב ${formatMinor(s.availableMinor)} (הערכה).`,
        dedupeKey: `budget-proj:${period}:${s.categoryId}`, entityType: "Category", entityId: s.categoryId });
    }
  }
  return out;
}

export function unusualChargeAlerts(txs: { id: string; amountMinor: number; normalizedMerchant: string | null; originalDescription: string; transactionDate: ISODate }[]): AlertCandidate[] {
  const byMerchant = new Map<string, number[]>();
  for (const t of txs) if (t.amountMinor < 0 && t.normalizedMerchant) {
    const arr = byMerchant.get(t.normalizedMerchant) ?? []; arr.push(-t.amountMinor); byMerchant.set(t.normalizedMerchant, arr);
  }
  const out: AlertCandidate[] = [];
  for (const t of txs) {
    if (t.amountMinor >= 0 || !t.normalizedMerchant) continue;
    const hist = byMerchant.get(t.normalizedMerchant) ?? [];
    if (hist.length < 3) continue;
    const sorted = [...hist].sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)]!;
    const amt = -t.amountMinor;
    if (amt >= med * 3 && amt >= 50_000) {
      out.push({ type: "UNUSUAL_CHARGE", severity: "WARNING", title: `חיוב חריג: ${t.originalDescription}`,
        body: `${formatMinor(amt)} ב-${formatDateHe(t.transactionDate)} — פי ${Math.round(amt / med)} מהחיוב הרגיל בבית עסק זה.`,
        dedupeKey: `unusual:${t.id}`, entityType: "Transaction", entityId: t.id });
    }
  }
  return out;
}

export function lowBalanceAlert(minBalance: { date: ISODate; balanceMinor: number }, thresholdMinor: number): AlertCandidate[] {
  if (minBalance.balanceMinor >= thresholdMinor) return [];
  return [{ type: "LOW_PROJECTED_BALANCE", severity: minBalance.balanceMinor < 0 ? "CRITICAL" : "WARNING",
    title: "יתרה צפויה נמוכה", body: `לפי תחזית הבסיס, היתרה צפויה לרדת ל-${formatMinor(minBalance.balanceMinor)} ב-${formatDateHe(minBalance.date)}.`,
    dedupeKey: `lowbal:${minBalance.date}:${Math.floor(minBalance.balanceMinor / 100_000)}` }];
}
