import { describe, expect, it } from "vitest";
import { ledgerTx } from "@/lib/engines/types";
import { inPeriod, toBudgetEntries, toIncomeEntries, totalSpend } from "@/lib/engines/ledger";
import { buildCardCycles, matchCardSettlements, matchInternalTransfers, findRefundOriginal } from "@/lib/engines/matching";
import { computeBudget } from "@/lib/engines/budget";
import { budgetAlerts } from "@/lib/engines/alerts";

const card = { id: "card1", last4: "4580", settlementAccountId: "bank1", keywords: ["קארדיט"] };

describe("1. card purchase + matching bank debit = one expense only", () => {
  const purchase1 = ledgerTx({ id: "p1", cardId: "card1", transactionDate: "2026-10-05", billingDate: "2026-11-10", amountMinor: -30000, normalizedMerchant: "שופרסל", categoryId: "food" });
  const purchase2 = ledgerTx({ id: "p2", cardId: "card1", transactionDate: "2026-10-20", billingDate: "2026-11-10", amountMinor: -12000, categoryId: "fuel" });
  const bankDebit = ledgerTx({ id: "b1", accountId: "bank1", transactionDate: "2026-11-10", amountMinor: -42000, originalDescription: "קארדיט חיוב כרטיס 4580", transactionType: "CARD_SETTLEMENT", isBudgetRelevant: false });

  it("matches the bank debit to the card cycle with high confidence", () => {
    const cycles = buildCardCycles([purchase1, purchase2]);
    expect(cycles).toEqual([{ cardId: "card1", billingDate: "2026-11-10", totalMinor: 42000, txIds: ["p1", "p2"] }]);
    const [m] = matchCardSettlements([bankDebit], [card], cycles);
    expect(m?.status).toBe("AUTO_CONFIRMED");
    expect(m?.differenceMinor).toBe(0);
  });
  it("counts the expense once, at purchase date", () => {
    const entries = toBudgetEntries([purchase1, purchase2, bankDebit]);
    expect(totalSpend(entries)).toBe(42000);
    expect(entries.map((e) => e.date)).toEqual(["2026-10-05", "2026-10-20"]);
    expect(totalSpend(inPeriod(entries, "2026-11-01", "2026-11-30"))).toBe(0);
  });
  it("uncertain match (amount differs) is sent for user approval, not auto-confirmed", () => {
    const off = { ...bankDebit, id: "b2", amountMinor: -42350 };
    const [m] = matchCardSettlements([off], [card], buildCardCycles([purchase1, purchase2]));
    expect(m?.status).toBe("SUGGESTED");
    expect(m?.differenceMinor).toBe(350);
  });
});

describe("14. billing date differs from purchase date", () => {
  it("budget uses purchase date; card bill uses billing date", () => {
    const t = ledgerTx({ id: "x", cardId: "card1", transactionDate: "2026-10-31", billingDate: "2026-11-10", amountMinor: -5000 });
    const [e] = toBudgetEntries([t]);
    expect(e?.date).toBe("2026-10-31");
    expect(buildCardCycles([t])[0]?.billingDate).toBe("2026-11-10");
  });
});

describe("2. transfer between own accounts has no effect on income/expense", () => {
  const out = ledgerTx({ id: "o", accountId: "A", transactionDate: "2026-11-12", amountMinor: -200000, originalDescription: "העברה לחשבון 5678" });
  const inn = ledgerTx({ id: "i", accountId: "B", transactionDate: "2026-11-12", amountMinor: 200000, originalDescription: "העברה מחשבון 1234", transactionType: "INCOME" });
  it("is detected and auto-confirmed", () => {
    const [m] = matchInternalTransfers([out, inn]);
    expect(m).toMatchObject({ outTxId: "o", inTxId: "i", status: "AUTO_CONFIRMED" });
  });
  it("once marked internal, contributes zero income and zero expense", () => {
    const marked = [out, inn].map((t) => ({ ...t, isInternalTransfer: true, isBudgetRelevant: false, transactionType: "INTERNAL_TRANSFER" as const }));
    expect(totalSpend(toBudgetEntries(marked))).toBe(0);
    expect(toIncomeEntries(marked)).toHaveLength(0);
  });
  it("same-account or different amount is not a transfer", () => {
    expect(matchInternalTransfers([out, { ...inn, accountId: "A" }])).toHaveLength(0);
    expect(matchInternalTransfers([out, { ...inn, amountMinor: 199999 }])).toHaveLength(0);
  });
});

describe("3. partial refund", () => {
  const orig = ledgerTx({ id: "o", cardId: "c", transactionDate: "2026-09-11", amountMinor: -42000, normalizedMerchant: "זארה", categoryId: "clothing", necessityLevel: "discretionary" });
  const refund = ledgerTx({ id: "r", cardId: "c", transactionDate: "2026-10-03", amountMinor: 14000, normalizedMerchant: "זארה", transactionType: "REFUND" });
  it("finds the original purchase", () => {
    expect(findRefundOriginal(refund, [orig])?.id).toBe("o");
    expect(findRefundOriginal({ ...refund, amountMinor: 50000 }, [orig])).toBeNull();
  });
  it("offsets the original period by default", () => {
    const entries = toBudgetEntries([orig, { ...refund, refundOfId: "o" }]);
    expect(totalSpend(inPeriod(entries, "2026-09-01", "2026-09-30"))).toBe(28000);
    expect(entries.find((e) => e.txId === "r")?.categoryId).toBe("clothing");
  });
  it("offsets the refund period under OFFSET_REFUND_PERIOD", () => {
    const entries = toBudgetEntries([orig, { ...refund, refundOfId: "o" }], { installmentPolicy: "FULL_AT_PURCHASE", refundPolicy: "OFFSET_REFUND_PERIOD" });
    expect(totalSpend(inPeriod(entries, "2026-09-01", "2026-09-30"))).toBe(42000);
    expect(totalSpend(inPeriod(entries, "2026-10-01", "2026-10-31"))).toBe(-14000);
  });
});

describe("4. cancelled transaction", () => {
  it("is excluded from budget and card cycle", () => {
    const t = ledgerTx({ id: "c", cardId: "card1", transactionDate: "2026-10-15", billingDate: "2026-11-10", amountMinor: -31000, transactionStatus: "CANCELLED" });
    expect(toBudgetEntries([t])).toHaveLength(0);
    expect(buildCardCycles([t])).toHaveLength(0);
  });
});

describe("5. installments", () => {
  const plan = [1, 2, 3].map((k) => ledgerTx({ id: `i${k}`, cardId: "card1", transactionDate: "2026-09-09", billingDate: `2026-${String(9 + k).padStart(2, "0")}-10`, amountMinor: -80000,
    installmentPlanId: "plan", installmentNumber: k, installmentCount: 6, installmentTotalMinor: 480000, categoryId: "home" }));
  it("FULL_AT_PURCHASE: full commitment once, at purchase date", () => {
    const e = toBudgetEntries(plan);
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ date: "2026-09-09", spendMinor: 480000 });
  });
  it("PER_INSTALLMENT: each installment at its billing date", () => {
    const e = toBudgetEntries(plan, { installmentPolicy: "PER_INSTALLMENT", refundPolicy: "OFFSET_ORIGINAL_PERIOD" });
    expect(e.map((x) => [x.date, x.spendMinor])).toEqual([["2026-10-10", 80000], ["2026-11-10", 80000], ["2026-12-10", 80000]]);
  });
  it("card cycles still reflect only the monthly installment", () => {
    expect(buildCardCycles(plan).map((c) => c.totalMinor)).toEqual([80000, 80000, 80000]);
  });
});

describe("7. foreign currency", () => {
  it("budget uses the ILS charged amount, never the original currency amount", () => {
    const t = ledgerTx({ id: "fx", cardId: "card1", transactionDate: "2026-10-13", billingDate: "2026-11-10", amountMinor: -17062 });
    expect(totalSpend(toBudgetEntries([t]))).toBe(17062);
  });
});

describe("splits", () => {
  it("split entries replace the parent per category", () => {
    const t = ledgerTx({ id: "s", transactionDate: "2026-11-01", amountMinor: -10000, categoryId: "food", splits: [
      { amountMinor: -7000, categoryId: "food", necessityLevel: "essential", memberId: null },
      { amountMinor: -3000, categoryId: "home", necessityLevel: "discretionary", memberId: "kid" }] });
    const e = toBudgetEntries([t]);
    expect(e.map((x) => [x.categoryId, x.spendMinor])).toEqual([["food", 7000], ["home", 3000]]);
    expect(totalSpend(e)).toBe(10000);
  });
});

describe("10. month with no data", () => {
  it("returns zeros, not invented values", () => {
    const s = computeBudget({ allocations: [{ categoryId: "food", plannedMinor: 100000, rolledInMinor: 0, rollover: false }], entries: [], periodStart: "2026-12-01", periodEnd: "2026-12-31", today: "2026-11-29" });
    expect(s.totalActualMinor).toBe(0);
    expect(s.categories[0]?.utilizationBps).toBe(0);
    expect(s.categories[0]?.forecastIsEstimate).toBe(false);
    expect(totalSpend([])).toBe(0);
  });
});

describe("11. budget exceeded", () => {
  it("computes remaining from budget (not bank balance) and raises threshold alerts", () => {
    const entries = toBudgetEntries([ledgerTx({ id: "a", transactionDate: "2026-11-05", amountMinor: -95000, categoryId: "food" }), ledgerTx({ id: "b", transactionDate: "2026-11-20", amountMinor: -20000, categoryId: "food" })]);
    const s = computeBudget({ allocations: [{ categoryId: "food", plannedMinor: 100000, rolledInMinor: 0, rollover: false }], entries, periodStart: "2026-11-01", periodEnd: "2026-11-30", today: "2026-11-29" });
    expect(s.categories[0]).toMatchObject({ actualMinor: 115000, remainingMinor: -15000, utilizationBps: 11500 });
    const alerts = budgetAlerts("2026-11", s.categories.map((c) => ({ ...c, categoryName: "מזון" })));
    expect(alerts.find((a) => a.type === "BUDGET_THRESHOLD")).toMatchObject({ severity: "CRITICAL", dedupeKey: "budget:2026-11:food:10000" });
  });
  it("includes rollover from the previous month", () => {
    const s = computeBudget({ allocations: [{ categoryId: "food", plannedMinor: 100000, rolledInMinor: 20000, rollover: true }], entries: [], periodStart: "2026-11-01", periodEnd: "2026-11-30", today: "2026-11-29" });
    expect(s.categories[0]?.availableMinor).toBe(120000);
  });
});
