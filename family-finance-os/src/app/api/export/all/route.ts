import { db } from "@/lib/db";
import { apiAuth } from "@/lib/auth/api";
import { audit } from "@/lib/data/household";

export const dynamic = "force-dynamic";

/** ייצוא מלא של נתוני משק הבית (זכות לניוד מידע). ללא hash סיסמאות, סודות MFA או הפניות הסכמה מוצפנות. */
export async function GET() {
  const ctx = await apiAuth();
  if (!ctx) return new Response("Unauthorized", { status: 401 });
  if (ctx.role !== "OWNER" && ctx.role !== "ADMIN") return new Response("Forbidden", { status: 403 });
  const h = ctx.householdId;
  const [household, members, accounts, cards, connections, categories, rules, transactions, splits, budgets, recurring, loans, goals, forecast, alerts, matches, imports, auditLog] = await Promise.all([
    db.household.findUnique({ where: { id: h } }),
    db.householdMember.findMany({ where: { householdId: h }, select: { id: true, displayName: true, role: true, createdAt: true } }),
    db.financialAccount.findMany({ where: { householdId: h } }),
    db.paymentCard.findMany({ where: { householdId: h } }),
    db.financialConnection.findMany({ where: { householdId: h }, select: { id: true, institutionId: true, providerType: true, status: true, displayName: true, lastSyncAt: true, lastSuccessAt: true, lastError: true } }),
    db.category.findMany({ where: { householdId: h } }),
    db.classificationRule.findMany({ where: { householdId: h } }),
    db.transaction.findMany({ where: { householdId: h } }),
    db.transactionSplit.findMany({ where: { transaction: { householdId: h } } }),
    db.monthlyBudget.findMany({ where: { householdId: h }, include: { allocations: true } }),
    db.recurringPayment.findMany({ where: { householdId: h } }),
    db.loan.findMany({ where: { householdId: h }, include: { payments: true } }),
    db.savingsGoal.findMany({ where: { householdId: h } }),
    db.forecastEntry.findMany({ where: { householdId: h } }),
    db.alert.findMany({ where: { householdId: h } }),
    db.transactionMatch.findMany({ where: { householdId: h } }),
    db.importBatch.findMany({ where: { householdId: h } }),
    db.auditLog.findMany({ where: { householdId: h } }),
  ]);
  await audit(db, { householdId: h, userId: ctx.userId, action: "export.all", entityType: "Household", entityId: h });
  const body = JSON.stringify({ exportedAt: new Date().toISOString(), amountsAreMinorUnits: "ILS agorot (1/100)", household, members, accounts, cards, connections, categories, rules, transactions, splits, budgets, recurring, loans, goals, forecast, alerts, matches, imports, auditLog }, null, 2);
  return new Response(body, { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="family-finance-export-${new Date().toISOString().slice(0, 10)}.json"`, "Cache-Control": "no-store" } });
}
