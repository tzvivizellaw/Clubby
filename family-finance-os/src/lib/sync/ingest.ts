/**
 * קליטת עסקאות — idempotent. אותה עסקה מאותו מקור לעולם לא נקלטת פעמיים (dedupeKey ייחודי למשק בית).
 * עסקה ממתינה שהופכת לסופית מתעדכנת במקום (לפי pendingExternalId או התאמה רכה), בלי ליצור כפילות.
 * סיווג ידני (categoryLocked) לעולם לא נדרס בסנכרון.
 */
import type { Prisma, SourceType } from "@prisma/client";
import type { Db } from "@/lib/db";
import { addDays, fromISODate } from "@/lib/core/dates";
import { normalizeMerchant } from "@/lib/core/normalize";
import { classify, inferTransactionType, type ClassificationContext } from "@/lib/engines/classification";
import type { ProviderTransaction } from "@/lib/providers/types";

export interface IngestTarget {
  householdId: string;
  sourceType: SourceType;
  scope: string; // למשל connectionId:accountExternalId או csv:accountId
  accountId: string | null;
  cardId: string | null;
  syncJobId?: string | null;
  importBatchId?: string | null;
  memberId?: string | null;
}

export interface IngestResult { created: number; updated: number; unchanged: number; createdIds: string[] }

export const dedupeKeyFor = (target: IngestTarget, externalId: string) => `${target.sourceType}:${target.scope}:${externalId}`;

type Tx = Prisma.TransactionClient;

export async function ingestTransactions(db: Db | Tx, target: IngestTarget, txs: ProviderTransaction[], ctx: ClassificationContext, settlementKeywords: string[]): Promise<IngestResult> {
  const res: IngestResult = { created: 0, updated: 0, unchanged: 0, createdIds: [] };
  const merchantIds = new Map<string, string>();

  for (const p of txs) {
    const key = dedupeKeyFor(target, p.externalId);
    const pendingKey = p.pendingExternalId ? dedupeKeyFor(target, p.pendingExternalId) : null;
    let existing = await db.transaction.findFirst({
      where: { householdId: target.householdId, OR: [{ dedupeKey: key }, { aliasKeys: { has: key } }, ...(pendingKey ? [{ dedupeKey: pendingKey }] : [])] },
    });

    const normalized = normalizeMerchant(p.description);

    // התאמה רכה: עסקה סופית ללא קישור — מחפשים עסקה ממתינה תואמת באותו מקור
    if (!existing && p.status === "POSTED") {
      existing = await db.transaction.findFirst({
        where: {
          householdId: target.householdId, transactionStatus: "PENDING", accountId: target.accountId, cardId: target.cardId,
          amountMinor: p.amountMinor, normalizedMerchant: normalized,
          transactionDate: { gte: fromISODate(addDays(p.transactionDate, -5)), lte: fromISODate(addDays(p.transactionDate, 5)) },
          dedupeKey: { startsWith: `${target.sourceType}:${target.scope}:` },
        },
      });
    }

    if (existing) {
      const data: Prisma.TransactionUpdateInput = {};
      if (existing.transactionStatus !== p.status) data.transactionStatus = p.status;
      if (existing.dedupeKey !== key) { data.dedupeKey = key; data.aliasKeys = { set: [...new Set([...existing.aliasKeys, existing.dedupeKey])] }; data.externalId = p.externalId; }
      if (existing.amountMinor !== p.amountMinor && existing.transactionStatus === "PENDING") data.amountMinor = p.amountMinor;
      const billing = p.billingDate ? fromISODate(p.billingDate) : null;
      if (billing && (!existing.billingDate || existing.billingDate.getTime() !== billing.getTime())) data.billingDate = billing;
      if (p.postingDate && (!existing.postingDate || existing.postingDate.toISOString().slice(0, 10) !== p.postingDate)) data.postingDate = fromISODate(p.postingDate);
      if (Object.keys(data).length === 0) { res.unchanged++; continue; }
      if (target.syncJobId) data.syncJob = { connect: { id: target.syncJobId } };
      await db.transaction.update({ where: { id: existing.id }, data });
      res.updated++;
      continue;
    }

    let merchantId = merchantIds.get(normalized);
    if (!merchantId) {
      const m = await db.merchant.upsert({
        where: { householdId_normalizedName: { householdId: target.householdId, normalizedName: normalized } },
        update: {}, create: { householdId: target.householdId, name: p.description, normalizedName: normalized },
      });
      merchantId = m.id;
      merchantIds.set(normalized, merchantId);
    }

    const type = inferTransactionType({ amountMinor: p.amountMinor, originalDescription: p.description, isCard: target.cardId !== null }, settlementKeywords);
    const cls = classify({ originalDescription: p.description, normalizedMerchant: normalized, amountMinor: p.amountMinor, accountId: target.accountId, cardId: target.cardId, transactionType: type }, ctx);
    const nonConsumer = ["CARD_SETTLEMENT", "INTERNAL_TRANSFER", "SAVINGS_DEPOSIT", "INVESTMENT", "LOAN_PAYMENT"].includes(type);

    const created = await db.transaction.create({
      data: {
        householdId: target.householdId, accountId: target.accountId, cardId: target.cardId, externalId: p.externalId, dedupeKey: key,
        sourceType: target.sourceType, syncJobId: target.syncJobId ?? null, importBatchId: target.importBatchId ?? null,
        transactionDate: fromISODate(p.transactionDate), postingDate: p.postingDate ? fromISODate(p.postingDate) : null,
        billingDate: p.billingDate ? fromISODate(p.billingDate) : null, amountMinor: p.amountMinor, currency: "ILS",
        originalAmountMinor: p.originalAmountMinor ?? null, originalCurrency: p.originalCurrency ?? null, exchangeRate: p.exchangeRate ?? null,
        originalDescription: p.description, normalizedMerchant: normalized, merchantId,
        categoryId: cls?.categoryId ?? null, necessityLevel: cls?.necessityLevel ?? "unreviewed",
        classificationConfidence: cls?.confidence ?? 0, classificationSource: cls?.source ?? "NONE",
        transactionType: type, transactionStatus: p.status, isBudgetRelevant: !nonConsumer, memberId: target.memberId ?? null,
        installmentPlanId: p.installmentPlanRef ? `${target.scope}:${p.installmentPlanRef}` : null,
        installmentNumber: p.installmentNumber ?? null, installmentCount: p.installmentCount ?? null, installmentTotalMinor: p.installmentTotalMinor ?? null,
      },
    });
    res.created++;
    res.createdIds.push(created.id);
  }
  return res;
}
