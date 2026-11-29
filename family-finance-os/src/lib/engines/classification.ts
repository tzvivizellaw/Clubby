/**
 * מנוע סיווג. סדר עדיפויות מחייב:
 * 1. תיקון ידני (categoryLocked) — המנוע לא נוגע בעסקה.
 * 2. כלל אישי של המשתמש.
 * 3. בית עסק מוכר (נלמד מתיקונים ידניים).
 * 4. כללי סיווג מערכתיים.
 * 5. הצעת AI — רק אם ניתנה הסכמה מפורשת והוגדר ספק.
 * 6. "דורש סיווג".
 * הגנה: waste ייקבע אוטומטית רק מכלל אישי שאושר במפורש (approvedAt).
 */
import type { NecessityLevel, TransactionType } from "./types";
import { SYSTEM_RULES } from "./system-categories";

export type ClassificationSource = "MANUAL" | "USER_RULE" | "MERCHANT" | "SYSTEM_RULE" | "AI" | "NONE";

export interface ClassifiableTx {
  originalDescription: string;
  normalizedMerchant: string | null;
  amountMinor: number;
  accountId: string | null;
  cardId: string | null;
  transactionType: TransactionType;
  categoryLocked?: boolean;
}

export interface UserRule {
  id: string;
  priority: number;
  matchField: "MERCHANT" | "DESCRIPTION";
  matchType: "EQUALS" | "CONTAINS" | "STARTS_WITH";
  pattern: string;
  amountMinMinor: number | null;
  amountMaxMinor: number | null;
  accountId: string | null;
  cardId: string | null;
  setCategoryId: string | null;
  setNecessity: NecessityLevel | null;
  approvedAt: Date | string | null;
  isActive: boolean;
}

export interface CategoryRef { id: string; defaultNecessity: NecessityLevel }

export interface ClassificationContext {
  userRules: UserRule[];
  merchants: Map<string, { categoryId: string | null; necessity: NecessityLevel | null; confirmations: number }>;
  systemCategories: Map<string, CategoryRef>; // systemKey → category
  categoriesById: Map<string, CategoryRef>;
  ai?: { enabled: boolean; suggest: (tx: ClassifiableTx) => { categoryId: string; confidence: number } | null };
}

export interface ClassificationResult {
  categoryId: string | null;
  necessityLevel: NecessityLevel;
  confidence: number;
  source: ClassificationSource;
  ruleId?: string;
  explanation: string;
}

/** waste אוטומטי אסור — ממיר ל-discretionary. */
function safeNecessity(n: NecessityLevel | null | undefined): NecessityLevel {
  if (!n) return "unreviewed";
  return n === "waste" ? "discretionary" : n;
}

function ruleMatches(rule: UserRule, tx: ClassifiableTx): boolean {
  if (!rule.isActive) return false;
  const target = (rule.matchField === "MERCHANT" ? tx.normalizedMerchant ?? "" : tx.originalDescription).toLowerCase();
  const p = rule.pattern.toLowerCase().trim();
  if (!p) return false;
  const ok = rule.matchType === "EQUALS" ? target === p : rule.matchType === "STARTS_WITH" ? target.startsWith(p) : target.includes(p);
  if (!ok) return false;
  const abs = Math.abs(tx.amountMinor);
  if (rule.amountMinMinor !== null && abs < rule.amountMinMinor) return false;
  if (rule.amountMaxMinor !== null && abs > rule.amountMaxMinor) return false;
  if (rule.accountId && rule.accountId !== tx.accountId) return false;
  if (rule.cardId && rule.cardId !== tx.cardId) return false;
  return true;
}

export function matchSystemRule(description: string): string | null {
  const d = ` ${description.toLowerCase()} `;
  for (const r of SYSTEM_RULES) {
    if (r.keywords.some((k) => d.includes(k.toLowerCase()) || d.includes(` ${k.toLowerCase().trim()} `))) return r.categoryKey;
  }
  return null;
}

export function classify(tx: ClassifiableTx, ctx: ClassificationContext): ClassificationResult | null {
  if (tx.categoryLocked) return null; // 1. ידני גובר תמיד

  // סוגי תנועה שאינם הוצאה צרכנית — מסווגים לפי הסוג
  const typeKey: Partial<Record<TransactionType, string>> = {
    INTERNAL_TRANSFER: "transfer", CARD_SETTLEMENT: "card_settlement", LOAN_PAYMENT: "loans",
    SAVINGS_DEPOSIT: "savings", INVESTMENT: "savings", FEE: "fees",
  };
  const tk = typeKey[tx.transactionType];
  if (tk && ctx.systemCategories.get(tk)) {
    const c = ctx.systemCategories.get(tk)!;
    return { categoryId: c.id, necessityLevel: "essential", confidence: 90, source: "SYSTEM_RULE", explanation: "לפי סוג התנועה" };
  }

  // 2. כללים אישיים
  const rules = [...ctx.userRules].sort((a, b) => a.priority - b.priority);
  for (const r of rules) {
    if (!ruleMatches(r, tx)) continue;
    const cat = r.setCategoryId ? ctx.categoriesById.get(r.setCategoryId) : undefined;
    let necessity: NecessityLevel = r.setNecessity ?? cat?.defaultNecessity ?? "unreviewed";
    if (necessity === "waste" && !r.approvedAt) necessity = "discretionary";
    if (r.setNecessity === null) necessity = safeNecessity(necessity);
    return { categoryId: r.setCategoryId, necessityLevel: necessity, confidence: 95, source: "USER_RULE", ruleId: r.id, explanation: `כלל אישי: "${r.pattern}"` };
  }

  // 3. בית עסק מוכר
  if (tx.normalizedMerchant) {
    const m = ctx.merchants.get(tx.normalizedMerchant);
    if (m?.categoryId) {
      const cat = ctx.categoriesById.get(m.categoryId);
      return { categoryId: m.categoryId, necessityLevel: safeNecessity(m.necessity ?? cat?.defaultNecessity), confidence: Math.min(70 + m.confirmations * 5, 92),
        source: "MERCHANT", explanation: "בית עסק מוכר (לפי סיווגים קודמים שלך)" };
    }
  }

  // הכנסות
  if (tx.amountMinor > 0 && (tx.transactionType === "INCOME" || tx.transactionType === "INTEREST")) {
    const key = /משכורת|שכר|salary/i.test(tx.originalDescription) ? "salary" : "other_income";
    const c = ctx.systemCategories.get(key);
    if (c) return { categoryId: c.id, necessityLevel: "essential", confidence: key === "salary" ? 85 : 50, source: "SYSTEM_RULE", explanation: "הכנסה" };
  }

  // 4. כללים מערכתיים
  const sysKey = matchSystemRule(tx.originalDescription);
  if (sysKey) {
    const c = ctx.systemCategories.get(sysKey);
    if (c) return { categoryId: c.id, necessityLevel: safeNecessity(c.defaultNecessity), confidence: 65, source: "SYSTEM_RULE", explanation: "כלל מערכתי לפי שם בית העסק" };
  }

  // 5. AI — רק בהסכמה מפורשת
  if (ctx.ai?.enabled) {
    const s = ctx.ai.suggest(tx);
    if (s) {
      const cat = ctx.categoriesById.get(s.categoryId);
      return { categoryId: s.categoryId, necessityLevel: safeNecessity(cat?.defaultNecessity), confidence: Math.min(s.confidence, 80), source: "AI", explanation: "הצעת AI" };
    }
  }

  // 6. דורש סיווג
  const u = ctx.systemCategories.get("uncategorized");
  return { categoryId: u?.id ?? null, necessityLevel: "unreviewed", confidence: 0, source: "NONE", explanation: "לא נמצא כלל מתאים" };
}

/** זיהוי סוג תנועה בסיסי לפי סימן, מקור ותיאור. */
export function inferTransactionType(tx: { amountMinor: number; originalDescription: string; isCard: boolean }, cardSettlementKeywords: string[]): TransactionType {
  const d = tx.originalDescription.toLowerCase();
  if (tx.isCard) return tx.amountMinor > 0 ? "REFUND" : "EXPENSE";
  if (tx.amountMinor < 0 && cardSettlementKeywords.some((k) => k && d.includes(k.toLowerCase()))) return "CARD_SETTLEMENT";
  if (/משכנתא|הלוואה|החזר הלוואה/.test(d)) return "LOAN_PAYMENT";
  if (/הפקדה לפיקדון|פיקדון|הפקדה לחיסכון|קופת גמל|קרן השתלמות/.test(d)) return "SAVINGS_DEPOSIT";
  if (/ני"ע|ניירות ערך|קניית מניות/.test(d)) return "INVESTMENT";
  if (/ריבית/.test(d) && tx.amountMinor > 0) return "INTEREST";
  if (/עמלת|עמלה|דמי ניהול/.test(d) && tx.amountMinor < 0) return "FEE";
  return tx.amountMinor >= 0 ? "INCOME" : "EXPENSE";
}
