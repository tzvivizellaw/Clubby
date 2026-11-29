/** יצירת משק בית דמה מלא — נתונים פיקטיביים בלבד, מסומן isDemo. */
import type { Db } from "@/lib/db";
import { addMonths, fromISODate, monthRange, todayIL, type ISODate } from "@/lib/core/dates";
import { encrypt } from "@/lib/core/crypto";
import { MockProvider } from "@/lib/providers/mock-provider";
import { runSync } from "@/lib/sync/sync-service";
import { runAnalysis } from "@/lib/sync/analysis";
import { hashPassword } from "@/lib/auth/password";
import { createHousehold } from "./household";
import { ensureInstitutions } from "./institutions";

export const DEMO_EMAIL = "demo@family-finance.local";
export const DEMO_PASSWORD = "Demo-Password-2026";

const PLAN: Record<string, number> = {
  groceries: 450000, fuel: 140000, restaurants: 90000, health: 60000, subscriptions: 15000, clothing: 60000, education: 40000,
  housing: 120000, telecom: 20000, insurance: 30000, entertainment: 40000, online_shopping: 30000, cash: 60000, public_transport: 10000, home_goods: 30000,
};

export async function createDemoHousehold(db: Db, opts: { email?: string; today?: ISODate } = {}) {
  const today = opts.today ?? todayIL();
  await ensureInstitutions(db);
  const email = opts.email ?? DEMO_EMAIL;
  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    const mem = await db.householdMember.findFirst({ where: { userId: existing.id } });
    if (mem) await db.household.delete({ where: { id: mem.householdId } });
    await db.user.delete({ where: { id: existing.id } });
  }
  const user = await db.user.create({ data: { email, passwordHash: await hashPassword(DEMO_PASSWORD), displayName: "דני (דמה)" } });
  const h = await createHousehold(db, { name: "משק בית לדוגמה (נתוני דמה)", ownerUserId: user.id, ownerName: "דני (דמה)", isDemo: true });
  const owner = await db.householdMember.findFirstOrThrow({ where: { householdId: h.id, userId: user.id } });
  const partner = await db.householdMember.create({ data: { householdId: h.id, displayName: "נועה (דמה)", role: "MEMBER" } });
  await db.householdMember.create({ data: { householdId: h.id, displayName: "איתי (דמה)", role: "VIEWER" } });

  const insts = await db.financialInstitution.findMany({ where: { isDemo: true } });
  const provider = new MockProvider({ today });
  const order = ["mock-bank-a", "mock-bank-b", "mock-card-x", "mock-card-y"];
  for (const code of order) {
    const inst = insts.find((i) => i.code === code)!;
    const c = await provider.connect();
    const conn = await db.financialConnection.create({ data: { householdId: h.id, institutionId: inst.id, providerType: "MOCK", status: "DEMO", displayName: inst.nameHe, consentRefEnc: c.consentRef ? encrypt(c.consentRef) : null } });
    await runSync(db, h.id, conn.id, { provider, idempotencyKey: `seed:${conn.id}`, skipAnalysis: true });
  }

  // בעלות על חשבונות וכרטיסים
  const accounts = await db.financialAccount.findMany({ where: { householdId: h.id } });
  for (const a of accounts) await db.financialAccount.update({ where: { id: a.id }, data: a.last4 === "1234" ? { ownership: "JOINT" } : { ownership: "PERSONAL", ownerMemberId: partner.id } });
  const cards = await db.paymentCard.findMany({ where: { householdId: h.id } });
  for (const c of cards) {
    const holder = c.last4 === "9012" ? partner.id : owner.id;
    await db.paymentCard.update({ where: { id: c.id }, data: { holderMemberId: holder } });
    await db.transaction.updateMany({ where: { cardId: c.id }, data: { memberId: holder } });
  }

  // תקציבים לחודש הנוכחי ולשלושה קודמים
  const cats = await db.category.findMany({ where: { householdId: h.id } });
  for (let k = -3; k <= 0; k++) {
    const d = addMonths(`${today.slice(0, 7)}-01`, k);
    const [y, m] = d.split("-").map(Number) as [number, number];
    const { start, end } = monthRange(y, m);
    await db.monthlyBudget.create({ data: {
      householdId: h.id, name: `תקציב ${m}/${y}`, periodType: "MONTHLY", year: y, month: m, startDate: fromISODate(start), endDate: fromISODate(end), minSavingsMinor: 150000,
      allocations: { create: Object.entries(PLAN).map(([key, planned]) => ({ categoryId: cats.find((c) => c.systemKey === key)!.id, plannedMinor: planned, rollover: key === "groceries" })) },
    } });
  }
  const [cy] = today.split("-").map(Number) as [number];
  await db.monthlyBudget.create({ data: { householdId: h.id, name: `תקציב שנתי ${cy} — חופשה`, periodType: "YEARLY", year: cy, startDate: fromISODate(`${cy}-01-01`), endDate: fromISODate(`${cy}-12-31`),
    allocations: { create: [{ categoryId: cats.find((c) => c.systemKey === "entertainment")!.id, plannedMinor: 800000 }] } } });

  const accA = accounts.find((a) => a.last4 === "1234")!;
  const accB = accounts.find((a) => a.last4 === "5678")!;
  await db.loan.create({ data: { householdId: h.id, name: "משכנתא (דמה)", lender: "בנק לדוגמה א' (דמה)", loanType: "MORTGAGE", principalMinor: 90_000_000, outstandingMinor: 71_250_000, annualRate: "4.10", monthlyPaymentMinor: 420000, paymentDay: 1, startDate: fromISODate("2019-06-01"), endDate: fromISODate("2044-06-01"), accountId: accA.id } });
  await db.savingsGoal.create({ data: { householdId: h.id, name: "קרן חירום", targetMinor: 6_000_000, currentMinor: 2_150_000, targetDate: fromISODate(addMonths(today, 18)), accountId: accB.id } });
  await db.savingsGoal.create({ data: { householdId: h.id, name: "חיסכון לילדים", targetMinor: 2_000_000, currentMinor: 480_000 } });
  await db.forecastEntry.create({ data: { householdId: h.id, accountId: accA.id, date: fromISODate(addMonths(today, 1, 25)), amountMinor: -350000, description: "ביטוח רכב שנתי (מתוכנן)", kind: "KNOWN_COMMITMENT" } });

  await runAnalysis(db, h.id);
  return { user, household: h };
}
