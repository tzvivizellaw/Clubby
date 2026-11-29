/**
 * זיהוי חיובים חוזרים: קיבוץ לפי בית עסק מנורמל וכיוון, בדיקת עקביות מרווחים וסכומים.
 */
import { addDays, addMonths, diffDays, type ISODate } from "@/lib/core/dates";
import type { Frequency, LedgerTx } from "./types";

export interface RecurringCandidate {
  normalizedMerchant: string;
  merchantName: string;
  direction: -1 | 1;
  frequency: Frequency;
  expectedAmountMinor: number;
  lastAmountMinor: number;
  previousAmountMinor: number | null;
  firstChargeDate: ISODate;
  lastChargeDate: ISODate;
  nextExpectedDate: ISODate;
  occurrences: number;
  confidence: number;
  categoryId: string | null;
  accountId: string | null;
  cardId: string | null;
  priceIncreased: boolean;
  possibleDuplicateTxIds: string[];
  txIds: string[];
}

const FREQ_BANDS: { f: Frequency; min: number; max: number; days: number }[] = [
  { f: "WEEKLY", min: 6, max: 8, days: 7 },
  { f: "MONTHLY", min: 26, max: 35, days: 30 },
  { f: "BIMONTHLY", min: 55, max: 66, days: 61 },
  { f: "QUARTERLY", min: 84, max: 97, days: 91 },
  { f: "YEARLY", min: 350, max: 380, days: 365 },
];

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
}

export function nextOccurrence(last: ISODate, f: Frequency, preferDay?: number): ISODate {
  switch (f) {
    case "WEEKLY": return addDays(last, 7);
    case "MONTHLY": return addMonths(last, 1, preferDay);
    case "BIMONTHLY": return addMonths(last, 2, preferDay);
    case "QUARTERLY": return addMonths(last, 3, preferDay);
    case "YEARLY": return addMonths(last, 12, preferDay);
  }
}

const EXCLUDED_TYPES = new Set(["CARD_SETTLEMENT", "INTERNAL_TRANSFER", "REFUND"]);

export function detectRecurring(txs: LedgerTx[]): RecurringCandidate[] {
  const groups = new Map<string, LedgerTx[]>();
  for (const t of txs) {
    if (t.transactionStatus === "CANCELLED" || t.isInternalTransfer || EXCLUDED_TYPES.has(t.transactionType) || !t.normalizedMerchant) continue;
    if (t.installmentPlanId) continue; // תשלומים אינם מנוי
    const dir = t.amountMinor < 0 ? -1 : 1;
    const key = `${t.normalizedMerchant}|${dir}`;
    const arr = groups.get(key) ?? [];
    arr.push(t);
    groups.set(key, arr);
  }

  const out: RecurringCandidate[] = [];
  for (const [key, list] of groups) {
    const [merchant, dirStr] = key.split("|") as [string, string];
    const direction = (Number(dirStr) as -1 | 1);
    const sorted = [...list].sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));

    // חיובים כפולים באותו מחזור (אותו סכום, הפרש ≤ 3 ימים) — מאחדים לזיהוי ומסמנים
    const dedup: LedgerTx[] = [];
    const dupIds: string[] = [];
    for (const t of sorted) {
      const prev = dedup[dedup.length - 1];
      if (prev && diffDays(prev.transactionDate, t.transactionDate) <= 3 && prev.amountMinor === t.amountMinor) { dupIds.push(t.id); continue; }
      dedup.push(t);
    }
    if (dedup.length < 2) continue;

    const intervals = dedup.slice(1).map((t, i) => diffDays(dedup[i]!.transactionDate, t.transactionDate));
    const med = median(intervals);
    const band = FREQ_BANDS.find((b) => med >= b.min && med <= b.max);
    if (!band) continue;
    const minOcc = band.f === "YEARLY" || band.f === "QUARTERLY" ? 2 : 3;
    if (dedup.length < minOcc) continue;
    const consistent = intervals.filter((iv) => iv >= band.min && iv <= band.max).length / intervals.length;
    if (consistent < 0.7) continue;

    const amounts = dedup.map((t) => Math.abs(t.amountMinor));
    const recent = amounts.slice(-4);
    const medAmt = median(recent);
    const maxDev = Math.max(...recent.map((a) => Math.abs(a - medAmt) / Math.max(medAmt, 1)));
    if (maxDev > 0.3) continue; // סכומים משתנים מדי (למשל סופרמרקט) — לא מנוי

    const last = dedup[dedup.length - 1]!;
    const lastAmt = Math.abs(last.amountMinor);
    // התייקרות: רק בחיוב בסכום קבוע (מנוי) — הסכום הקודם היציב שונה מהנוכחי, והשינוי קרה ב-3 המופעים האחרונים
    let prevAmt = lastAmt;
    let changeIdx = -1;
    for (let i = amounts.length - 2; i >= 0; i--) if (amounts[i] !== lastAmt) { prevAmt = amounts[i]!; changeIdx = i; break; }
    const before = changeIdx >= 0 ? amounts.slice(0, changeIdx + 1) : [];
    const stableBefore = before.length > 0 && before.every((a) => Math.abs(a - prevAmt) / prevAmt <= 0.02);
    const stableAfter = amounts.slice(changeIdx + 1).every((a) => a === lastAmt);
    const priceIncreased = changeIdx >= amounts.length - 4 && stableBefore && stableAfter && lastAmt > prevAmt && (lastAmt - prevAmt) / prevAmt > 0.02;

    let confidence = 50 + Math.min((dedup.length - 2) * 10, 35) + Math.round(consistent * 10) - Math.round(maxDev * 50);
    confidence = Math.max(10, Math.min(confidence, 97));
    const preferDay = Number(last.transactionDate.slice(8, 10));

    out.push({
      normalizedMerchant: merchant, merchantName: last.originalDescription, direction, frequency: band.f,
      expectedAmountMinor: lastAmt, lastAmountMinor: lastAmt, previousAmountMinor: prevAmt,
      firstChargeDate: dedup[0]!.transactionDate, lastChargeDate: last.transactionDate,
      nextExpectedDate: nextOccurrence(last.transactionDate, band.f, preferDay), occurrences: dedup.length, confidence,
      categoryId: last.categoryId, accountId: last.accountId, cardId: last.cardId, priceIncreased,
      possibleDuplicateTxIds: dupIds, txIds: sorted.map((t) => t.id),
    });
  }
  return out.sort((a, b) => b.expectedAmountMinor - a.expectedAmountMinor);
}

export function monthlyEquivalentMinor(amountMinor: number, f: Frequency): number {
  switch (f) {
    case "WEEKLY": return Math.round((amountMinor * 52) / 12);
    case "MONTHLY": return amountMinor;
    case "BIMONTHLY": return Math.round(amountMinor / 2);
    case "QUARTERLY": return Math.round(amountMinor / 3);
    case "YEARLY": return Math.round(amountMinor / 12);
  }
}

export function yearlyEquivalentMinor(amountMinor: number, f: Frequency): number {
  switch (f) {
    case "WEEKLY": return amountMinor * 52;
    case "MONTHLY": return amountMinor * 12;
    case "BIMONTHLY": return amountMinor * 6;
    case "QUARTERLY": return amountMinor * 4;
    case "YEARLY": return amountMinor;
  }
}
