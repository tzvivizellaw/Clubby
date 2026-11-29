/**
 * מנוע ספר החשבונות: מתרגם עסקאות לרישומי תקציב (הוצאה צרכנית) ולרישומי הכנסה.
 *
 * הגדרות (מתועדות גם ב-docs/FORMULAS.md):
 * - הוצאה צרכנית = עסקאות מסוג EXPENSE/FEE שאינן מבוטלות, isBudgetRelevant=true, ואינן העברה פנימית.
 *   רכישה בכרטיס נרשמת לפי תאריך העסקה. חיוב חברת האשראי בבנק (CARD_SETTLEMENT) לעולם אינו הוצאה צרכנית.
 * - זיכוי (REFUND) מקטין הוצאה: לפי מדיניות OFFSET_ORIGINAL_PERIOD — בתקופה ובקטגוריה של העסקה המקורית;
 *   לפי OFFSET_REFUND_PERIOD — בתקופת הזיכוי.
 * - עסקה בתשלומים: FULL_AT_PURCHASE — מלוא ההתחייבות נזקפת במועד הרכישה (פעם אחת, בתשלום הראשון הקיים);
 *   PER_INSTALLMENT — כל תשלום נזקף במועד החיוב שלו.
 * - פיצול: אם קיימים פיצולים, הם מחליפים את העסקה בחישוב לפי קטגוריות.
 */
import type { ISODate } from "@/lib/core/dates";
import type { LedgerTx, NecessityLevel } from "./types";

export type InstallmentPolicy = "FULL_AT_PURCHASE" | "PER_INSTALLMENT";
export type RefundPolicy = "OFFSET_ORIGINAL_PERIOD" | "OFFSET_REFUND_PERIOD";

export interface LedgerPolicy {
  installmentPolicy: InstallmentPolicy;
  refundPolicy: RefundPolicy;
}

export const DEFAULT_POLICY: LedgerPolicy = { installmentPolicy: "FULL_AT_PURCHASE", refundPolicy: "OFFSET_ORIGINAL_PERIOD" };

/** spendMinor חיובי = הוצאה; שלילי = קיזוז (זיכוי). */
export interface BudgetEntry {
  txId: string;
  date: ISODate;
  categoryId: string | null;
  necessity: NecessityLevel;
  memberId: string | null;
  merchant: string | null;
  spendMinor: number;
  cardId: string | null;
  accountId: string | null;
}

export interface IncomeEntry {
  txId: string;
  date: ISODate;
  categoryId: string | null;
  amountMinor: number;
  accountId: string | null;
}

const CONSUMER_TYPES = new Set(["EXPENSE", "FEE", "REFUND"]);

export function isConsumerCandidate(tx: LedgerTx): boolean {
  if (tx.transactionStatus === "CANCELLED") return false;
  if (!tx.isBudgetRelevant || tx.isInternalTransfer) return false;
  return CONSUMER_TYPES.has(tx.transactionType);
}

export function toBudgetEntries(txs: LedgerTx[], policy: LedgerPolicy = DEFAULT_POLICY): BudgetEntry[] {
  const byId = new Map(txs.map((t) => [t.id, t]));
  // לכל תוכנית תשלומים — מספר התשלום הנמוך ביותר שקיים בנתונים (נושא את מלוא ההתחייבות)
  const firstInstallment = new Map<string, number>();
  for (const t of txs) {
    if (t.installmentPlanId && t.installmentNumber && t.transactionStatus !== "CANCELLED") {
      const cur = firstInstallment.get(t.installmentPlanId);
      if (cur === undefined || t.installmentNumber < cur) firstInstallment.set(t.installmentPlanId, t.installmentNumber);
    }
  }

  const out: BudgetEntry[] = [];
  for (const tx of txs) {
    if (!isConsumerCandidate(tx)) continue;

    let date = tx.transactionDate;
    let spend = -tx.amountMinor;
    let categoryId = tx.categoryId;
    let necessity = tx.necessityLevel;

    if (tx.transactionType === "REFUND") {
      const original = tx.refundOfId ? byId.get(tx.refundOfId) : undefined;
      if (original) {
        categoryId = categoryId ?? original.categoryId;
        necessity = original.necessityLevel;
        if (policy.refundPolicy === "OFFSET_ORIGINAL_PERIOD") date = original.transactionDate;
      }
    } else if (tx.installmentCount && tx.installmentCount > 1) {
      if (policy.installmentPolicy === "FULL_AT_PURCHASE") {
        const first = tx.installmentPlanId ? firstInstallment.get(tx.installmentPlanId) : tx.installmentNumber;
        if (tx.installmentNumber !== first) continue;
        spend = tx.installmentTotalMinor ?? -tx.amountMinor * tx.installmentCount;
        if (tx.installmentTotalMinor !== null && tx.amountMinor > 0) spend = -tx.installmentTotalMinor;
      } else {
        date = tx.billingDate ?? tx.transactionDate;
      }
    }

    if (tx.splits.length > 0 && !(tx.installmentCount && tx.installmentCount > 1 && policy.installmentPolicy === "FULL_AT_PURCHASE")) {
      for (const s of tx.splits) {
        out.push({ txId: tx.id, date, categoryId: s.categoryId, necessity: s.necessityLevel, memberId: s.memberId ?? tx.memberId,
          merchant: tx.normalizedMerchant, spendMinor: -s.amountMinor, cardId: tx.cardId, accountId: tx.accountId });
      }
      continue;
    }
    out.push({ txId: tx.id, date, categoryId, necessity, memberId: tx.memberId, merchant: tx.normalizedMerchant,
      spendMinor: spend, cardId: tx.cardId, accountId: tx.accountId });
  }
  return out;
}

export function toIncomeEntries(txs: LedgerTx[]): IncomeEntry[] {
  return txs
    .filter((t) => t.transactionStatus !== "CANCELLED" && !t.isInternalTransfer && (t.transactionType === "INCOME" || t.transactionType === "INTEREST") && t.amountMinor > 0)
    .map((t) => ({ txId: t.id, date: t.transactionDate, categoryId: t.categoryId, amountMinor: t.amountMinor, accountId: t.accountId }));
}

export function inPeriod<T extends { date: ISODate }>(entries: T[], start: ISODate, end: ISODate): T[] {
  return entries.filter((e) => e.date >= start && e.date <= end);
}

export function totalSpend(entries: BudgetEntry[]): number {
  return entries.reduce((s, e) => s + e.spendMinor, 0);
}

export function spendByCategory(entries: BudgetEntry[]): Map<string | null, number> {
  const m = new Map<string | null, number>();
  for (const e of entries) m.set(e.categoryId, (m.get(e.categoryId) ?? 0) + e.spendMinor);
  return m;
}

/** תזרים מזומנים בפועל בחשבונות הבנק (כולל חיובי אשראי, ללא העברות פנימיות). */
export function bankCashFlow(txs: LedgerTx[], start: ISODate, end: ISODate): { inflowMinor: number; outflowMinor: number } {
  let inflow = 0, outflow = 0;
  for (const t of txs) {
    if (!t.accountId || t.cardId || t.transactionStatus === "CANCELLED" || t.isInternalTransfer) continue;
    if (t.transactionDate < start || t.transactionDate > end) continue;
    if (t.amountMinor >= 0) inflow += t.amountMinor; else outflow += -t.amountMinor;
  }
  return { inflowMinor: inflow, outflowMinor: outflow };
}
