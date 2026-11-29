import type { Db } from "@/lib/db";
import { MOCK_INSTITUTIONS } from "@/lib/providers/mock-data";

/** מוסדות אמיתיים רשומים לצורך שיוך ידני/CSV בלבד — אין מולם חיבור פעיל. */
export const REAL_INSTITUTIONS = [
  { code: "il-leumi", nameHe: "בנק לאומי", type: "BANK" as const, settlementKeywords: [] },
  { code: "il-hapoalim", nameHe: "בנק הפועלים", type: "BANK" as const, settlementKeywords: [] },
  { code: "il-discount", nameHe: "בנק דיסקונט", type: "BANK" as const, settlementKeywords: [] },
  { code: "il-mizrahi", nameHe: "בנק מזרחי טפחות", type: "BANK" as const, settlementKeywords: [] },
  { code: "il-fibi", nameHe: "הבנק הבינלאומי", type: "BANK" as const, settlementKeywords: [] },
  { code: "il-isracard", nameHe: "ישראכרט", type: "CARD_ISSUER" as const, settlementKeywords: ["ישראכרט", "isracard"] },
  { code: "il-cal", nameHe: "כאל", type: "CARD_ISSUER" as const, settlementKeywords: ["כאל", "כרטיסי אשראי לישראל", "cal "] },
  { code: "il-max", nameHe: "מקס", type: "CARD_ISSUER" as const, settlementKeywords: ["מקס איט", "max it", "לאומי קארד"] },
  { code: "il-amex", nameHe: "אמריקן אקספרס", type: "CARD_ISSUER" as const, settlementKeywords: ["אמריקן אקספרס", "american express", "אמקס"] },
  { code: "other", nameHe: "אחר", type: "OTHER" as const, settlementKeywords: [] },
];

export async function ensureInstitutions(db: Db) {
  for (const i of [...MOCK_INSTITUTIONS.map((m) => ({ ...m, isDemo: true })), ...REAL_INSTITUTIONS.map((r) => ({ ...r, isDemo: false }))]) {
    await db.financialInstitution.upsert({ where: { code: i.code }, update: { nameHe: i.nameHe, settlementKeywords: i.settlementKeywords, isDemo: i.isDemo },
      create: { code: i.code, nameHe: i.nameHe, type: i.type, settlementKeywords: i.settlementKeywords, isDemo: i.isDemo } });
  }
}
