/**
 * יצירת נתוני דמה פיקטיביים אך מציאותיים — דטרמיניסטית (PRNG עם seed).
 * כל השמות, המספרים והמוסדות פיקטיביים. הנתונים מסומנים כ"דמה" בכל מקום בממשק.
 */
import { addMonths, todayIL, type ISODate } from "@/lib/core/dates";
import type { ProviderAccount, ProviderCard, ProviderTransaction } from "./types";

export const MOCK_INSTITUTIONS = [
  { code: "mock-bank-a", nameHe: "בנק לדוגמה א' (דמה)", type: "BANK" as const, settlementKeywords: [] as string[] },
  { code: "mock-bank-b", nameHe: "בנק לדוגמה ב' (דמה)", type: "BANK" as const, settlementKeywords: [] as string[] },
  { code: "mock-card-x", nameHe: "קארדיט — חברת אשראי (דמה)", type: "CARD_ISSUER" as const, settlementKeywords: ["קארדיט"] },
  { code: "mock-card-y", nameHe: "פיננסכרט — חברת אשראי (דמה)", type: "CARD_ISSUER" as const, settlementKeywords: ["פיננסכרט"] },
];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface MockUniverse {
  banks: Record<string, { accounts: ProviderAccount[]; balances: Record<string, number>; txs: Record<string, ProviderTransaction[]> }>;
  cards: Record<string, { cards: ProviderCard[]; txs: Record<string, ProviderTransaction[]> }>;
  today: ISODate;
}

const day = (ym: string, d: number): ISODate => addMonths(`${ym}-01`, 0, d);

export function buildMockUniverse(today: ISODate = todayIL(), seed = 20261129): MockUniverse {
  const rnd = mulberry32(seed);
  const between = (a: number, b: number) => Math.round(a + rnd() * (b - a));
  const curYm = today.slice(0, 7);
  const months = [-4, -3, -2, -1, 0].map((k) => addMonths(`${curYm}-01`, k).slice(0, 7));
  const upToToday = (d: ISODate) => d <= today;

  const cardX: ProviderTransaction[] = [];
  const cardY: ProviderTransaction[] = [];
  let seq = 0;
  const id = (p: string) => `${p}-${String(++seq).padStart(5, "0")}`;
  const billX = (purchase: ISODate) => addMonths(`${purchase.slice(0, 7)}-01`, 1, 10);
  const billY = (purchase: ISODate) => addMonths(`${purchase.slice(0, 7)}-01`, 1, 2);
  // עסקאות מהיומיים האחרונים עדיין ממתינות לקליטה סופית
  const status = (d: ISODate): ProviderTransaction["status"] => (d > addDaysSafe(today, -3) ? "PENDING" : "POSTED");

  function addDaysSafe(d: ISODate, n: number): ISODate {
    const dt = new Date(`${d}T00:00:00Z`); dt.setUTCDate(dt.getUTCDate() + n); return dt.toISOString().slice(0, 10);
  }

  const push = (arr: ProviderTransaction[], prefix: string, bill: (d: ISODate) => ISODate, d: ISODate, amountMinor: number, description: string, extra: Partial<ProviderTransaction> = {}) => {
    if (!upToToday(d)) return;
    arr.push({ externalId: id(prefix), transactionDate: d, postingDate: d, billingDate: bill(d), amountMinor, currency: "ILS", description, status: status(d), ...extra });
  };

  for (const ym of months) {
    // כרטיס X — כרטיס משפחתי ראשי
    for (const d of [2, 9, 16, 23, 30]) push(cardX, "cx", billX, day(ym, d), -between(24000, 61000), rnd() > 0.5 ? "שופרסל דיל רעננה" : "רמי לוי שיווק השקמה");
    for (const d of [6, 20]) push(cardX, "cx", billX, day(ym, d), -between(26000, 36000), "פז ילו רעננה");
    push(cardX, "cx", billX, day(ym, 3), ym >= months[3]! ? -5990 : -5490, "NETFLIX.COM");
    push(cardX, "cx", billX, day(ym, 8), -2390, "SPOTIFY");
    for (let i = 0; i < 3; i++) push(cardX, "cx", billX, day(ym, between(1, 27)), -between(7900, 19000), "וולט WOLT");
    push(cardX, "cx", billX, day(ym, 14), -between(6000, 22000), "סופר-פארם רעננה");
    push(cardX, "cx", billX, day(ym, 25), -between(3500, 9000), "קפה ארומה רעננה");
    // כרטיס Y — כרטיס אישי
    push(cardY, "cy", billY, day(ym, 4), -19900, "מכון כושר אנרגיה");
    push(cardY, "cy", billY, day(ym, 7), -18000, "חוג כדורגל - עמותת ספורט עירונית");
    push(cardY, "cy", billY, day(ym, 12), -4990, "סלקום מובייל");
    for (const d of [5, 19]) push(cardY, "cy", billY, day(ym, d), -between(9000, 21000), "יוחננוף כפר סבא");
    push(cardY, "cy", billY, day(ym, 17), -between(25000, 33000), "סונול כפר סבא");
    push(cardY, "cy", billY, day(ym, 22), -between(4000, 12000), "מאפיית הכיכר");
  }

  // ביגוד + זיכוי חלקי
  const m2 = months[2]!, m3 = months[3]!, m1 = months[1]!;
  push(cardX, "cx", billX, day(m2, 11), -42000, "זארה קניון ערים");
  push(cardX, "cx", billX, day(m2, 18), 14000, "זארה קניון ערים", {});
  // עסקה במטבע זר
  push(cardX, "cx", billX, day(m3, 13), -17062, "AMAZON.COM AMZN.COM/BILL", { originalAmountMinor: -4599, originalCurrency: "USD", exchangeRate: "3.71" });
  // עסקה מבוטלת
  push(cardX, "cx", billX, day(m3, 15), -31000, "ריהוט גן אונליין", { status: "CANCELLED" });
  // חיוב כפול חשוד
  push(cardX, "cx", billX, day(m3, 8), -2390, "SPOTIFY");
  // עסקה חריגה
  push(cardY, "cy", billY, day(m1, 26), -210000, "יוחננוף כפר סבא");
  // עסקת תשלומים: 4,800 ₪ ב-6 תשלומים, נרכשה בחודש m2 — מופיעים רק תשלומים שכבר דווחו
  const planPurchase = day(m2, 9);
  for (let k = 1; k <= 6; k++) {
    const bd = addMonths(billX(planPurchase), k - 1, 10);
    if (bd > addMonths(billX(today), 0, 10)) break;
    cardX.push({ externalId: `cx-plan1-${k}`, transactionDate: planPurchase, postingDate: planPurchase, billingDate: bd, amountMinor: -80000, currency: "ILS",
      description: "מחסני חשמל - מקרר", status: "POSTED", installmentNumber: k, installmentCount: 6, installmentTotalMinor: 480000, installmentPlanRef: "plan1" });
  }

  const cycleSum = (arr: ProviderTransaction[], bd: ISODate) => -arr.filter((t) => t.billingDate === bd && t.status !== "CANCELLED").reduce((s, t) => s + t.amountMinor, 0);

  // בנק א' — חשבון משותף
  const bankA: ProviderTransaction[] = [];
  const bankB: ProviderTransaction[] = [];
  const pb = (arr: ProviderTransaction[], prefix: string, d: ISODate, amountMinor: number, description: string) => {
    if (!upToToday(d)) return;
    arr.push({ externalId: id(prefix), transactionDate: d, postingDate: d, amountMinor, currency: "ILS", description, status: "POSTED" });
  };
  for (const ym of months) {
    pb(bankA, "ba", day(ym, 1), -420000, "משכנתא - בנק לדוגמה א'");
    pb(bankA, "ba", day(ym, 1), -1290, "עמלת ניהול חשבון");
    pb(bankA, "ba", day(ym, 5), -9990, "הוט מובייל הוראת קבע");
    pb(bankA, "ba", day(ym, 10), 1485000, "משכורת - חברת תוכנה בע\"מ (דמה)");
    pb(bankA, "ba", day(ym, 12), -200000, "העברה לחשבון 5678");
    pb(bankA, "ba", day(ym, 15), -62000, "עיריית רעננה ארנונה");
    pb(bankA, "ba", day(ym, 20), -24500, "הראל ביטוח בריאות");
    const bx = day(ym, 10);
    const sx = cycleSum(cardX, bx);
    if (sx > 0) pb(bankA, "ba", bx, -sx, "קארדיט חיוב כרטיס 4580");
    if (Number(ym.slice(5)) % 2 === 1) pb(bankA, "ba", day(ym, 18), -between(38000, 52000), "חברת החשמל לישראל");
  }
  // בנק ב' — חשבון אישי
  for (const ym of months) {
    pb(bankB, "bb", day(ym, 1), 1120000, "משכורת - משרד החינוך (דמה)");
    pb(bankB, "bb", day(ym, 12), 200000, "העברה מחשבון 1234");
    pb(bankB, "bb", day(ym, 15), -100000, "הפקדה לפיקדון חודשי");
    pb(bankB, "bb", day(ym, 9), -between(20000, 40000), "משיכת מזומן כספומט");
    const by = day(ym, 2);
    const sy = cycleSum(cardY, by);
    // במחזור אחד נוספה עמלת כרטיס שלא מופיעה בפירוט — יידרש אישור ידני
    const extra = ym === months[2] ? 350 : 0;
    if (sy > 0) pb(bankB, "bb", by, -(sy + extra), "פיננסכרט חיוב חודשי");
  }

  const sum = (arr: ProviderTransaction[]) => arr.reduce((s, t) => s + t.amountMinor, 0);
  return {
    today,
    banks: {
      "mock-bank-a": { accounts: [{ externalId: "acc-a-1234", name: "עו\"ש משותף", accountType: "CHECKING", last4: "1234", currency: "ILS" }],
        balances: { "acc-a-1234": 1_800_000 + sum(bankA) }, txs: { "acc-a-1234": bankA } },
      "mock-bank-b": { accounts: [{ externalId: "acc-b-5678", name: "עו\"ש אישי", accountType: "CHECKING", last4: "5678", currency: "ILS" }],
        balances: { "acc-b-5678": 950_000 + sum(bankB) }, txs: { "acc-b-5678": bankB } },
    },
    cards: {
      "mock-card-x": { cards: [{ externalId: "card-x-4580", name: "ויזה משפחתית", last4: "4580", cardType: "CREDIT", network: "VISA", billingDay: 10, settlementAccountLast4: "1234" }], txs: { "card-x-4580": cardX } },
      "mock-card-y": { cards: [{ externalId: "card-y-9012", name: "מאסטרקארד אישי", last4: "9012", cardType: "CREDIT", network: "MASTERCARD", billingDay: 2, settlementAccountLast4: "5678" }], txs: { "card-y-9012": cardY } },
    },
  };
}
