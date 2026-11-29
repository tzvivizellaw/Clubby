import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, resetDb, newHousehold, connect, fastRetry, noSleep } from "./helpers";
import { MockProvider } from "@/lib/providers/mock-provider";
import { buildMockUniverse, type MockUniverse } from "@/lib/providers/mock-data";
import { runSync } from "@/lib/sync/sync-service";
import { runAnalysis } from "@/lib/sync/analysis";
import { loadLedger } from "@/lib/data/finance";
import { totalSpend } from "@/lib/engines/ledger";
import { createRule, importCsv, setClassification, decideMatch, NotFoundError } from "@/lib/data/transactions";

const TODAY = "2026-11-29";

async function syncAll(ctx: Awaited<ReturnType<typeof newHousehold>>, provider: MockProvider, keyPrefix = "k") {
  const conns = [];
  for (const code of ["mock-bank-a", "mock-bank-b", "mock-card-x", "mock-card-y"]) {
    const c = await connect(ctx, code);
    conns.push(c);
    await runSync(db, ctx.householdId, c.id, { provider, idempotencyKey: `${keyPrefix}:${c.id}`, retry: fastRetry, sleep: noSleep, skipAnalysis: true });
  }
  await runAnalysis(db, ctx.householdId);
  return conns;
}

beforeEach(resetDb);
afterAll(() => db.$disconnect());

describe("integration: full mock sync", () => {
  it("1. card purchases counted once; bank card-settlement debits are never consumer expenses", async () => {
    const ctx = await newHousehold();
    const u = buildMockUniverse(TODAY);
    await syncAll(ctx, new MockProvider({ universe: u }));
    const ledger = await loadLedger(db, ctx.householdId);

    const settlements = ledger.rows.filter((r) => r.transactionType === "CARD_SETTLEMENT");
    expect(settlements.length).toBeGreaterThan(0);
    expect(settlements.every((s) => !s.isBudgetRelevant)).toBe(true);
    expect(ledger.entries.some((e) => settlements.some((s) => s.id === e.txId))).toBe(false);

    const matches = await db.transactionMatch.findMany({ where: { householdId: ctx.householdId, type: "CARD_SETTLEMENT" } });
    expect(matches.filter((m) => m.status === "AUTO_CONFIRMED").length).toBeGreaterThanOrEqual(6);
    // המחזור עם עמלה שלא מופיעה בפירוט → ממתין לאישור משתמש
    const pending = matches.filter((m) => m.status === "SUGGESTED");
    expect(pending).toHaveLength(1);
    expect(pending[0]!.differenceMinor).toBe(350);

    // total consumer spend from cards == card purchases (excluding cancelled), no matter how many bank debits
    const cardTxs = Object.values(u.cards).flatMap((c) => Object.values(c.txs).flat());
    const cardConsumer = ledger.entries.filter((e) => e.cardId).reduce((s, e) => s + e.spendMinor, 0);
    const fullInstallmentAdjust = 480000 - 3 * 80000; // FULL_AT_PURCHASE: full 4,800 once instead of 3 reported installments
    const expected = -cardTxs.filter((t) => t.status !== "CANCELLED").reduce((s, t) => s + t.amountMinor, 0) + fullInstallmentAdjust;
    expect(cardConsumer).toBe(expected);
  });

  it("2. transfers between the two family accounts: no income or expense", async () => {
    const ctx = await newHousehold();
    await syncAll(ctx, new MockProvider({ today: TODAY }));
    const ledger = await loadLedger(db, ctx.householdId);
    const transfers = ledger.rows.filter((r) => r.originalDescription.startsWith("העברה"));
    expect(transfers.length).toBe(10);
    expect(transfers.every((t) => t.isInternalTransfer && !t.isBudgetRelevant)).toBe(true);
    expect(ledger.income.some((i) => transfers.some((t) => t.id === i.txId))).toBe(false);
  });

  it("9. re-syncing the same data creates no duplicates; same idempotency key is a no-op", async () => {
    const ctx = await newHousehold();
    const provider = new MockProvider({ today: TODAY });
    const conns = await syncAll(ctx, provider, "first");
    const before = await db.transaction.count({ where: { householdId: ctx.householdId } });
    for (const c of conns) await runSync(db, ctx.householdId, c.id, { provider, idempotencyKey: `second:${c.id}`, retry: fastRetry, sleep: noSleep });
    expect(await db.transaction.count({ where: { householdId: ctx.householdId } })).toBe(before);
    const matchCount = await db.transactionMatch.count({ where: { householdId: ctx.householdId } });
    await runAnalysis(db, ctx.householdId);
    expect(await db.transactionMatch.count({ where: { householdId: ctx.householdId } })).toBe(matchCount);
    const again = await runSync(db, ctx.householdId, conns[0]!.id, { provider, idempotencyKey: `second:${conns[0]!.id}` });
    expect(again.status).toBe("SUCCEEDED");
    expect(await db.syncJob.count({ where: { idempotencyKey: `second:${conns[0]!.id}` } })).toBe(1);
  });

  it("8. a pending transaction that becomes final is updated in place (with or without a pending link)", async () => {
    const ctx = await newHousehold();
    const base = (status: "PENDING" | "POSTED", id: string, pendingExternalId?: string): MockUniverse => ({ today: TODAY, banks: {}, cards: { "mock-card-x": {
      cards: [{ externalId: "c1", name: "כרטיס", last4: "1111", cardType: "CREDIT", network: null, billingDay: 10, settlementAccountLast4: null }],
      txs: { c1: [
        { externalId: id, pendingExternalId, transactionDate: "2026-11-27", billingDate: "2026-12-10", amountMinor: -12345, currency: "ILS", description: "קפה ארומה", status },
        { externalId: status === "PENDING" ? "p-soft" : "f-soft", transactionDate: "2026-11-28", billingDate: "2026-12-10", amountMinor: -5000, currency: "ILS", description: "וולט WOLT", status },
      ] } } } });
    const conn = await connect(ctx, "mock-card-x");
    await runSync(db, ctx.householdId, conn.id, { provider: new MockProvider({ universe: base("PENDING", "pend-1") }), idempotencyKey: "a" });
    expect(await db.transaction.count({ where: { householdId: ctx.householdId, transactionStatus: "PENDING" } })).toBe(2);
    const pendingRow = await db.transaction.findFirstOrThrow({ where: { householdId: ctx.householdId, externalId: "pend-1" } });
    await setClassification(db, ctx, { transactionId: pendingRow.id, categoryId: null, necessityLevel: "discretionary" });

    await runSync(db, ctx.householdId, conn.id, { provider: new MockProvider({ universe: base("POSTED", "final-1", "pend-1") }), idempotencyKey: "b" });
    const rows = await db.transaction.findMany({ where: { householdId: ctx.householdId } });
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.transactionStatus === "POSTED")).toBe(true);
    const updated = rows.find((r) => r.id === pendingRow.id)!;
    expect(updated.externalId).toBe("final-1");
    expect(updated.categoryLocked).toBe(true); // manual classification preserved
    // resending the old pending id does not resurrect a duplicate
    await runSync(db, ctx.householdId, conn.id, { provider: new MockProvider({ universe: base("POSTED", "pend-1") }), idempotencyKey: "c" });
    expect(await db.transaction.count({ where: { householdId: ctx.householdId } })).toBe(2);
  });

  it("15. sync failing mid-way: partial status, alert, consistent data; retry completes without duplicates", async () => {
    const ctx = await newHousehold();
    const conn = await connect(ctx, "mock-card-x");
    // calls: fetchCards(1) → fetchCardTransactions(2): fail on the 2nd provider call
    const failing = await runSync(db, ctx.householdId, conn.id, { provider: new MockProvider({ today: TODAY, failAfterCalls: 2 }), idempotencyKey: "f1", retry: fastRetry, sleep: noSleep });
    expect(["FAILED", "PARTIAL"]).toContain(failing.status);
    expect(failing.error).toContain("Simulated");
    expect(await db.transaction.count({ where: { householdId: ctx.householdId } })).toBe(0); // the failing unit was rolled back
    const c = await db.financialConnection.findUniqueOrThrow({ where: { id: conn.id } });
    expect(c.status).toBe("ERROR");
    expect(c.lastSuccessAt).toBeNull();
    expect(await db.alert.count({ where: { householdId: ctx.householdId, type: "SYNC_FAILED" } })).toBe(1);

    // transient errors + rate limit are retried with backoff and succeed
    const ok = await runSync(db, ctx.householdId, conn.id, { provider: new MockProvider({ today: TODAY, transientFailures: 2, rateLimitFirstCall: true }), idempotencyKey: "f2", retry: fastRetry, sleep: noSleep });
    expect(ok.status).toBe("SUCCEEDED");
    const n = await db.transaction.count({ where: { householdId: ctx.householdId } });
    await runSync(db, ctx.householdId, conn.id, { provider: new MockProvider({ today: TODAY }), idempotencyKey: "f3", retry: fastRetry, sleep: noSleep });
    expect(await db.transaction.count({ where: { householdId: ctx.householdId } })).toBe(n);
  });

  it("15b. consent expiry is reported and not retried", async () => {
    const ctx = await newHousehold();
    const conn = await connect(ctx, "mock-bank-a");
    await db.financialConnection.update({ where: { id: conn.id }, data: { consentExpiresAt: new Date(Date.now() - 1000) } });
    const r = await runSync(db, ctx.householdId, conn.id, { provider: new MockProvider({ today: TODAY }), idempotencyKey: "e1" });
    expect(r.status).toBe("FAILED");
    expect((await db.financialConnection.findUniqueOrThrow({ where: { id: conn.id } })).status).toBe("CONSENT_EXPIRED");
  });
});

describe("integration: classification & permissions", () => {
  it("12. manual classification beats later rules, re-syncs and re-classification; every change is audited", async () => {
    const ctx = await newHousehold();
    const provider = new MockProvider({ today: TODAY });
    const conn = await connect(ctx, "mock-card-x");
    await runSync(db, ctx.householdId, conn.id, { provider, idempotencyKey: "1" });
    const tx = await db.transaction.findFirstOrThrow({ where: { householdId: ctx.householdId, originalDescription: { contains: "שופרסל" } } });
    const clothing = await db.category.findFirstOrThrow({ where: { householdId: ctx.householdId, systemKey: "clothing" } });
    const home = await db.category.findFirstOrThrow({ where: { householdId: ctx.householdId, systemKey: "home_goods" } });
    await setClassification(db, ctx, { transactionId: tx.id, categoryId: clothing.id, necessityLevel: "discretionary", learnMerchant: false });
    await createRule(db, ctx, { name: "שופרסל לבית", pattern: "שופרסל", setCategoryId: home.id, setNecessity: null, applyToExisting: true });
    await runSync(db, ctx.householdId, conn.id, { provider, idempotencyKey: "2" });
    const after = await db.transaction.findUniqueOrThrow({ where: { id: tx.id } });
    expect(after.categoryId).toBe(clothing.id);
    expect(after.classificationSource).toBe("MANUAL");
    // other Shufersal txs followed the user rule
    const others = await db.transaction.findMany({ where: { householdId: ctx.householdId, originalDescription: { contains: "שופרסל" }, id: { not: tx.id } } });
    expect(others.length).toBeGreaterThan(0);
    expect(others.every((o) => o.categoryId === home.id && o.classificationSource === "USER_RULE")).toBe(true);
    const logs = await db.auditLog.findMany({ where: { householdId: ctx.householdId, entityId: tx.id } });
    expect(logs.map((l) => l.action)).toContain("transaction.classify");
  });

  it("waste rule requires explicit approval", async () => {
    const ctx = await newHousehold();
    await expect(createRule(db, ctx, { name: "x", pattern: "wolt", setCategoryId: null, setNecessity: "waste" })).rejects.toThrow("אישור");
    const r = await createRule(db, ctx, { name: "x", pattern: "wolt", setCategoryId: null, setNecessity: "waste", approveWaste: true });
    expect(r.approvedAt).not.toBeNull();
  });

  it("13. a user cannot read or modify another household's data", async () => {
    const a = await newHousehold("A");
    const b = await newHousehold("B");
    const conn = await connect(a, "mock-card-x");
    await runSync(db, a.householdId, conn.id, { provider: new MockProvider({ today: TODAY }), idempotencyKey: "iso" });
    const txA = await db.transaction.findFirstOrThrow({ where: { householdId: a.householdId } });
    const catB = await db.category.findFirstOrThrow({ where: { householdId: b.householdId } });
    const catA = await db.category.findFirstOrThrow({ where: { householdId: a.householdId } });
    await expect(setClassification(db, b, { transactionId: txA.id, categoryId: catB.id, necessityLevel: "essential" })).rejects.toBeInstanceOf(NotFoundError);
    // using a category from another household is also refused
    const txAOwn = txA;
    await expect(setClassification(db, a, { transactionId: txAOwn.id, categoryId: catB.id, necessityLevel: "essential" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(runSync(db, b.householdId, conn.id, { provider: new MockProvider({ today: TODAY }) })).rejects.toThrow("not found");
    const match = await db.transactionMatch.findFirst({ where: { householdId: a.householdId } });
    if (match) await expect(decideMatch(db, b, match.id, "CONFIRM")).rejects.toBeInstanceOf(NotFoundError);
    const ledgerB = await loadLedger(db, b.householdId);
    expect(ledgerB.rows).toHaveLength(0);
    expect((await db.transaction.findUniqueOrThrow({ where: { id: txA.id } })).categoryId).not.toBe(catB.id);
    expect(catA.householdId).toBe(a.householdId);
    // viewer role cannot modify
    await expect(setClassification(db, { ...a, role: "VIEWER" }, { transactionId: txA.id, categoryId: catA.id, necessityLevel: "essential" })).rejects.toThrow("הרשאה");
  });

  it("CSV import is idempotent: importing the same file twice adds nothing", async () => {
    const ctx = await newHousehold();
    const inst = await db.financialInstitution.findUniqueOrThrow({ where: { code: "il-isracard" } });
    const card = await db.paymentCard.create({ data: { householdId: ctx.householdId, institutionId: inst.id, name: "ישראכרט", last4: "7777", billingDay: 10 } });
    const csv = "תאריך עסקה,שם בית העסק,סכום חיוב\n03/11/2026,שופרסל דיל,250.40\n03/11/2026,שופרסל דיל,250.40\n05/11/2026,פז ילו,300\n07/11/2026,זארה,-120\n";
    const r1 = await importCsv(db, ctx, { fileName: "a.csv", text: csv, accountId: null, cardId: card.id, positiveIsExpense: true });
    expect(r1.batch.createdCount).toBe(4);
    const r2 = await importCsv(db, ctx, { fileName: "a.csv", text: csv, accountId: null, cardId: card.id, positiveIsExpense: true });
    expect(r2.batch.createdCount).toBe(0);
    expect(r2.batch.duplicateCount).toBe(4);
    const ledger = await loadLedger(db, ctx.householdId);
    expect(totalSpend(ledger.entries)).toBe(25040 * 2 + 30000 - 12000);
    expect(ledger.rows.find((r) => r.amountMinor === 12000)?.transactionType).toBe("REFUND");
    expect(ledger.rows.every((r) => r.billingDate?.toISOString().slice(0, 10) === "2026-12-10")).toBe(true);
  });
});
