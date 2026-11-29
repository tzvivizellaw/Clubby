/**
 * מנוע התאמה — מניעת ספירה כפולה.
 * 1. חיוב כרטיס בבנק ↔ מחזור חיוב של הכרטיס (סכום עסקאות הכרטיס באותו תאריך חיוב).
 * 2. העברה פנימית בין שני חשבונות של משק הבית.
 * 3. זיכוי ↔ עסקה מקורית.
 * 4. חשד לכפילות.
 * התאמה בטוחה (ציון ≥ AUTO_THRESHOLD והפרש 0) מאושרת אוטומטית; אחרת נשלחת לאישור משתמש.
 */
import { diffDays, type ISODate } from "@/lib/core/dates";
import type { LedgerTx } from "./types";

export const AUTO_THRESHOLD = 85;
export const SUGGEST_THRESHOLD = 45;
const SETTLEMENT_WINDOW_DAYS = 5;

export interface CardInfo {
  id: string;
  last4: string | null;
  settlementAccountId: string | null;
  keywords: string[]; // מילות מפתח של חברת האשראי
}

export interface CardCycle {
  cardId: string;
  billingDate: ISODate;
  totalMinor: number; // סכום חיובי שיחויב בבנק
  txIds: string[];
}

export interface SettlementMatch {
  bankTxId: string;
  cardId: string;
  billingDate: ISODate;
  expectedTotalMinor: number;
  differenceMinor: number; // בפועל פחות צפוי
  score: number;
  reasons: string[];
  status: "AUTO_CONFIRMED" | "SUGGESTED";
}

export function buildCardCycles(cardTxs: LedgerTx[]): CardCycle[] {
  const map = new Map<string, CardCycle>();
  for (const t of cardTxs) {
    if (!t.cardId || !t.billingDate || t.transactionStatus === "CANCELLED") continue;
    const key = `${t.cardId}|${t.billingDate}`;
    const c = map.get(key) ?? { cardId: t.cardId, billingDate: t.billingDate, totalMinor: 0, txIds: [] };
    c.totalMinor += -t.amountMinor;
    c.txIds.push(t.id);
    map.set(key, c);
  }
  return [...map.values()];
}

export function looksLikeCardSettlement(description: string, cards: CardInfo[]): CardInfo[] {
  const d = description.toLowerCase();
  return cards.filter((c) => c.keywords.some((k) => k && d.includes(k.toLowerCase())) || (c.last4 !== null && d.includes(c.last4)));
}

export function scoreSettlement(bankTx: LedgerTx, card: CardInfo, cycle: CardCycle): { score: number; reasons: string[]; diff: number } {
  const reasons: string[] = [];
  let score = 0;
  const desc = bankTx.originalDescription.toLowerCase();
  if (card.keywords.some((k) => k && desc.includes(k.toLowerCase()))) { score += 20; reasons.push("שם חברת האשראי מופיע בתיאור"); }
  if (card.last4 && desc.includes(card.last4)) { score += 20; reasons.push(`4 ספרות ${card.last4} מופיעות בתיאור`); }
  if (card.settlementAccountId && card.settlementAccountId === bankTx.accountId) { score += 5; reasons.push("חשבון החיוב המוגדר לכרטיס"); }

  const actual = -bankTx.amountMinor;
  const diff = actual - cycle.totalMinor;
  const tol = Math.max(100, Math.round(cycle.totalMinor * 0.005));
  if (diff === 0) { score += 50; reasons.push("סכום זהה לסך עסקאות המחזור"); }
  else if (Math.abs(diff) <= tol) { score += 30; reasons.push("הפרש סכום זניח"); }
  else if (Math.abs(diff) <= Math.round(cycle.totalMinor * 0.05)) { score += 10; reasons.push("הפרש סכום עד 5%"); }

  const days = Math.abs(diffDays(cycle.billingDate, bankTx.transactionDate));
  if (days === 0) { score += 20; reasons.push("תאריך זהה לתאריך החיוב"); }
  else if (days <= 2) { score += 15; reasons.push(`הפרש של ${days} ימים מתאריך החיוב`); }
  else if (days <= SETTLEMENT_WINDOW_DAYS) { score += 5; reasons.push(`הפרש של ${days} ימים מתאריך החיוב`); }
  return { score: Math.min(score, 100), reasons, diff };
}

/** התאמה חמדנית: לכל תנועת בנק המחזור עם הציון הגבוה ביותר; כל מחזור משויך פעם אחת. */
export function matchCardSettlements(bankDebits: LedgerTx[], cards: CardInfo[], cycles: CardCycle[], alreadyMatchedCycleKeys = new Set<string>()): SettlementMatch[] {
  const candidates: (SettlementMatch & { key: string })[] = [];
  for (const b of bankDebits) {
    if (b.amountMinor >= 0 || b.transactionStatus === "CANCELLED") continue;
    for (const cycle of cycles) {
      const key = `${cycle.cardId}|${cycle.billingDate}`;
      if (alreadyMatchedCycleKeys.has(key)) continue;
      if (Math.abs(diffDays(cycle.billingDate, b.transactionDate)) > SETTLEMENT_WINDOW_DAYS) continue;
      const card = cards.find((c) => c.id === cycle.cardId);
      if (!card) continue;
      if (card.settlementAccountId && b.accountId && card.settlementAccountId !== b.accountId) continue;
      const { score, reasons, diff } = scoreSettlement(b, card, cycle);
      if (score < SUGGEST_THRESHOLD) continue;
      candidates.push({ key, bankTxId: b.id, cardId: card.id, billingDate: cycle.billingDate, expectedTotalMinor: cycle.totalMinor,
        differenceMinor: diff, score, reasons, status: score >= AUTO_THRESHOLD && diff === 0 ? "AUTO_CONFIRMED" : "SUGGESTED" });
    }
  }
  candidates.sort((a, b) => b.score - a.score || Math.abs(a.differenceMinor) - Math.abs(b.differenceMinor));
  const usedBank = new Set<string>(), usedCycle = new Set<string>();
  const result: SettlementMatch[] = [];
  for (const c of candidates) {
    if (usedBank.has(c.bankTxId) || usedCycle.has(c.key)) continue;
    usedBank.add(c.bankTxId); usedCycle.add(c.key);
    const { key: _key, ...m } = c;
    result.push(m);
  }
  return result;
}

export interface TransferMatch {
  outTxId: string;
  inTxId: string;
  score: number;
  reasons: string[];
  status: "AUTO_CONFIRMED" | "SUGGESTED";
}

const TRANSFER_WORDS = ["העברה", "העב'", "transfer", "bit", "ביט"];

export function matchInternalTransfers(bankTxs: LedgerTx[]): TransferMatch[] {
  const outs = bankTxs.filter((t) => t.amountMinor < 0 && t.accountId && !t.cardId && t.transactionStatus !== "CANCELLED" && t.transactionType !== "CARD_SETTLEMENT");
  const ins = bankTxs.filter((t) => t.amountMinor > 0 && t.accountId && !t.cardId && t.transactionStatus !== "CANCELLED");
  const cands: TransferMatch[] = [];
  for (const o of outs) {
    for (const i of ins) {
      if (i.accountId === o.accountId || i.amountMinor !== -o.amountMinor) continue;
      const days = Math.abs(diffDays(o.transactionDate, i.transactionDate));
      if (days > 2) continue;
      const reasons = ["סכום זהה בכיוון הפוך בין שני חשבונות של משק הבית"];
      let score = 50;
      if (days === 0) { score += 25; reasons.push("באותו יום"); } else { score += 10; reasons.push(`הפרש ${days} ימים`); }
      const hasWord = (t: LedgerTx) => TRANSFER_WORDS.some((w) => t.originalDescription.toLowerCase().includes(w));
      if (hasWord(o) && hasWord(i)) { score += 20; reasons.push("שני הצדדים מתוארים כהעברה"); }
      else if (hasWord(o) || hasWord(i)) { score += 10; reasons.push("אחד הצדדים מתואר כהעברה"); }
      cands.push({ outTxId: o.id, inTxId: i.id, score: Math.min(score, 100), reasons, status: "SUGGESTED" });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  const used = new Set<string>();
  const out: TransferMatch[] = [];
  for (const c of cands) {
    if (used.has(c.outTxId) || used.has(c.inTxId)) continue;
    used.add(c.outTxId); used.add(c.inTxId);
    // ייחודיות: אם לאחד הצדדים יש יותר ממועמד אחד — לא מאשרים אוטומטית
    const ambiguous = cands.filter((x) => x !== c && (x.outTxId === c.outTxId || x.inTxId === c.inTxId) && x.score >= c.score - 10).length > 0;
    out.push({ ...c, status: c.score >= AUTO_THRESHOLD && !ambiguous ? "AUTO_CONFIRMED" : "SUGGESTED" });
  }
  return out;
}

/** מציאת העסקה המקורית לזיכוי: אותו בית עסק, לפני הזיכוי (עד 120 יום), סכום מקורי ≥ זיכוי. */
export function findRefundOriginal(refund: LedgerTx, candidates: LedgerTx[]): LedgerTx | null {
  if (refund.amountMinor <= 0 || !refund.normalizedMerchant) return null;
  const options = candidates.filter((c) =>
    c.id !== refund.id && c.amountMinor < 0 && c.transactionType === "EXPENSE" && c.transactionStatus !== "CANCELLED" &&
    c.normalizedMerchant === refund.normalizedMerchant && c.transactionDate <= refund.transactionDate &&
    diffDays(c.transactionDate, refund.transactionDate) <= 120 && -c.amountMinor >= refund.amountMinor);
  options.sort((a, b) => {
    const ea = Number(-a.amountMinor === refund.amountMinor), eb = Number(-b.amountMinor === refund.amountMinor);
    if (ea !== eb) return eb - ea;
    return b.transactionDate.localeCompare(a.transactionDate);
  });
  return options[0] ?? null;
}

export interface DuplicateSuspect { txId: string; duplicateOfId: string; reasons: string[] }

export function findDuplicates(txs: LedgerTx[]): DuplicateSuspect[] {
  const out: DuplicateSuspect[] = [];
  const live = txs.filter((t) => t.transactionStatus !== "CANCELLED" && t.amountMinor < 0 && t.normalizedMerchant)
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate) || a.id.localeCompare(b.id));
  for (let i = 0; i < live.length; i++) {
    const a = live[i]!;
    for (let j = i + 1; j < live.length; j++) {
      const b = live[j]!;
      if (diffDays(a.transactionDate, b.transactionDate) > 1) break;
      if (a.amountMinor === b.amountMinor && a.normalizedMerchant === b.normalizedMerchant && (a.cardId ?? a.accountId) === (b.cardId ?? b.accountId) && a.installmentPlanId === null) {
        out.push({ txId: b.id, duplicateOfId: a.id, reasons: ["אותו בית עסק, אותו סכום, אותו אמצעי תשלום, בהפרש של עד יום"] });
      }
    }
  }
  return out;
}
