/**
 * כל הכסף במערכת = מספר שלם של אגורות (minor units). אין float בחישובים.
 * המרות ממחרוזת/עשרוני מתבצעות דרך decimal.js בלבד.
 */
import Decimal from "decimal.js";

export const MAX_ABS_MINOR = 1_000_000_000; // 10,000,000 ₪ לעסקה בודדת

export function assertMinor(n: number): number {
  if (!Number.isSafeInteger(n)) throw new Error(`Amount must be an integer number of minor units, got ${n}`);
  return n;
}

/** "1,234.56" | "-12.3" | "₪ 45" → אגורות. זורק שגיאה על קלט לא תקין. */
export function parseMajorToMinor(input: string | number): number {
  const raw = typeof input === "number" ? String(input) : input;
  let s = raw.replace(/[₪\s,]/g, "").replace(/ILS|NIS|ש"ח|ש״ח/gi, "");
  let negative = false;
  // סוגריים = שלילי (פורמט חשבונאי), מינוס בסוף (פורמט בנקים ישראלי נפוץ)
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
  if (s.endsWith("-")) { negative = true; s = s.slice(0, -1); }
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) throw new Error(`Invalid amount: "${raw}"`);
  const d = new Decimal(s).mul(100);
  if (!d.isInteger()) {
    // יותר משתי ספרות אחרי הנקודה — מעגלים חצי-למעלה ומתעדים בבדיקות
    const r = d.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
    return finalize(r, negative);
  }
  return finalize(d, negative);
}

function finalize(d: Decimal, negative: boolean): number {
  const n = d.toNumber() * (negative ? -1 : 1);
  if (Math.abs(n) > MAX_ABS_MINOR) throw new Error("Amount out of range");
  return n === 0 ? 0 : n;
}

export function minorToDecimalString(minor: number): string {
  return new Decimal(assertMinor(minor)).div(100).toFixed(2);
}

const ilsFormatter = new Intl.NumberFormat("he-IL", { style: "currency", currency: "ILS", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ilsFormatterNoCents = new Intl.NumberFormat("he-IL", { style: "currency", currency: "ILS", maximumFractionDigits: 0 });

/** תצוגה בלבד. הפורמט עובר דרך Decimal כדי לא לאבד דיוק. */
export function formatMinor(minor: number | null | undefined, opts: { cents?: boolean; currency?: string } = {}): string {
  if (minor === null || minor === undefined) return "—";
  const value = new Decimal(minor).div(100).toNumber();
  if (opts.currency && opts.currency !== "ILS") {
    return new Intl.NumberFormat("he-IL", { style: "currency", currency: opts.currency }).format(value);
  }
  return (opts.cents === false ? ilsFormatterNoCents : ilsFormatter).format(value);
}

export function sumMinor(values: Iterable<number>): number {
  let total = 0;
  for (const v of values) total += assertMinor(v);
  return assertMinor(total);
}

/** הכפלה בשיעור עשרוני (למשל 1.15) עם עיגול בנקאי למניעת הטיה. */
export function mulRate(minor: number, rate: string | number): number {
  return new Decimal(minor).mul(rate).toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN).toNumber();
}

/** אחוז ניצול כמספר שלם בנקודות בסיס (10000 = 100%). */
export function ratioBps(part: number, whole: number): number | null {
  if (whole === 0) return null;
  return new Decimal(part).mul(10000).div(whole).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

/** חלוקת סכום לחלקים שלמים ללא אובדן אגורה (השארית מתחלקת לחלקים הראשונים). */
export function allocateEvenly(totalMinor: number, parts: number): number[] {
  if (parts <= 0) throw new Error("parts must be > 0");
  const sign = totalMinor < 0 ? -1 : 1;
  const abs = Math.abs(totalMinor);
  const base = Math.floor(abs / parts);
  let rem = abs - base * parts;
  return Array.from({ length: parts }, () => {
    const extra = rem > 0 ? 1 : 0;
    rem -= extra;
    return sign * (base + extra);
  });
}
