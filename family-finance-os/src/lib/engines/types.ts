import type { ISODate } from "@/lib/core/dates";

export type NecessityLevel = "essential" | "discretionary" | "waste" | "unreviewed";
export type TransactionType =
  | "EXPENSE" | "INCOME" | "REFUND" | "INTERNAL_TRANSFER" | "CARD_SETTLEMENT" | "LOAN_PAYMENT"
  | "SAVINGS_DEPOSIT" | "INVESTMENT" | "INTEREST" | "FEE" | "ADJUSTMENT";
export type TransactionStatus = "PENDING" | "POSTED" | "CANCELLED";
export type Frequency = "WEEKLY" | "MONTHLY" | "BIMONTHLY" | "QUARTERLY" | "YEARLY";

export interface LedgerSplit {
  amountMinor: number;
  categoryId: string | null;
  necessityLevel: NecessityLevel;
  memberId: string | null;
}

/** ייצוג עסקה שאינו תלוי בבסיס הנתונים — כל המנועים עובדים עליו. */
export interface LedgerTx {
  id: string;
  accountId: string | null;
  cardId: string | null;
  transactionDate: ISODate;
  billingDate: ISODate | null;
  amountMinor: number;
  transactionType: TransactionType;
  transactionStatus: TransactionStatus;
  isBudgetRelevant: boolean;
  isInternalTransfer: boolean;
  categoryId: string | null;
  necessityLevel: NecessityLevel;
  memberId: string | null;
  refundOfId: string | null;
  normalizedMerchant: string | null;
  originalDescription: string;
  installmentPlanId: string | null;
  installmentNumber: number | null;
  installmentCount: number | null;
  installmentTotalMinor: number | null;
  splits: LedgerSplit[];
}

export function ledgerTx(partial: Partial<LedgerTx> & Pick<LedgerTx, "id" | "transactionDate" | "amountMinor">): LedgerTx {
  return {
    accountId: null, cardId: null, billingDate: null, transactionType: partial.amountMinor < 0 ? "EXPENSE" : "INCOME",
    transactionStatus: "POSTED", isBudgetRelevant: true, isInternalTransfer: false, categoryId: null,
    necessityLevel: "unreviewed", memberId: null, refundOfId: null, normalizedMerchant: null, originalDescription: "",
    installmentPlanId: null, installmentNumber: null, installmentCount: null, installmentTotalMinor: null, splits: [],
    ...partial,
  };
}
