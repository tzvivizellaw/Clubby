/**
 * ניתוח לאחר סנכרון/יבוא: קישור זיכויים, התאמת חיובי כרטיס, העברות פנימיות, כפילויות, חיובים חוזרים והתראות.
 * כל השלבים idempotent — הרצה חוזרת לא יוצרת התאמות/התראות כפולות.
 */
import type { Db } from "@/lib/db";
import { fromISODate, todayIL } from "@/lib/core/dates";
import { toLedgerTx } from "@/lib/data/mappers";
import { buildCardCycles, findDuplicates, findRefundOriginal, looksLikeCardSettlement, matchCardSettlements, matchInternalTransfers, type CardInfo } from "@/lib/engines/matching";
import { detectRecurring } from "@/lib/engines/recurring";
import { formatMinor } from "@/lib/core/money";
import { refreshAlerts } from "@/lib/data/alerts-service";

export async function applyCardSettlement(db: Db, householdId: string, bankTxId: string) {
  const sys = await db.category.findFirst({ where: { householdId, systemKey: "card_settlement" } });
  await db.transaction.updateMany({
    where: { id: bankTxId, householdId, categoryLocked: false },
    data: { transactionType: "CARD_SETTLEMENT", isBudgetRelevant: false, categoryId: sys?.id ?? null, necessityLevel: "essential", classificationSource: "SYSTEM_RULE", classificationConfidence: 95 },
  });
}

export async function applyInternalTransfer(db: Db, householdId: string, ids: string[]) {
  const sys = await db.category.findFirst({ where: { householdId, systemKey: "transfer" } });
  await db.transaction.updateMany({
    where: { id: { in: ids }, householdId },
    data: { transactionType: "INTERNAL_TRANSFER", isInternalTransfer: true, isBudgetRelevant: false, categoryId: sys?.id ?? null, necessityLevel: "essential", classificationSource: "SYSTEM_RULE", classificationConfidence: 95 },
  });
}

export async function runAnalysis(db: Db, householdId: string) {
  const rows = await db.transaction.findMany({ where: { householdId }, include: { splits: true } });
  const txs = rows.map(toLedgerTx);
  const cardsDb = await db.paymentCard.findMany({ where: { householdId }, include: { institution: true } });
  const cards: CardInfo[] = cardsDb.map((c) => ({ id: c.id, last4: c.last4, settlementAccountId: c.settlementAccountId, keywords: c.institution.settlementKeywords }));
  const existingMatches = await db.transactionMatch.findMany({ where: { householdId } });
  const matchedPrimary = new Set(existingMatches.map((m) => `${m.type}|${m.primaryTransactionId}`));

  // 1. זיכויים
  for (const t of txs.filter((x) => x.transactionType === "REFUND" && !x.refundOfId)) {
    const orig = findRefundOriginal(t, txs.filter((x) => x.cardId === t.cardId && x.accountId === t.accountId));
    if (orig) {
      await db.transaction.updateMany({ where: { id: t.id, householdId }, data: { refundOfId: orig.id, ...(rows.find((r) => r.id === t.id)?.categoryLocked ? {} : { categoryId: orig.categoryId, necessityLevel: orig.necessityLevel }) } });
      t.refundOfId = orig.id;
    }
  }

  // 2. חיובי כרטיס
  const bankTxs = txs.filter((t) => t.accountId && !t.cardId);
  const settlementCandidates = bankTxs.filter((t) => t.amountMinor < 0 && (t.transactionType === "CARD_SETTLEMENT" || looksLikeCardSettlement(t.originalDescription, cards).length > 0));
  for (const s of settlementCandidates) if (s.transactionType !== "CARD_SETTLEMENT" && !rows.find((r) => r.id === s.id)?.categoryLocked) { await applyCardSettlement(db, householdId, s.id); s.transactionType = "CARD_SETTLEMENT"; }
  const cycles = buildCardCycles(txs.filter((t) => t.cardId));
  const usedCycles = new Set(existingMatches.filter((m) => m.type === "CARD_SETTLEMENT" && m.status !== "REJECTED" && m.cardId && m.billingDate).map((m) => `${m.cardId}|${m.billingDate!.toISOString().slice(0, 10)}`));
  const unmatchedSettlements = settlementCandidates.filter((s) => !matchedPrimary.has(`CARD_SETTLEMENT|${s.id}`));
  for (const m of matchCardSettlements(unmatchedSettlements, cards, cycles, usedCycles)) {
    await db.transactionMatch.create({ data: { householdId, type: "CARD_SETTLEMENT", status: m.status, primaryTransactionId: m.bankTxId, cardId: m.cardId,
      billingDate: fromISODate(m.billingDate), expectedTotalMinor: m.expectedTotalMinor, differenceMinor: m.differenceMinor, score: m.score, reasons: m.reasons } });
    matchedPrimary.add(`CARD_SETTLEMENT|${m.bankTxId}`);
  }

  // 3. העברות פנימיות
  const transferPool = bankTxs.filter((t) => !t.isInternalTransfer && t.transactionType !== "CARD_SETTLEMENT" && !matchedPrimary.has(`INTERNAL_TRANSFER|${t.id}`) &&
    !existingMatches.some((m) => m.type === "INTERNAL_TRANSFER" && m.counterpartTransactionId === t.id));
  for (const m of matchInternalTransfers(transferPool)) {
    await db.transactionMatch.create({ data: { householdId, type: "INTERNAL_TRANSFER", status: m.status, primaryTransactionId: m.outTxId, counterpartTransactionId: m.inTxId, score: m.score, reasons: m.reasons } });
    if (m.status === "AUTO_CONFIRMED") await applyInternalTransfer(db, householdId, [m.outTxId, m.inTxId]);
  }

  // 4. כפילויות חשודות
  for (const d of findDuplicates(txs)) {
    if (matchedPrimary.has(`DUPLICATE|${d.txId}`)) continue;
    await db.transactionMatch.create({ data: { householdId, type: "DUPLICATE", status: "SUGGESTED", primaryTransactionId: d.txId, counterpartTransactionId: d.duplicateOfId, score: 60, reasons: d.reasons } });
    const t = txs.find((x) => x.id === d.txId)!;
    await db.alert.upsert({ where: { householdId_dedupeKey: { householdId, dedupeKey: `dup:${d.txId}` } }, update: {},
      create: { householdId, type: "DUPLICATE_SUSPECTED", severity: "WARNING", title: `חשד לחיוב כפול: ${t.originalDescription}`, body: `${formatMinor(-t.amountMinor)} חויב פעמיים בהפרש של עד יום. בדקו מול חברת האשראי.`, dedupeKey: `dup:${d.txId}`, entityType: "Transaction", entityId: d.txId } });
  }

  // 5. חיובים חוזרים
  const merchantsByName = new Map((await db.merchant.findMany({ where: { householdId } })).map((m) => [m.normalizedName, m.id]));
  const freshTxs = (await db.transaction.findMany({ where: { householdId }, include: { splits: true } })).map(toLedgerTx);
  for (const r of detectRecurring(freshTxs)) {
    const existing = await db.recurringPayment.findUnique({ where: { householdId_normalizedMerchant_direction: { householdId, normalizedMerchant: r.normalizedMerchant, direction: r.direction } } });
    const data = {
      merchantName: r.merchantName, categoryId: r.categoryId, accountId: r.accountId, cardId: r.cardId, frequency: r.frequency,
      expectedAmountMinor: r.expectedAmountMinor, lastAmountMinor: r.lastAmountMinor, previousAmountMinor: r.previousAmountMinor,
      firstChargeDate: fromISODate(r.firstChargeDate), lastChargeDate: fromISODate(r.lastChargeDate), nextExpectedDate: fromISODate(r.nextExpectedDate),
      occurrences: r.occurrences, confidence: r.confidence, merchantId: merchantsByName.get(r.normalizedMerchant) ?? null,
    };
    if (!existing) {
      const created = await db.recurringPayment.create({ data: { householdId, normalizedMerchant: r.normalizedMerchant, direction: r.direction, ...data } });
      if (r.direction === -1) await db.alert.upsert({ where: { householdId_dedupeKey: { householdId, dedupeKey: `newsub:${created.id}` } }, update: {},
        create: { householdId, type: "NEW_RECURRING", severity: "INFO", title: `זוהה חיוב חוזר: ${r.merchantName}`, body: `${formatMinor(r.expectedAmountMinor)} בתדירות ${freqHe(r.frequency)}. ניתן לאשר או לבטל בעמוד המנויים.`, dedupeKey: `newsub:${created.id}`, entityType: "RecurringPayment", entityId: created.id } });
    } else {
      await db.recurringPayment.update({ where: { id: existing.id }, data });
    }
    if (r.priceIncreased && r.direction === -1) {
      const rid = existing?.id ?? (await db.recurringPayment.findUniqueOrThrow({ where: { householdId_normalizedMerchant_direction: { householdId, normalizedMerchant: r.normalizedMerchant, direction: r.direction } } })).id;
      await db.alert.upsert({ where: { householdId_dedupeKey: { householdId, dedupeKey: `price:${rid}:${r.previousAmountMinor}-${r.lastAmountMinor}` } }, update: {},
        create: { householdId, type: "RECURRING_AMOUNT_CHANGED", severity: "WARNING", title: `התייקרות: ${r.merchantName}`, body: `החיוב עלה מ-${formatMinor(r.previousAmountMinor)} ל-${formatMinor(r.lastAmountMinor)}.`, dedupeKey: `price:${rid}:${r.previousAmountMinor}-${r.lastAmountMinor}`, entityType: "RecurringPayment", entityId: rid } });
    }
  }

  // 6. התראות תקציב/תחזית/סיווג/התאמות
  await refreshAlerts(db, householdId, todayIL());
}

export function freqHe(f: string): string {
  return ({ WEEKLY: "שבועית", MONTHLY: "חודשית", BIMONTHLY: "דו-חודשית", QUARTERLY: "רבעונית", YEARLY: "שנתית" } as Record<string, string>)[f] ?? f;
}
