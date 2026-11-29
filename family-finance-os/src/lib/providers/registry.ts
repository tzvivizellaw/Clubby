import { toISODate, todayIL, type ISODate } from "@/lib/core/dates";
import { MockProvider } from "./mock-provider";
import type { FinancialDataProvider, ProviderSourceType } from "./types";

/**
 * רישום ספקים. ספק בנקאות פתוחה אמיתי לא מוגדר — יתווסף רק לאחר בחירת ספק מורשה ואישור המשתמש.
 * ספק הדמה מעוגן לתאריך יצירת החיבור, כך שסנכרון חוזר מחזיר בדיוק את אותם נתונים (ובודק idempotency).
 */
export function getProvider(type: ProviderSourceType, opts: { anchorDate?: Date | ISODate } = {}): FinancialDataProvider {
  switch (type) {
    case "MOCK": {
      const a = opts.anchorDate;
      const today = a ? (typeof a === "string" ? a : todayIL(a)) : todayIL();
      return new MockProvider({ today });
    }
    case "OPEN_BANKING":
      throw new Error("לא הוגדר ספק בנקאות פתוחה. נדרשים בחירת ספק מורשה, הסכם ואישור המשתמש.");
    default:
      throw new Error(`Provider ${type} does not support scheduled sync`);
  }
}
export { toISODate };
