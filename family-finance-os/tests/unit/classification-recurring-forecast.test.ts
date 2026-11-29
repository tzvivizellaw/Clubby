import { describe, expect, it } from "vitest";
import { classify, inferTransactionType, type ClassificationContext, type UserRule } from "@/lib/engines/classification";
import { detectRecurring } from "@/lib/engines/recurring";
import { buildForecast } from "@/lib/engines/forecast";
import { ledgerTx } from "@/lib/engines/types";
import { withRetry } from "@/lib/core/retry";
import { ProviderError, RateLimitError } from "@/lib/providers/types";
import { parseTransactionsCsv } from "@/lib/providers/csv";

const cats = new Map([["groceries", { id: "c-food", defaultNecessity: "essential" as const }], ["fuel", { id: "c-fuel", defaultNecessity: "essential" as const }],
  ["uncategorized", { id: "c-unk", defaultNecessity: "unreviewed" as const }], ["clothing", { id: "c-cloth", defaultNecessity: "discretionary" as const }]]);
const ctx = (over: Partial<ClassificationContext> = {}): ClassificationContext => ({
  userRules: [], merchants: new Map(), systemCategories: cats, categoriesById: new Map([...cats.values()].map((c) => [c.id, c])), ...over,
});
const base = { amountMinor: -10000, accountId: null, cardId: "k", transactionType: "EXPENSE" as const };
const rule = (over: Partial<UserRule>): UserRule => ({ id: "r1", priority: 10, matchField: "MERCHANT", matchType: "CONTAINS", pattern: "x", amountMinMinor: null, amountMaxMinor: null,
  accountId: null, cardId: null, setCategoryId: null, setNecessity: null, approvedAt: null, isActive: true, ...over });

describe("classification priority", () => {
  it("system rules: fuel station → fuel, supermarket → groceries", () => {
    expect(classify({ ...base, originalDescription: "פז ילו רעננה", normalizedMerchant: "פז ילו רעננה" }, ctx())?.categoryId).toBe("c-fuel");
    expect(classify({ ...base, originalDescription: "שופרסל דיל", normalizedMerchant: "שופרסל דיל" }, ctx())?.categoryId).toBe("c-food");
  });
  it("user rule beats system rule (supermarket → clothing by personal rule)", () => {
    const r = classify({ ...base, originalDescription: "שופרסל דיל", normalizedMerchant: "שופרסל דיל" }, ctx({ userRules: [rule({ pattern: "שופרסל", setCategoryId: "c-cloth" })] }));
    expect(r).toMatchObject({ categoryId: "c-cloth", source: "USER_RULE" });
  });
  it("known merchant beats system rule", () => {
    const r = classify({ ...base, originalDescription: "שופרסל דיל", normalizedMerchant: "שופרסל דיל" }, ctx({ merchants: new Map([["שופרסל דיל", { categoryId: "c-cloth", necessity: null, confirmations: 2 }]]) }));
    expect(r?.source).toBe("MERCHANT");
  });
  it("12. manual classification beats AI and every rule", () => {
    const ai = { enabled: true, suggest: () => ({ categoryId: "c-fuel", confidence: 99 }) };
    expect(classify({ ...base, originalDescription: "חנות", normalizedMerchant: "חנות", categoryLocked: true }, ctx({ ai }))).toBeNull();
    const r = classify({ ...base, originalDescription: "חנות", normalizedMerchant: "חנות" }, ctx({ ai }));
    expect(r).toMatchObject({ source: "AI", confidence: 80 }); // AI capped and only when unlocked
  });
  it("AI is not used without consent", () => {
    const ai = { enabled: false, suggest: () => ({ categoryId: "c-fuel", confidence: 99 }) };
    expect(classify({ ...base, originalDescription: "חנות", normalizedMerchant: "חנות" }, ctx({ ai }))).toMatchObject({ source: "NONE", categoryId: "c-unk" });
  });
  it("never assigns waste without an explicitly approved rule", () => {
    const unapproved = classify({ ...base, originalDescription: "x shop", normalizedMerchant: "x shop" }, ctx({ userRules: [rule({ setNecessity: "waste" })] }));
    expect(unapproved?.necessityLevel).toBe("discretionary");
    const approved = classify({ ...base, originalDescription: "x shop", normalizedMerchant: "x shop" }, ctx({ userRules: [rule({ setNecessity: "waste", approvedAt: new Date() })] }));
    expect(approved?.necessityLevel).toBe("waste");
    const merchantWaste = classify({ ...base, originalDescription: "y", normalizedMerchant: "y" }, ctx({ merchants: new Map([["y", { categoryId: "c-cloth", necessity: "waste", confirmations: 1 }]]) }));
    expect(merchantWaste?.necessityLevel).toBe("discretionary");
  });
  it("detects card settlement in bank description", () => {
    expect(inferTransactionType({ amountMinor: -500000, originalDescription: "ישראכרט חיוב", isCard: false }, ["ישראכרט"])).toBe("CARD_SETTLEMENT");
    expect(inferTransactionType({ amountMinor: 14000, originalDescription: "זארה", isCard: true }, [])).toBe("REFUND");
  });
});

describe("6. recurring charge detection", () => {
  const months = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
  const netflix = months.map((m, i) => ledgerTx({ id: `n${i}`, cardId: "k", transactionDate: `${m}-03`, amountMinor: i >= 3 ? -5990 : -5490, normalizedMerchant: "netflix", originalDescription: "NETFLIX" }));
  it("detects a monthly subscription, next date and price increase", () => {
    const [r] = detectRecurring(netflix);
    expect(r).toMatchObject({ frequency: "MONTHLY", expectedAmountMinor: 5990, previousAmountMinor: 5490, priceIncreased: true, nextExpectedDate: "2026-12-03" });
  });
  it("variable supermarket spending is not a subscription", () => {
    const food = months.map((m, i) => ledgerTx({ id: `f${i}`, transactionDate: `${m}-05`, amountMinor: -[20000, 45000, 31000, 60000, 25000][i]!, normalizedMerchant: "שופרסל" }));
    expect(detectRecurring(food)).toHaveLength(0);
  });
  it("flags a possible double charge in the same cycle", () => {
    const [r] = detectRecurring([...netflix, ledgerTx({ id: "dup", cardId: "k", transactionDate: "2026-11-04", amountMinor: -5990, normalizedMerchant: "netflix" })]);
    expect(r?.possibleDuplicateTxIds).toEqual(["dup"]);
  });
});

describe("cash-flow forecast", () => {
  const input = {
    today: "2026-11-29", horizonDays: 90, startingBalanceMinor: 1_000_000,
    cards: [{ id: "k", name: "ויזה", billingDay: 10 }],
    cardCycles: [{ cardId: "k", billingDate: "2026-12-10", knownMinor: 300_000 }],
    recurring: [{ id: "net", name: "Netflix", direction: -1 as const, amountMinor: 5990, frequency: "MONTHLY" as const, lastChargeDate: "2026-11-03", nextExpectedDate: "2026-12-03", cardId: "k", confirmed: false, isActive: true },
      { id: "sal", name: "משכורת", direction: 1 as const, amountMinor: 1_000_000, frequency: "MONTHLY" as const, lastChargeDate: "2026-11-10", nextExpectedDate: "2026-12-10", cardId: null, confirmed: false, isActive: true }],
    loans: [{ id: "m", name: "משכנתא", monthlyPaymentMinor: 400_000, paymentDay: 1, startDate: "2020-01-01", endDate: null }],
    manual: [], installments: [], avgMonthlyCardSpendMinor: new Map([["k", 350_000]]),
  };
  it("balance = start + inflows − outflows; card recurring lands in the card bill (not twice)", () => {
    const f = buildForecast(input);
    const dec10 = f.days.find((d) => d.date === "2026-12-10")!;
    // Dec 10: card known 300,000 + estimate max(0, 350,000 − 300,000 − 0) = 50,000 → −350,000 ; salary +1,000,000
    expect(dec10.items.map((i) => i.amountMinor).reduce((a, b) => a + b, 0)).toBe(1_000_000 - 300_000 - 50_000);
    // Netflix charged Dec 3 → billed Jan 10 via card, never on Dec 3 directly
    expect(f.items.some((i) => i.date === "2026-12-03")).toBe(false);
    const jan10 = f.items.filter((i) => i.date === "2027-01-10" && i.refId === "net");
    expect(jan10).toHaveLength(1);
    const dec1 = f.days.find((d) => d.date === "2026-12-01")!;
    expect(dec1.base).toBe(1_000_000 - 400_000);
  });
  it("uses the learned card cycle lag (purchase in Dec → Jan bill)", () => {
    const f = buildForecast({ ...input, cards: [{ id: "k", name: "ויזה", billingDay: 10, cycleLagMonths: 1 }], recurring: [{ ...input.recurring[0]!, nextExpectedDate: "2026-12-12", lastChargeDate: "2026-11-12" }] });
    expect(f.items.filter((i) => i.refId === "net").map((i) => i.date)).toEqual(["2027-01-10", "2027-02-10"]);
  });
  it("conservative ≤ base ≤ optimistic, and known commitments do not change between scenarios", () => {
    const f = buildForecast(input);
    for (const d of f.days) { expect(d.conservative).toBeLessThanOrEqual(d.base); expect(d.optimistic).toBeGreaterThanOrEqual(d.base); }
    expect(f.days.find((d) => d.date === "2026-12-01")!.conservative).toBe(600_000);
  });
  it("manual planned income overrides a similar detected recurring item", () => {
    const f = buildForecast({ ...input, manual: [{ id: "man", description: "משכורת (ידני)", date: "2026-12-11", amountMinor: 1_020_000, kind: "KNOWN_COMMITMENT" as const, frequency: null, endDate: null }] });
    const dec = f.items.filter((i) => i.amountMinor > 0 && i.date.startsWith("2026-12"));
    expect(dec.map((i) => i.refId)).toEqual(["man"]);
  });
});

describe("retry with exponential backoff", () => {
  it("retries transient errors and honours rate-limit delay", async () => {
    const delays: number[] = [];
    let n = 0;
    const r = await withRetry(async () => { n++; if (n === 1) throw new RateLimitError(1234); if (n === 2) throw new ProviderError("5xx", "X", true); return "ok"; },
      { retries: 3, baseDelayMs: 100, maxDelayMs: 1000, sleep: async (ms) => { delays.push(ms); } });
    expect(r).toBe("ok");
    expect(delays[0]).toBe(1234);
    expect(delays).toHaveLength(2);
  });
  it("does not retry non-retryable errors", async () => {
    let n = 0;
    await expect(withRetry(async () => { n++; throw new ProviderError("bad", "X", false); }, { retries: 3, baseDelayMs: 1, maxDelayMs: 1, sleep: async () => {} })).rejects.toThrow("bad");
    expect(n).toBe(1);
  });
});

describe("CSV parsing", () => {
  it("parses Hebrew headers, quotes, debit/credit and stable hashed ids", () => {
    const csv = "﻿תאריך,תיאור,חובה,זכות\n05/11/2026,\"קפה, ארומה\",32.50,\n05/11/2026,\"קפה, ארומה\",32.50,\n06/11/2026,משכורת,,\"14,850.00\"\nbad,x,1,\n";
    const r = parseTransactionsCsv(csv, { positiveIsExpense: false });
    expect(r.transactions.map((t) => t.amountMinor)).toEqual([-3250, -3250, 1485000]);
    expect(r.transactions[0]!.description).toBe("קפה, ארומה");
    expect(r.transactions[0]!.externalId).not.toBe(r.transactions[1]!.externalId); // two identical real purchases
    expect(parseTransactionsCsv(csv, { positiveIsExpense: false }).transactions[0]!.externalId).toBe(r.transactions[0]!.externalId);
    expect(r.errors).toHaveLength(1);
  });
});
