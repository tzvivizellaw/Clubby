"use server";
/**
 * Server Actions. כל פעולה: requireAuth (householdId מהסשן) → ולידציית Zod → שכבת נתונים עם בדיקת בעלות → revalidate.
 * Next.js מאמת Origin מול Host בכל Server Action (הגנת CSRF מובנית).
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { assertRole, requireAuth } from "@/lib/auth/session";
import { fromISODate, monthRange, addMonths, todayIL } from "@/lib/core/dates";
import { MAX_ABS_MINOR, parseMajorToMinor } from "@/lib/core/money";
import { encrypt, decrypt } from "@/lib/core/crypto";
import { mfaKeyUri, newMfaSecret, verifyTotp } from "@/lib/auth/mfa";
import { verifyPassword } from "@/lib/auth/password";
import * as tx from "@/lib/data/transactions";
import { audit } from "@/lib/data/household";
import { runSync } from "@/lib/sync/sync-service";
import { runAnalysis } from "@/lib/sync/analysis";
import { computeBudget, computeRollover } from "@/lib/engines/budget";
import { inPeriod } from "@/lib/engines/ledger";
import { loadLedger } from "@/lib/data/finance";

export type ActionResult<T = unknown> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

async function act<T>(fn: () => Promise<T | void>, paths: string[] = ["/"]): Promise<ActionResult<T>> {
  try {
    const data = (await fn()) ?? undefined;
    for (const p of paths) revalidatePath(p, "layout");
    return { ok: true, data: data as T };
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e; // redirect/notFound
    const msg = e instanceof z.ZodError ? e.issues[0]?.message ?? "קלט לא תקין" : e instanceof Error ? e.message : "שגיאה";
    return { ok: false, error: msg };
  }
}

const id = z.string().min(1).max(64);

// ---------- סנכרון ----------
export async function syncAllAction(): Promise<ActionResult<{ succeeded: number; failed: number }>> {
  const ctx = await requireAuth();
  assertRole(ctx, "MEMBER");
  return act(async () => {
    const conns = await db.financialConnection.findMany({ where: { householdId: ctx.householdId, providerType: { in: ["MOCK", "OPEN_BANKING"] }, status: { not: "DISCONNECTED" } } });
    let succeeded = 0, failed = 0;
    const minute = new Date().toISOString().slice(0, 16);
    for (const c of conns) {
      const job = await runSync(db, ctx.householdId, c.id, { idempotencyKey: `${c.id}:${minute}`, skipAnalysis: true });
      if (job.status === "SUCCEEDED") succeeded++; else failed++;
    }
    await runAnalysis(db, ctx.householdId);
    return { succeeded, failed };
  });
}

// ---------- עסקאות ----------
export async function classifyAction(input: { transactionId: string; categoryId: string | null; necessityLevel: string; learnMerchant: boolean }) {
  const ctx = await requireAuth();
  return act(() => tx.setClassification(db, ctx, input as never).then(() => undefined));
}

export async function splitAction(input: { transactionId: string; splits: { amount: string; categoryId: string | null; necessityLevel: string; memberId: string | null }[] }) {
  const ctx = await requireAuth();
  return act(async () => {
    const t = await db.transaction.findFirst({ where: { id: input.transactionId, householdId: ctx.householdId } });
    if (!t) throw new tx.NotFoundError("עסקה");
    const sign = t.amountMinor < 0 ? -1 : 1;
    await tx.setSplits(db, ctx, { transactionId: input.transactionId, splits: input.splits.map((s) => ({ amountMinor: sign * Math.abs(parseMajorToMinor(s.amount)), categoryId: s.categoryId || null, necessityLevel: s.necessityLevel as never, memberId: s.memberId || null })) });
  });
}

export async function memberAction(transactionId: string, memberId: string | null) {
  const ctx = await requireAuth();
  return act(() => tx.setMember(db, ctx, id.parse(transactionId), memberId ? id.parse(memberId) : null));
}

export async function notesAction(transactionId: string, notes: string) {
  const ctx = await requireAuth();
  return act(() => tx.setNotes(db, ctx, id.parse(transactionId), notes));
}

export async function refundAction(refundTxId: string, originalTxId: string | null) {
  const ctx = await requireAuth();
  return act(() => tx.markRefund(db, ctx, id.parse(refundTxId), originalTxId ? id.parse(originalTxId) : null));
}

export async function budgetRelevantAction(transactionId: string, relevant: boolean) {
  const ctx = await requireAuth();
  return act(() => tx.setBudgetRelevant(db, ctx, id.parse(transactionId), relevant));
}

export async function addTransactionAction(input: { date: string; amount: string; description: string; categoryId: string | null; necessityLevel: string; accountId: string | null; cardId: string | null; isIncome: boolean }) {
  const ctx = await requireAuth();
  return act(async () => {
    const amountMinor = Math.abs(parseMajorToMinor(input.amount));
    await tx.addManualTransaction(db, ctx, { ...input, amountMinor, necessityLevel: input.necessityLevel as never, categoryId: input.categoryId || null, accountId: input.accountId || null, cardId: input.cardId || null });
    await runAnalysis(db, ctx.householdId);
  });
}

export async function deleteManualTransactionAction(transactionId: string) {
  const ctx = await requireAuth();
  return act(() => tx.deleteManualTransaction(db, ctx, id.parse(transactionId)));
}

export async function createRuleAction(input: { name: string; pattern: string; matchField: string; matchType: string; setCategoryId: string | null; setNecessity: string | null; approveWaste: boolean }) {
  const ctx = await requireAuth();
  return act(() => tx.createRule(db, ctx, { ...input, setCategoryId: input.setCategoryId || null, setNecessity: (input.setNecessity || null) as never, matchField: input.matchField as never, matchType: input.matchType as never }).then(() => undefined));
}

export async function deleteRuleAction(ruleId: string) {
  const ctx = await requireAuth();
  return act(() => tx.deleteRule(db, ctx, id.parse(ruleId)));
}

export async function decideMatchAction(matchId: string, decision: "CONFIRM" | "REJECT") {
  const ctx = await requireAuth();
  return act(async () => { await tx.decideMatch(db, ctx, id.parse(matchId), z.enum(["CONFIRM", "REJECT"]).parse(decision)); await db.alert.updateMany({ where: { householdId: ctx.householdId, entityId: matchId }, data: { isRead: true } }); });
}

export async function importCsvAction(input: { fileName: string; text: string; target: string; positiveIsExpense: boolean }) {
  const ctx = await requireAuth();
  return act(async () => {
    const [kind, targetId] = input.target.split(":");
    const r = await tx.importCsv(db, ctx, { fileName: input.fileName, text: input.text, accountId: kind === "acc" ? targetId! : null, cardId: kind === "card" ? targetId! : null, positiveIsExpense: input.positiveIsExpense });
    return { created: r.batch.createdCount, duplicates: r.batch.duplicateCount, errors: r.errors.slice(0, 20) };
  });
}

// ---------- התראות ----------
export async function markAlertAction(alertId: string, isRead: boolean) {
  const ctx = await requireAuth();
  return act(() => db.alert.updateMany({ where: { id: id.parse(alertId), householdId: ctx.householdId }, data: { isRead } }).then(() => undefined));
}
export async function markAllAlertsReadAction() {
  const ctx = await requireAuth();
  return act(() => db.alert.updateMany({ where: { householdId: ctx.householdId, isRead: false }, data: { isRead: true } }).then(() => undefined));
}

// ---------- תקציבים ----------
export async function upsertAllocationAction(input: { budgetId: string; categoryId: string; planned: string; rollover: boolean }) {
  const ctx = await requireAuth();
  assertRole(ctx, "MEMBER");
  return act(async () => {
    const b = await db.monthlyBudget.findFirst({ where: { id: id.parse(input.budgetId), householdId: ctx.householdId } });
    const c = await db.category.findFirst({ where: { id: id.parse(input.categoryId), householdId: ctx.householdId } });
    if (!b || !c) throw new tx.NotFoundError("תקציב");
    const planned = parseMajorToMinor(input.planned || "0");
    if (planned < 0 || planned > MAX_ABS_MINOR) throw new Error("סכום לא תקין");
    const before = await db.budgetAllocation.findUnique({ where: { budgetId_categoryId: { budgetId: b.id, categoryId: c.id } } });
    if (planned === 0 && before) await db.budgetAllocation.delete({ where: { id: before.id } });
    else if (planned > 0) await db.budgetAllocation.upsert({ where: { budgetId_categoryId: { budgetId: b.id, categoryId: c.id } }, update: { plannedMinor: planned, rollover: input.rollover }, create: { budgetId: b.id, categoryId: c.id, plannedMinor: planned, rollover: input.rollover } });
    await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "budget.allocation", entityType: "MonthlyBudget", entityId: b.id, before, after: { categoryId: c.id, planned, rollover: input.rollover } });
  });
}

const budgetCreate = z.object({ periodType: z.enum(["MONTHLY", "YEARLY", "ONE_TIME"]), year: z.number().int().min(2000).max(2100), month: z.number().int().min(1).max(12).nullable(), name: z.string().trim().max(80).optional(),
  startDate: z.string().optional(), endDate: z.string().optional(), memberId: z.string().nullable().optional(), copyPrevious: z.boolean().default(true), minSavings: z.string().optional() });

/** יצירת תקציב. חודשי: אפשר להעתיק מהחודש הקודם, כולל העברת יתרה לקטגוריות עם rollover. */
export async function createBudgetAction(raw: z.input<typeof budgetCreate>) {
  const ctx = await requireAuth();
  assertRole(ctx, "MEMBER");
  return act(async () => {
    const p = budgetCreate.parse(raw);
    let start: string, end: string;
    if (p.periodType === "MONTHLY") ({ start, end } = monthRange(p.year, p.month!));
    else if (p.periodType === "YEARLY") { start = `${p.year}-01-01`; end = `${p.year}-12-31`; }
    else { if (!p.startDate || !p.endDate || p.endDate < p.startDate) throw new Error("יש להגדיר טווח תאריכים לאירוע"); start = p.startDate; end = p.endDate; }
    if (p.memberId && !(await db.householdMember.findFirst({ where: { id: p.memberId, householdId: ctx.householdId } }))) throw new tx.NotFoundError("בן משפחה");
    const exists = await db.monthlyBudget.findFirst({ where: { householdId: ctx.householdId, periodType: p.periodType, year: p.year, month: p.month, memberId: p.memberId ?? null, ...(p.periodType === "ONE_TIME" ? { name: p.name } : {}) } });
    if (exists && p.periodType !== "ONE_TIME") throw new Error("כבר קיים תקציב לתקופה זו");
    let allocations: { categoryId: string; plannedMinor: number; rollover: boolean; rolledInMinor: number }[] = [];
    if (p.periodType === "MONTHLY" && p.copyPrevious) {
      const prevStart = addMonths(start, -1);
      const [py, pm] = prevStart.split("-").map(Number) as [number, number];
      const prev = await db.monthlyBudget.findFirst({ where: { householdId: ctx.householdId, periodType: "MONTHLY", year: py, month: pm, memberId: p.memberId ?? null }, include: { allocations: true } });
      if (prev) {
        const ledger = await loadLedger(db, ctx.householdId);
        const pr = monthRange(py, pm);
        let entries = inPeriod(ledger.entries, pr.start, pr.end);
        if (p.memberId) entries = entries.filter((e) => e.memberId === p.memberId);
        const s = computeBudget({ allocations: prev.allocations, entries, periodStart: pr.start, periodEnd: pr.end, today: todayIL() });
        allocations = prev.allocations.map((a) => ({ categoryId: a.categoryId, plannedMinor: a.plannedMinor, rollover: a.rollover, rolledInMinor: computeRollover(s.categories.find((c) => c.categoryId === a.categoryId)!, a.rollover) }));
      }
    }
    const minSavings = p.minSavings ? parseMajorToMinor(p.minSavings) : null;
    const b = await db.monthlyBudget.create({ data: { householdId: ctx.householdId, name: p.name || (p.periodType === "MONTHLY" ? `תקציב ${p.month}/${p.year}` : p.periodType === "YEARLY" ? `תקציב שנתי ${p.year}` : "תקציב אירוע"),
      periodType: p.periodType, year: p.year, month: p.month, startDate: fromISODate(start), endDate: fromISODate(end), memberId: p.memberId ?? null, minSavingsMinor: minSavings, allocations: { create: allocations } } });
    await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "budget.create", entityType: "MonthlyBudget", entityId: b.id, after: { ...p, allocations: allocations.length } });
    return { id: b.id };
  });
}

export async function setMinSavingsAction(budgetId: string, amount: string) {
  const ctx = await requireAuth();
  assertRole(ctx, "MEMBER");
  return act(async () => {
    const b = await db.monthlyBudget.findFirst({ where: { id: id.parse(budgetId), householdId: ctx.householdId } });
    if (!b) throw new tx.NotFoundError("תקציב");
    await db.monthlyBudget.update({ where: { id: b.id }, data: { minSavingsMinor: amount ? parseMajorToMinor(amount) : null } });
  });
}

// ---------- מנויים, תחזית, הלוואות, חיסכון ----------
export async function recurringStatusAction(recurringId: string, status: "CONFIRMED" | "DISMISSED" | "DETECTED") {
  const ctx = await requireAuth();
  return act(async () => {
    const r = await db.recurringPayment.findFirst({ where: { id: id.parse(recurringId), householdId: ctx.householdId } });
    if (!r) throw new tx.NotFoundError("חיוב חוזר");
    await db.recurringPayment.update({ where: { id: r.id }, data: { status } });
    await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "recurring.status", entityType: "RecurringPayment", entityId: r.id, before: { status: r.status }, after: { status } });
  });
}

const forecastEntry = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), amount: z.string(), description: z.string().trim().min(1).max(120), isIncome: z.boolean(), frequency: z.enum(["WEEKLY", "MONTHLY", "BIMONTHLY", "QUARTERLY", "YEARLY"]).nullable(), accountId: z.string().nullable() });
export async function addForecastEntryAction(raw: z.input<typeof forecastEntry>) {
  const ctx = await requireAuth();
  assertRole(ctx, "MEMBER");
  return act(async () => {
    const p = forecastEntry.parse(raw);
    const amt = Math.abs(parseMajorToMinor(p.amount));
    if (p.accountId && !(await db.financialAccount.findFirst({ where: { id: p.accountId, householdId: ctx.householdId } }))) throw new tx.NotFoundError("חשבון");
    await db.forecastEntry.create({ data: { householdId: ctx.householdId, date: fromISODate(p.date), amountMinor: p.isIncome ? amt : -amt, description: p.description, frequency: p.frequency, accountId: p.accountId, kind: "KNOWN_COMMITMENT" } });
  });
}
export async function deleteForecastEntryAction(entryId: string) {
  const ctx = await requireAuth();
  return act(() => db.forecastEntry.deleteMany({ where: { id: id.parse(entryId), householdId: ctx.householdId } }).then(() => undefined));
}

const loanInput = z.object({ name: z.string().trim().min(1).max(80), lender: z.string().trim().min(1).max(80), loanType: z.enum(["MORTGAGE", "LOAN"]), principal: z.string(), outstanding: z.string(), monthlyPayment: z.string(), annualRate: z.string().regex(/^\d{1,2}(\.\d{1,3})?$/).or(z.literal("")), paymentDay: z.number().int().min(1).max(28), startDate: z.string(), endDate: z.string().optional() });
export async function addLoanAction(raw: z.input<typeof loanInput>) {
  const ctx = await requireAuth();
  assertRole(ctx, "MEMBER");
  return act(async () => {
    const p = loanInput.parse(raw);
    await db.loan.create({ data: { householdId: ctx.householdId, name: p.name, lender: p.lender, loanType: p.loanType, principalMinor: parseMajorToMinor(p.principal), outstandingMinor: parseMajorToMinor(p.outstanding), monthlyPaymentMinor: parseMajorToMinor(p.monthlyPayment), annualRate: p.annualRate || null, paymentDay: p.paymentDay, startDate: fromISODate(p.startDate), endDate: p.endDate ? fromISODate(p.endDate) : null } });
  });
}

const goalInput = z.object({ name: z.string().trim().min(1).max(80), target: z.string(), current: z.string(), targetDate: z.string().optional() });
export async function addSavingsGoalAction(raw: z.input<typeof goalInput>) {
  const ctx = await requireAuth();
  assertRole(ctx, "MEMBER");
  return act(async () => {
    const p = goalInput.parse(raw);
    await db.savingsGoal.create({ data: { householdId: ctx.householdId, name: p.name, targetMinor: parseMajorToMinor(p.target), currentMinor: parseMajorToMinor(p.current || "0"), targetDate: p.targetDate ? fromISODate(p.targetDate) : null } });
  });
}
export async function updateSavingsGoalAction(goalId: string, current: string) {
  const ctx = await requireAuth();
  return act(() => db.savingsGoal.updateMany({ where: { id: id.parse(goalId), householdId: ctx.householdId }, data: { currentMinor: parseMajorToMinor(current) } }).then(() => undefined));
}

// ---------- חשבונות וכרטיסים ידניים (ליבוא CSV) ----------
const accountInput = z.object({ kind: z.enum(["account", "card"]), name: z.string().trim().min(1).max(80), institutionId: z.string(), last4: z.string().regex(/^\d{4}$/).or(z.literal("")), ownership: z.enum(["PERSONAL", "JOINT", "BUSINESS"]),
  billingDay: z.number().int().min(1).max(28).nullable(), settlementAccountId: z.string().nullable(), balance: z.string().optional(), ownerMemberId: z.string().nullable() });
export async function addManualAccountAction(raw: z.input<typeof accountInput>) {
  const ctx = await requireAuth();
  assertRole(ctx, "ADMIN");
  return act(async () => {
    const p = accountInput.parse(raw);
    if (!(await db.financialInstitution.findUnique({ where: { id: p.institutionId } }))) throw new tx.NotFoundError("מוסד");
    if (p.ownerMemberId && !(await db.householdMember.findFirst({ where: { id: p.ownerMemberId, householdId: ctx.householdId } }))) throw new tx.NotFoundError("בן משפחה");
    if (p.kind === "account") {
      const bal = p.balance ? parseMajorToMinor(p.balance) : null;
      await db.financialAccount.create({ data: { householdId: ctx.householdId, institutionId: p.institutionId, name: p.name, last4: p.last4 || null, ownership: p.ownership, ownerMemberId: p.ownerMemberId, balanceMinor: bal, balanceAsOf: bal !== null ? new Date() : null, balanceSource: bal !== null ? "MANUAL" : null } });
    } else {
      if (p.settlementAccountId && !(await db.financialAccount.findFirst({ where: { id: p.settlementAccountId, householdId: ctx.householdId } }))) throw new tx.NotFoundError("חשבון");
      await db.paymentCard.create({ data: { householdId: ctx.householdId, institutionId: p.institutionId, name: p.name, last4: p.last4 || null, billingDay: p.billingDay, settlementAccountId: p.settlementAccountId, holderMemberId: p.ownerMemberId } });
    }
  });
}

export async function updateBalanceAction(accountId: string, balance: string) {
  const ctx = await requireAuth();
  assertRole(ctx, "MEMBER");
  return act(async () => {
    const a = await db.financialAccount.findFirst({ where: { id: id.parse(accountId), householdId: ctx.householdId } });
    if (!a) throw new tx.NotFoundError("חשבון");
    if (a.connectionId) throw new Error("יתרת חשבון מסונכרן מתעדכנת מהספק בלבד");
    const v = parseMajorToMinor(balance);
    await db.financialAccount.update({ where: { id: a.id }, data: { balanceMinor: v, balanceAsOf: new Date(), balanceSource: "MANUAL" } });
    await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "account.balance", entityType: "FinancialAccount", entityId: a.id, before: { balanceMinor: a.balanceMinor }, after: { balanceMinor: v } });
  });
}

export async function updateAccountMetaAction(input: { kind: "account" | "card"; id: string; ownership?: string; ownerMemberId: string | null }) {
  const ctx = await requireAuth();
  assertRole(ctx, "ADMIN");
  return act(async () => {
    if (input.ownerMemberId && !(await db.householdMember.findFirst({ where: { id: input.ownerMemberId, householdId: ctx.householdId } }))) throw new tx.NotFoundError("בן משפחה");
    if (input.kind === "account") await db.financialAccount.updateMany({ where: { id: id.parse(input.id), householdId: ctx.householdId }, data: { ownership: z.enum(["PERSONAL", "JOINT", "BUSINESS"]).parse(input.ownership), ownerMemberId: input.ownerMemberId } });
    else await db.paymentCard.updateMany({ where: { id: id.parse(input.id), householdId: ctx.householdId }, data: { holderMemberId: input.ownerMemberId } });
  });
}

export async function disconnectAction(connectionId: string) {
  const ctx = await requireAuth();
  assertRole(ctx, "ADMIN");
  return act(async () => {
    const c = await db.financialConnection.findFirst({ where: { id: id.parse(connectionId), householdId: ctx.householdId } });
    if (!c) throw new tx.NotFoundError("חיבור");
    await db.financialConnection.update({ where: { id: c.id }, data: { status: "DISCONNECTED", consentRefEnc: null } });
    await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "connection.disconnect", entityType: "FinancialConnection", entityId: c.id });
  });
}

// ---------- הגדרות ----------
export async function addCategoryAction(input: { name: string; kind: string; defaultNecessity: string; color: string }) {
  const ctx = await requireAuth();
  assertRole(ctx, "ADMIN");
  return act(async () => {
    const p = z.object({ name: z.string().trim().min(1).max(40), kind: z.enum(["EXPENSE", "INCOME", "SAVINGS"]), defaultNecessity: z.enum(["essential", "discretionary", "unreviewed"]), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) }).parse(input);
    await db.category.create({ data: { householdId: ctx.householdId, ...p, sortOrder: 500 } });
  });
}
export async function updateCategoryAction(input: { id: string; name: string; defaultNecessity: string; isArchived: boolean }) {
  const ctx = await requireAuth();
  assertRole(ctx, "ADMIN");
  return act(async () => {
    const p = z.object({ id, name: z.string().trim().min(1).max(40), defaultNecessity: z.enum(["essential", "discretionary", "unreviewed"]), isArchived: z.boolean() }).parse(input);
    const c = await db.category.findFirst({ where: { id: p.id, householdId: ctx.householdId } });
    if (!c) throw new tx.NotFoundError("קטגוריה");
    if (c.systemKey === "uncategorized" && p.isArchived) throw new Error("לא ניתן להעביר לארכיון את 'דורש סיווג'");
    await db.category.update({ where: { id: c.id }, data: { name: p.name, defaultNecessity: p.defaultNecessity, isArchived: p.isArchived } });
  });
}

export async function addMemberAction(input: { displayName: string; role: string }) {
  const ctx = await requireAuth();
  assertRole(ctx, "ADMIN");
  return act(async () => {
    const p = z.object({ displayName: z.string().trim().min(1).max(60), role: z.enum(["ADMIN", "MEMBER", "VIEWER"]) }).parse(input);
    await db.householdMember.create({ data: { householdId: ctx.householdId, ...p } });
  });
}
export async function setMemberRoleAction(memberId: string, role: string) {
  const ctx = await requireAuth();
  assertRole(ctx, "OWNER");
  return act(async () => {
    const r = z.enum(["ADMIN", "MEMBER", "VIEWER"]).parse(role);
    const m = await db.householdMember.findFirst({ where: { id: id.parse(memberId), householdId: ctx.householdId } });
    if (!m) throw new tx.NotFoundError("בן משפחה");
    if (m.role === "OWNER") throw new Error("לא ניתן לשנות את תפקיד הבעלים");
    await db.householdMember.update({ where: { id: m.id }, data: { role: r } });
    await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "member.role", entityType: "HouseholdMember", entityId: m.id, before: { role: m.role }, after: { role: r } });
  });
}

export async function updatePoliciesAction(input: { installmentPolicy: string; refundPolicy: string; lowBalance: string; aiConsent: boolean }) {
  const ctx = await requireAuth();
  assertRole(ctx, "ADMIN");
  return act(async () => {
    const p = z.object({ installmentPolicy: z.enum(["FULL_AT_PURCHASE", "PER_INSTALLMENT"]), refundPolicy: z.enum(["OFFSET_ORIGINAL_PERIOD", "OFFSET_REFUND_PERIOD"]), lowBalance: z.string(), aiConsent: z.boolean() }).parse(input);
    const before = await db.household.findUniqueOrThrow({ where: { id: ctx.householdId } });
    await db.household.update({ where: { id: ctx.householdId }, data: { installmentPolicy: p.installmentPolicy, refundPolicy: p.refundPolicy, lowBalanceThresholdMinor: parseMajorToMinor(p.lowBalance || "0"), aiConsent: p.aiConsent, aiConsentAt: p.aiConsent && !before.aiConsent ? new Date() : before.aiConsentAt } });
    await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "household.policies", entityType: "Household", entityId: ctx.householdId, before: { installmentPolicy: before.installmentPolicy, refundPolicy: before.refundPolicy, aiConsent: before.aiConsent }, after: p });
  });
}

export async function startMfaAction(): Promise<ActionResult<{ secret: string; uri: string }>> {
  const ctx = await requireAuth();
  return act(async () => {
    const secret = newMfaSecret();
    await db.user.update({ where: { id: ctx.userId }, data: { mfaSecretEnc: encrypt(secret), mfaEnabled: false } });
    return { secret, uri: mfaKeyUri(ctx.email, secret) };
  });
}
export async function confirmMfaAction(code: string) {
  const ctx = await requireAuth();
  return act(async () => {
    const u = await db.user.findUniqueOrThrow({ where: { id: ctx.userId } });
    if (!u.mfaSecretEnc || !verifyTotp(code.trim(), decrypt(u.mfaSecretEnc))) throw new Error("קוד שגוי");
    await db.user.update({ where: { id: u.id }, data: { mfaEnabled: true } });
    await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "user.mfa_enabled", entityType: "User", entityId: u.id });
  });
}
export async function disableMfaAction(password: string) {
  const ctx = await requireAuth();
  return act(async () => {
    const u = await db.user.findUniqueOrThrow({ where: { id: ctx.userId } });
    if (!(await verifyPassword(password, u.passwordHash))) throw new Error("סיסמה שגויה");
    await db.user.update({ where: { id: u.id }, data: { mfaEnabled: false, mfaSecretEnc: null } });
    await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "user.mfa_disabled", entityType: "User", entityId: u.id });
  });
}

/** מחיקת כל נתוני משק הבית (בלתי הפיך). דורש תפקיד בעלים, סיסמה והקלדת שם משק הבית. */
export async function deleteHouseholdAction(input: { password: string; confirmName: string }) {
  const ctx = await requireAuth();
  assertRole(ctx, "OWNER");
  const res = await act(async () => {
    const u = await db.user.findUniqueOrThrow({ where: { id: ctx.userId } });
    const h = await db.household.findUniqueOrThrow({ where: { id: ctx.householdId } });
    if (!(await verifyPassword(input.password, u.passwordHash))) throw new Error("סיסמה שגויה");
    if (input.confirmName.trim() !== h.name) throw new Error("שם משק הבית אינו תואם");
    await db.household.delete({ where: { id: h.id } });
    await db.session.deleteMany({ where: { userId: u.id } });
  });
  return res;
}
