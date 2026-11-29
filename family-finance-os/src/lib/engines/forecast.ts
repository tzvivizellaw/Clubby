/**
 * מנוע תחזית תזרים יומי (ברירת מחדל 90 יום).
 * תחזית = יתרה בנקאית התחלתית + תקבולים צפויים − תשלומים צפויים.
 *
 * סוגי פריטים:
 *  CONFIRMED         — תנועות עתידיות מאומתות (למשל חיוב בנק ממתין)
 *  KNOWN_COMMITMENT  — התחייבויות ידועות: חיובי כרטיס שכבר נצברו, תשלומים שנותרו, הלוואות, הוראות קבע מאושרות, הזנות ידניות
 *  ESTIMATE          — הערכות: חיובים חוזרים שזוהו אוטומטית, הכנסה משוערת, הוצאה משתנה ממוצעת
 *
 * מניעת ספירה כפולה:
 *  - מופעי חיוב חוזר נוצרים רק לתאריכים שאחרי היום ואחרי החיוב האחרון שנרשם בפועל.
 *  - חיוב חוזר בכרטיס נכנס לחשבון החיוב של הכרטיס במועד החיוב — לא פעמיים.
 *  - מחזור כרטיס שכבר הותאם לחיוב בנק אינו נכלל.
 *  - הזנה ידנית גוברת על מופע חוזר דומה (סכום ±10%, ±3 ימים).
 *  - הוצאה משתנה משוערת למחזור כרטיס = max(0, ממוצע חודשי − מה שכבר ידוע במחזור).
 * תרחישים: אופטימי — הוצאות משוערות ×0.9; שמרני — הוצאות משוערות ×1.15 והכנסות משוערות ×0.9.
 * התחייבויות ידועות ומאומתות אינן משתנות בין התרחישים.
 */
import { addDays, addMonths, diffDays, type ISODate } from "@/lib/core/dates";
import { mulRate } from "@/lib/core/money";
import { nextOccurrence } from "./recurring";
import type { Frequency } from "./types";

export type ForecastKind = "CONFIRMED" | "KNOWN_COMMITMENT" | "ESTIMATE";

export interface ForecastItem {
  date: ISODate;
  amountMinor: number; // שלילי = יציאה
  kind: ForecastKind;
  source: "CARD_BILL" | "CARD_ESTIMATE" | "RECURRING" | "LOAN" | "MANUAL" | "INSTALLMENT" | "VARIABLE_BANK";
  description: string;
  refId?: string;
}

export interface ForecastInput {
  today: ISODate;
  horizonDays?: number;
  startingBalanceMinor: number;
  cards: { id: string; name: string; billingDay: number | null; /** פיגור מחזור שנלמד מהנתונים: רכישה בחודש M מחויבת בחודש M+lag */ cycleLagMonths?: number | null }[];
  /** סכום עסקאות כרטיס שנצברו למחזורים עתידיים (billingDate > today), לא כולל מחזורים שהותאמו */
  cardCycles: { cardId: string; billingDate: ISODate; knownMinor: number }[];
  recurring: { id: string; name: string; direction: -1 | 1; amountMinor: number; frequency: Frequency; lastChargeDate: ISODate; nextExpectedDate: ISODate; cardId: string | null; confirmed: boolean; isActive: boolean }[];
  loans: { id: string; name: string; monthlyPaymentMinor: number; paymentDay: number; endDate: ISODate | null; startDate: ISODate }[];
  manual: { id: string; description: string; date: ISODate; amountMinor: number; kind: ForecastKind; frequency: Frequency | null; endDate: ISODate | null }[];
  /** תשלומים עתידיים בעסקאות תשלומים שטרם הופיעו כעסקה */
  installments: { planId: string; cardId: string | null; description: string; amountMinor: number; remaining: number; lastBillingDate: ISODate }[];
  /** ממוצע חודשי של הוצאה משתנה בכל כרטיס (ערך חיובי) */
  avgMonthlyCardSpendMinor: Map<string, number>;
  /** ממוצע חודשי של הוצאה משתנה ישירות מהבנק (ערך חיובי), מתפזר יומית */
  avgMonthlyBankVariableMinor?: number;
}

export interface ForecastDay { date: ISODate; base: number; optimistic: number; conservative: number; items: ForecastItem[] }

export interface ForecastResult {
  days: ForecastDay[];
  items: ForecastItem[];
  minBase: { date: ISODate; balanceMinor: number };
  minConservative: { date: ISODate; balanceMinor: number };
  endBase: number;
}

function nextBillingDate(after: ISODate, billingDay: number): ISODate {
  let candidate = `${after.slice(0, 7)}-01`;
  candidate = addMonths(candidate, 0, billingDay);
  if (candidate <= after) candidate = addMonths(`${after.slice(0, 7)}-01`, 1, billingDay);
  return candidate;
}

export function buildForecast(input: ForecastInput): ForecastResult {
  const horizon = input.horizonDays ?? 90;
  const start = addDays(input.today, 1);
  const end = addDays(input.today, horizon);
  const items: ForecastItem[] = [];
  const within = (d: ISODate) => d >= start && d <= end;
  const cardsById = new Map(input.cards.map((c) => [c.id, c]));

  // הזנות ידניות (כולל חוזרות)
  for (const m of input.manual) {
    let d = m.date;
    let guard = 0;
    while (d <= end && guard++ < 500) {
      if (m.endDate && d > m.endDate) break;
      if (within(d)) items.push({ date: d, amountMinor: m.amountMinor, kind: m.kind, source: "MANUAL", description: m.description, refId: m.id });
      if (!m.frequency) break;
      d = nextOccurrence(d, m.frequency, Number(m.date.slice(8, 10)));
    }
  }
  const manualItems = items.slice();

  // חיובי כרטיס ידועים לפי מחזור
  const cycleTotals = new Map<string, { cardId: string; date: ISODate; known: number; recurring: number }>();
  const cycleKey = (cardId: string, date: ISODate) => `${cardId}|${date}`;
  for (const c of input.cardCycles) {
    if (!within(c.billingDate)) continue;
    cycleTotals.set(cycleKey(c.cardId, c.billingDate), { cardId: c.cardId, date: c.billingDate, known: c.knownMinor, recurring: 0 });
  }

  // חיובים חוזרים
  for (const r of input.recurring) {
    if (!r.isActive) continue;
    let d = r.nextExpectedDate;
    const preferDay = Number(r.lastChargeDate.slice(8, 10));
    let guard = 0;
    while (d <= r.lastChargeDate || d <= input.today) { d = nextOccurrence(d, r.frequency, preferDay); if (guard++ > 100) break; }
    guard = 0;
    while (d <= end && guard++ < 200) {
      const amount = r.direction * r.amountMinor;
      const kind: ForecastKind = r.confirmed ? "KNOWN_COMMITMENT" : "ESTIMATE";
      const card = r.cardId ? cardsById.get(r.cardId) : undefined;
      if (card && card.billingDay) {
        const bill = card.cycleLagMonths ? addMonths(`${d.slice(0, 7)}-01`, card.cycleLagMonths, card.billingDay) : nextBillingDate(d, card.billingDay);
        if (within(bill)) {
          const k = cycleKey(card.id, bill);
          const cy = cycleTotals.get(k) ?? { cardId: card.id, date: bill, known: 0, recurring: 0 };
          cy.recurring += r.amountMinor;
          cycleTotals.set(k, cy);
          items.push({ date: bill, amountMinor: amount, kind, source: "RECURRING", description: `${r.name} (דרך ${card.name})`, refId: r.id });
        }
      } else {
        const duplicateOfManual = manualItems.some((m) => Math.sign(m.amountMinor) === Math.sign(amount) &&
          Math.abs(Math.abs(m.amountMinor) - r.amountMinor) <= r.amountMinor * 0.1 && Math.abs(diffDays(m.date, d)) <= 3);
        if (!duplicateOfManual) items.push({ date: d, amountMinor: amount, kind, source: "RECURRING", description: r.name, refId: r.id });
      }
      d = nextOccurrence(d, r.frequency, preferDay);
    }
  }

  // תשלומים שנותרו בעסקאות תשלומים
  for (const ins of input.installments) {
    const card = ins.cardId ? cardsById.get(ins.cardId) : undefined;
    for (let k = 1; k <= ins.remaining; k++) {
      const d = addMonths(ins.lastBillingDate, k, card?.billingDay ?? undefined);
      if (!within(d)) continue;
      if (card) {
        const key = cycleKey(card.id, d);
        const cy = cycleTotals.get(key) ?? { cardId: card.id, date: d, known: 0, recurring: 0 };
        cy.recurring += ins.amountMinor;
        cycleTotals.set(key, cy);
      }
      items.push({ date: d, amountMinor: -ins.amountMinor, kind: "KNOWN_COMMITMENT", source: "INSTALLMENT", description: `${ins.description} — תשלום`, refId: ins.planId });
    }
  }

  // ודא שקיים מחזור לכל כרטיס בכל חודש בטווח (להערכת הוצאה משתנה)
  for (const card of input.cards) {
    if (!card.billingDay) continue;
    let d = nextBillingDate(input.today, card.billingDay);
    while (d <= end) {
      const k = cycleKey(card.id, d);
      if (!cycleTotals.has(k)) cycleTotals.set(k, { cardId: card.id, date: d, known: 0, recurring: 0 });
      d = addMonths(d, 1, card.billingDay);
    }
  }

  for (const cy of cycleTotals.values()) {
    const card = cardsById.get(cy.cardId);
    const name = card?.name ?? "כרטיס";
    if (cy.known > 0) items.push({ date: cy.date, amountMinor: -cy.known, kind: "KNOWN_COMMITMENT", source: "CARD_BILL", description: `חיוב ${name} — עסקאות שנצברו`, refId: cy.cardId });
    const avg = input.avgMonthlyCardSpendMinor.get(cy.cardId) ?? 0;
    const extra = Math.max(0, avg - cy.known - cy.recurring);
    if (extra > 0) items.push({ date: cy.date, amountMinor: -extra, kind: "ESTIMATE", source: "CARD_ESTIMATE", description: `הערכת הוצאה משתנה — ${name}`, refId: cy.cardId });
  }

  // הלוואות ומשכנתא
  for (const loan of input.loans) {
    let d = addMonths(`${input.today.slice(0, 7)}-01`, 0, loan.paymentDay);
    if (d <= input.today) d = addMonths(d, 1, loan.paymentDay);
    while (d <= end) {
      if (loan.endDate && d > loan.endDate) break;
      if (d >= loan.startDate) items.push({ date: d, amountMinor: -loan.monthlyPaymentMinor, kind: "KNOWN_COMMITMENT", source: "LOAN", description: loan.name, refId: loan.id });
      d = addMonths(d, 1, loan.paymentDay);
    }
  }

  // הוצאה משתנה מהבנק — מפוזרת יומית
  const bankVar = input.avgMonthlyBankVariableMinor ?? 0;
  if (bankVar > 0) {
    const daily = Math.round((bankVar * 12) / 365);
    for (let i = 1; i <= horizon; i++) items.push({ date: addDays(input.today, i), amountMinor: -daily, kind: "ESTIMATE", source: "VARIABLE_BANK", description: "הערכת הוצאה משתנה מהעו\"ש" });
  }

  items.sort((a, b) => a.date.localeCompare(b.date));

  const scenario = (it: ForecastItem, s: "base" | "optimistic" | "conservative"): number => {
    if (it.kind !== "ESTIMATE" || s === "base") return it.amountMinor;
    if (it.amountMinor < 0) return mulRate(it.amountMinor, s === "optimistic" ? "0.9" : "1.15");
    return s === "conservative" ? mulRate(it.amountMinor, "0.9") : it.amountMinor;
  };

  const days: ForecastDay[] = [];
  let base = input.startingBalanceMinor, opt = base, cons = base;
  let idx = 0;
  let minBase = { date: input.today, balanceMinor: base };
  let minCons = { date: input.today, balanceMinor: cons };
  for (let i = 1; i <= horizon; i++) {
    const date = addDays(input.today, i);
    const dayItems: ForecastItem[] = [];
    while (idx < items.length && items[idx]!.date === date) { dayItems.push(items[idx]!); idx++; }
    for (const it of dayItems) { base += scenario(it, "base"); opt += scenario(it, "optimistic"); cons += scenario(it, "conservative"); }
    days.push({ date, base, optimistic: opt, conservative: cons, items: dayItems });
    if (base < minBase.balanceMinor) minBase = { date, balanceMinor: base };
    if (cons < minCons.balanceMinor) minCons = { date, balanceMinor: cons };
  }
  return { days, items, minBase, minConservative: minCons, endBase: base };
}
