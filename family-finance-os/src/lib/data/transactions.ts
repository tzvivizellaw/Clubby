/**
 * פעולות על עסקאות. כל פעולה:
 *  - מקבלת הקשר מאומת (householdId מהסשן) ומסננת לפיו — גישה למשק בית אחר נכשלת כ"לא נמצא".
 *  - כותבת AuditLog לכל שינוי סיווג/סכום.
 */
import { z } from "zod";
import type { NecessityLevel } from "@prisma/client";
import type { Db } from "@/lib/db";
import { fromISODate } from "@/lib/core/dates";
import { MAX_ABS_MINOR } from "@/lib/core/money";
import { normalizeMerchant } from "@/lib/core/normalize";
import { audit } from "./household";
import { assertRoleLite, type Ctx } from "./ctx";
import { applyCardSettlement, applyInternalTransfer, runAnalysis } from "@/lib/sync/analysis";
import { ingestTransactions } from "@/lib/sync/ingest";
import { loadClassificationContext } from "./classification-context";
import { fileHash, parseTransactionsCsv } from "@/lib/providers/csv";

export class NotFoundError extends Error { constructor(what = "רשומה") { super(`${what} לא נמצאה`); } }

const necessity = z.enum(["essential", "discretionary", "waste", "unreviewed"]);

async function getOwnTx(db: Db, ctx: Ctx, id: string) {
  const t = await db.transaction.findFirst({ where: { id, householdId: ctx.householdId }, include: { splits: true } });
  if (!t) throw new NotFoundError("עסקה");
  return t;
}

async function assertOwnCategory(db: Db, ctx: Ctx, categoryId: string | null | undefined) {
  if (!categoryId) return;
  const c = await db.category.findFirst({ where: { id: categoryId, householdId: ctx.householdId } });
  if (!c) throw new NotFoundError("קטגוריה");
}

export const classificationInput = z.object({
  transactionId: z.string().min(1),
  categoryId: z.string().min(1).nullable(),
  necessityLevel: necessity,
  learnMerchant: z.boolean().default(true),
});

/** תיקון ידני: נועל את העסקה (categoryLocked) — גובר על כל כלל/AI בעתיד. */
export async function setClassification(db: Db, ctx: Ctx, input: z.input<typeof classificationInput>) {
  assertRoleLite(ctx, "MEMBER");
  const p = classificationInput.parse(input);
  const t = await getOwnTx(db, ctx, p.transactionId);
  await assertOwnCategory(db, ctx, p.categoryId);
  const before = { categoryId: t.categoryId, necessityLevel: t.necessityLevel, source: t.classificationSource, confidence: t.classificationConfidence };
  const updated = await db.transaction.update({ where: { id: t.id }, data: { categoryId: p.categoryId, necessityLevel: p.necessityLevel, classificationSource: "MANUAL", classificationConfidence: 100, categoryLocked: true } });
  await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "transaction.classify", entityType: "Transaction", entityId: t.id, before, after: { categoryId: p.categoryId, necessityLevel: p.necessityLevel, source: "MANUAL" } });
  // למידת בית עסק: הסיווג הידני הופך לברירת מחדל לבית העסק (waste לעולם לא נלמד אוטומטית)
  if (p.learnMerchant && t.merchantId && p.categoryId) {
    await db.merchant.update({ where: { id: t.merchantId }, data: { defaultCategoryId: p.categoryId, defaultNecessity: p.necessityLevel === "waste" ? "discretionary" : p.necessityLevel, confirmations: { increment: 1 } } });
  }
  return updated;
}

export const splitInput = z.object({
  transactionId: z.string(),
  splits: z.array(z.object({ amountMinor: z.number().int().refine((n) => Math.abs(n) <= MAX_ABS_MINOR), categoryId: z.string().nullable(), necessityLevel: necessity, memberId: z.string().nullable().optional(), note: z.string().max(200).optional() })).max(20),
});

/** פיצול עסקה לקטגוריות. סכום הפיצולים חייב להיות שווה בדיוק לסכום העסקה (באגורות). */
export async function setSplits(db: Db, ctx: Ctx, input: z.input<typeof splitInput>) {
  assertRoleLite(ctx, "MEMBER");
  const p = splitInput.parse(input);
  const t = await getOwnTx(db, ctx, p.transactionId);
  if (p.splits.length === 1) throw new Error("פיצול דורש לפחות שני חלקים");
  if (p.splits.length > 0) {
    const sum = p.splits.reduce((s, x) => s + x.amountMinor, 0);
    if (sum !== t.amountMinor) throw new Error(`סכום הפיצולים (${sum}) אינו שווה לסכום העסקה (${t.amountMinor})`);
    for (const s of p.splits) { await assertOwnCategory(db, ctx, s.categoryId); if (s.memberId) await assertOwnMember(db, ctx, s.memberId); }
  }
  await db.$transaction([
    db.transactionSplit.deleteMany({ where: { transactionId: t.id } }),
    ...p.splits.map((s) => db.transactionSplit.create({ data: { transactionId: t.id, amountMinor: s.amountMinor, categoryId: s.categoryId, necessityLevel: s.necessityLevel, memberId: s.memberId ?? null, note: s.note } })),
  ]);
  await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "transaction.split", entityType: "Transaction", entityId: t.id, before: t.splits, after: p.splits });
}

async function assertOwnMember(db: Db, ctx: Ctx, memberId: string) {
  const m = await db.householdMember.findFirst({ where: { id: memberId, householdId: ctx.householdId } });
  if (!m) throw new NotFoundError("בן משפחה");
}

export async function setMember(db: Db, ctx: Ctx, transactionId: string, memberId: string | null) {
  assertRoleLite(ctx, "MEMBER");
  const t = await getOwnTx(db, ctx, transactionId);
  if (memberId) await assertOwnMember(db, ctx, memberId);
  await db.transaction.update({ where: { id: t.id }, data: { memberId } });
  await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "transaction.member", entityType: "Transaction", entityId: t.id, before: { memberId: t.memberId }, after: { memberId } });
}

export async function setNotes(db: Db, ctx: Ctx, transactionId: string, notes: string) {
  assertRoleLite(ctx, "MEMBER");
  const t = await getOwnTx(db, ctx, transactionId);
  const clean = z.string().max(1000).parse(notes);
  await db.transaction.update({ where: { id: t.id }, data: { notes: clean || null } });
  await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "transaction.notes", entityType: "Transaction", entityId: t.id, before: { notes: t.notes }, after: { notes: clean } });
}

/** סימון עסקה כהחזר כספי של עסקה אחרת (קיזוז לפי מדיניות משק הבית). */
export async function markRefund(db: Db, ctx: Ctx, refundTxId: string, originalTxId: string | null) {
  assertRoleLite(ctx, "MEMBER");
  const r = await getOwnTx(db, ctx, refundTxId);
  if (r.amountMinor <= 0) throw new Error("החזר כספי חייב להיות סכום חיובי (זיכוי)");
  if (originalTxId) {
    const o = await getOwnTx(db, ctx, originalTxId);
    if (o.amountMinor >= 0) throw new Error("העסקה המקורית חייבת להיות חיוב");
    if (r.amountMinor > -o.amountMinor) throw new Error("ההחזר גדול מהעסקה המקורית");
  }
  await db.transaction.update({ where: { id: r.id }, data: { transactionType: "REFUND", refundOfId: originalTxId, isBudgetRelevant: true } });
  await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "transaction.refund", entityType: "Transaction", entityId: r.id, before: { type: r.transactionType, refundOfId: r.refundOfId }, after: { type: "REFUND", refundOfId: originalTxId } });
}

export const manualExpenseInput = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amountMinor: z.number().int().positive().max(MAX_ABS_MINOR),
  description: z.string().trim().min(1).max(200),
  categoryId: z.string().nullable(),
  necessityLevel: necessity,
  accountId: z.string().nullable(),
  cardId: z.string().nullable(),
  isIncome: z.boolean().default(false),
});

export async function addManualTransaction(db: Db, ctx: Ctx, input: z.input<typeof manualExpenseInput>) {
  assertRoleLite(ctx, "MEMBER");
  const p = manualExpenseInput.parse(input);
  await assertOwnCategory(db, ctx, p.categoryId);
  if (p.accountId && !(await db.financialAccount.findFirst({ where: { id: p.accountId, householdId: ctx.householdId } }))) throw new NotFoundError("חשבון");
  if (p.cardId && !(await db.paymentCard.findFirst({ where: { id: p.cardId, householdId: ctx.householdId } }))) throw new NotFoundError("כרטיס");
  const normalized = normalizeMerchant(p.description);
  const merchant = await db.merchant.upsert({ where: { householdId_normalizedName: { householdId: ctx.householdId, normalizedName: normalized } }, update: {}, create: { householdId: ctx.householdId, name: p.description, normalizedName: normalized } });
  const t = await db.transaction.create({ data: {
    householdId: ctx.householdId, accountId: p.accountId, cardId: p.cardId, dedupeKey: `MANUAL:${ctx.userId}:${crypto.randomUUID()}`, sourceType: "MANUAL",
    transactionDate: fromISODate(p.date), amountMinor: p.isIncome ? p.amountMinor : -p.amountMinor, originalDescription: p.description, normalizedMerchant: normalized, merchantId: merchant.id,
    categoryId: p.categoryId, necessityLevel: p.necessityLevel, classificationSource: "MANUAL", classificationConfidence: 100, categoryLocked: true,
    transactionType: p.isIncome ? "INCOME" : "EXPENSE", memberId: ctx.memberId,
  } });
  await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "transaction.create_manual", entityType: "Transaction", entityId: t.id, after: p });
  return t;
}

export async function deleteManualTransaction(db: Db, ctx: Ctx, id: string) {
  assertRoleLite(ctx, "MEMBER");
  const t = await getOwnTx(db, ctx, id);
  if (t.sourceType !== "MANUAL") throw new Error("ניתן למחוק רק עסקאות שהוזנו ידנית. עסקאות מסונכרנות ניתן לבטל מהתקציב.");
  await db.transaction.delete({ where: { id: t.id } });
  await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "transaction.delete_manual", entityType: "Transaction", entityId: t.id, before: t });
}

/** החרגה/החזרה של עסקה מהתקציב (למשל הוצאה עסקית) — בלי למחוק נתוני מקור. */
export async function setBudgetRelevant(db: Db, ctx: Ctx, id: string, relevant: boolean) {
  assertRoleLite(ctx, "MEMBER");
  const t = await getOwnTx(db, ctx, id);
  await db.transaction.update({ where: { id: t.id }, data: { isBudgetRelevant: relevant } });
  await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "transaction.budget_relevant", entityType: "Transaction", entityId: t.id, before: { isBudgetRelevant: t.isBudgetRelevant }, after: { isBudgetRelevant: relevant } });
}

export const ruleInput = z.object({
  name: z.string().trim().min(1).max(100),
  pattern: z.string().trim().min(2).max(100),
  matchField: z.enum(["MERCHANT", "DESCRIPTION"]).default("MERCHANT"),
  matchType: z.enum(["EQUALS", "CONTAINS", "STARTS_WITH"]).default("CONTAINS"),
  setCategoryId: z.string().nullable(),
  setNecessity: necessity.nullable(),
  priority: z.number().int().min(1).max(1000).default(100),
  /** חובה לסמן במפורש כשהכלל מסווג ל-waste */
  approveWaste: z.boolean().default(false),
  applyToExisting: z.boolean().default(true),
});

export async function createRule(db: Db, ctx: Ctx, input: z.input<typeof ruleInput>) {
  assertRoleLite(ctx, "MEMBER");
  const p = ruleInput.parse(input);
  await assertOwnCategory(db, ctx, p.setCategoryId);
  if (p.setNecessity === "waste" && !p.approveWaste) throw new Error("כלל שמסווג כ'בזבוז' דורש אישור מפורש");
  const rule = await db.classificationRule.create({ data: {
    householdId: ctx.householdId, name: p.name, pattern: p.pattern, matchField: p.matchField, matchType: p.matchType, setCategoryId: p.setCategoryId,
    setNecessity: p.setNecessity, priority: p.priority, approvedByUserId: p.setNecessity === "waste" ? ctx.userId : null, approvedAt: p.setNecessity === "waste" ? new Date() : null,
  } });
  await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "rule.create", entityType: "ClassificationRule", entityId: rule.id, after: rule });
  if (p.applyToExisting) await reclassifyUnlocked(db, ctx);
  return rule;
}

/** סיווג מחדש של עסקאות שלא תוקנו ידנית — שומר Audit לכל שינוי. */
export async function reclassifyUnlocked(db: Db, ctx: Ctx) {
  const { classify } = await import("@/lib/engines/classification");
  const cctx = await loadClassificationContext(db, ctx.householdId);
  const txs = await db.transaction.findMany({ where: { householdId: ctx.householdId, categoryLocked: false, transactionType: { in: ["EXPENSE", "INCOME", "REFUND", "FEE"] } } });
  let changed = 0;
  for (const t of txs) {
    if (t.transactionType === "REFUND" && t.refundOfId) continue;
    const r = classify(t, cctx);
    if (!r) continue;
    if (r.categoryId === t.categoryId && r.necessityLevel === t.necessityLevel) continue;
    await db.transaction.update({ where: { id: t.id }, data: { categoryId: r.categoryId, necessityLevel: r.necessityLevel, classificationConfidence: r.confidence, classificationSource: r.source } });
    await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "transaction.reclassify_auto", entityType: "Transaction", entityId: t.id,
      before: { categoryId: t.categoryId, necessityLevel: t.necessityLevel, source: t.classificationSource }, after: { categoryId: r.categoryId, necessityLevel: r.necessityLevel, source: r.source, ruleId: r.ruleId } });
    changed++;
  }
  return changed;
}

export async function deleteRule(db: Db, ctx: Ctx, id: string) {
  assertRoleLite(ctx, "MEMBER");
  const r = await db.classificationRule.findFirst({ where: { id, householdId: ctx.householdId } });
  if (!r) throw new NotFoundError("כלל");
  await db.classificationRule.update({ where: { id }, data: { isActive: false } });
  await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "rule.deactivate", entityType: "ClassificationRule", entityId: id, before: r });
}

/** אישור/דחיית התאמה (חיוב כרטיס, העברה פנימית, כפילות). */
export async function decideMatch(db: Db, ctx: Ctx, matchId: string, decision: "CONFIRM" | "REJECT") {
  assertRoleLite(ctx, "MEMBER");
  const m = await db.transactionMatch.findFirst({ where: { id: matchId, householdId: ctx.householdId } });
  if (!m) throw new NotFoundError("התאמה");
  await db.transactionMatch.update({ where: { id: m.id }, data: { status: decision === "CONFIRM" ? "CONFIRMED" : "REJECTED", decidedAt: new Date(), decidedById: ctx.userId } });
  if (decision === "CONFIRM") {
    if (m.type === "INTERNAL_TRANSFER" && m.counterpartTransactionId) await applyInternalTransfer(db, ctx.householdId, [m.primaryTransactionId, m.counterpartTransactionId]);
    if (m.type === "CARD_SETTLEMENT") await applyCardSettlement(db, ctx.householdId, m.primaryTransactionId);
    if (m.type === "DUPLICATE") {
      // כפילות מאושרת: העסקה הכפולה מוחרגת מהתקציב (לא נמחקת — נתוני המקור נשמרים)
      await db.transaction.update({ where: { id: m.primaryTransactionId }, data: { isBudgetRelevant: false, notes: "סומנה ככפילות" } });
    }
  } else if (m.type === "INTERNAL_TRANSFER" && m.status === "AUTO_CONFIRMED" && m.counterpartTransactionId) {
    await db.transaction.updateMany({ where: { id: { in: [m.primaryTransactionId, m.counterpartTransactionId] }, householdId: ctx.householdId }, data: { isInternalTransfer: false, isBudgetRelevant: true } });
    for (const id of [m.primaryTransactionId, m.counterpartTransactionId]) {
      const t = await db.transaction.findUniqueOrThrow({ where: { id } });
      await db.transaction.update({ where: { id }, data: { transactionType: t.amountMinor < 0 ? "EXPENSE" : "INCOME" } });
    }
  }
  await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: `match.${decision.toLowerCase()}`, entityType: "TransactionMatch", entityId: m.id, before: { status: m.status } });
}

export const csvImportInput = z.object({
  fileName: z.string().max(200),
  text: z.string().min(1).max(5_000_000),
  accountId: z.string().nullable(),
  cardId: z.string().nullable(),
  positiveIsExpense: z.boolean(),
});

export async function importCsv(db: Db, ctx: Ctx, input: z.input<typeof csvImportInput>) {
  assertRoleLite(ctx, "MEMBER");
  const p = csvImportInput.parse(input);
  if (!p.accountId === !p.cardId) throw new Error("יש לבחור חשבון או כרטיס אחד");
  if (p.accountId && !(await db.financialAccount.findFirst({ where: { id: p.accountId, householdId: ctx.householdId } }))) throw new NotFoundError("חשבון");
  const card = p.cardId ? await db.paymentCard.findFirst({ where: { id: p.cardId, householdId: ctx.householdId } }) : null;
  if (p.cardId && !card) throw new NotFoundError("כרטיס");

  const hash = fileHash(p.text);
  const parsed = parseTransactionsCsv(p.text, { positiveIsExpense: p.positiveIsExpense });
  // מילוי תאריך חיוב חסר בכרטיס לפי יום החיוב המוגדר
  if (card?.billingDay) {
    const { addMonths } = await import("@/lib/core/dates");
    for (const t of parsed.transactions) if (!t.billingDate) t.billingDate = addMonths(`${t.transactionDate.slice(0, 7)}-01`, 1, card.billingDay);
  }
  const batch = await db.importBatch.create({ data: { householdId: ctx.householdId, fileName: p.fileName, fileHash: hash, accountId: p.accountId, cardId: p.cardId, rowCount: parsed.rowCount, errorCount: parsed.errors.length, errors: parsed.errors as unknown as object, createdById: ctx.userId } });
  const cctx = await loadClassificationContext(db, ctx.householdId);
  const keywords = (await db.financialInstitution.findMany({ select: { settlementKeywords: true } })).flatMap((i) => i.settlementKeywords);
  const r = await db.$transaction((tx) => ingestTransactions(tx, { householdId: ctx.householdId, sourceType: "CSV", scope: p.accountId ?? p.cardId!, accountId: p.accountId, cardId: p.cardId, importBatchId: batch.id, memberId: card?.holderMemberId ?? null }, parsed.transactions, cctx, keywords), { timeout: 120_000 });
  const updated = await db.importBatch.update({ where: { id: batch.id }, data: { createdCount: r.created, duplicateCount: r.unchanged + r.updated } });
  await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "import.csv", entityType: "ImportBatch", entityId: batch.id, after: { fileName: p.fileName, created: r.created, duplicates: r.unchanged, errors: parsed.errors.length } });
  await runAnalysis(db, ctx.householdId);
  return { batch: updated, errors: parsed.errors, mapping: parsed.mapping };
}

export type { NecessityLevel };
