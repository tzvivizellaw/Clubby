import type { Transaction, TransactionSplit } from "@prisma/client";
import { toISODate } from "@/lib/core/dates";
import type { LedgerTx } from "@/lib/engines/types";

export function toLedgerTx(t: Transaction & { splits?: TransactionSplit[] }): LedgerTx {
  return {
    id: t.id, accountId: t.accountId, cardId: t.cardId, transactionDate: toISODate(t.transactionDate),
    billingDate: t.billingDate ? toISODate(t.billingDate) : null, amountMinor: t.amountMinor,
    transactionType: t.transactionType, transactionStatus: t.transactionStatus, isBudgetRelevant: t.isBudgetRelevant,
    isInternalTransfer: t.isInternalTransfer, categoryId: t.categoryId, necessityLevel: t.necessityLevel, memberId: t.memberId,
    refundOfId: t.refundOfId, normalizedMerchant: t.normalizedMerchant, originalDescription: t.originalDescription,
    installmentPlanId: t.installmentPlanId, installmentNumber: t.installmentNumber, installmentCount: t.installmentCount,
    installmentTotalMinor: t.installmentTotalMinor,
    splits: (t.splits ?? []).map((s) => ({ amountMinor: s.amountMinor, categoryId: s.categoryId, necessityLevel: s.necessityLevel, memberId: s.memberId })),
  };
}
