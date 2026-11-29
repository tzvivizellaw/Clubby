import type { Db } from "@/lib/db";
import { formatMinor } from "@/lib/core/money";
import { addDays } from "@/lib/core/dates";
import { budgetAlerts, lowBalanceAlert, unusualChargeAlerts, type AlertCandidate } from "@/lib/engines/alerts";
import { computeForecast, loadLedger, monthBudget } from "./finance";

export async function persistAlerts(db: Db, householdId: string, alerts: AlertCandidate[]) {
  if (!alerts.length) return 0;
  const r = await db.alert.createMany({ data: alerts.map((a) => ({ householdId, ...a })), skipDuplicates: true });
  return r.count;
}

export async function refreshAlerts(db: Db, householdId: string, today: string) {
  const ledger = await loadLedger(db, householdId);
  const [y, m] = today.split("-").map(Number) as [number, number];
  const period = today.slice(0, 7);
  const out: AlertCandidate[] = [];

  const { summary, budget } = await monthBudget(db, householdId, ledger, y, m, today);
  if (summary && budget) {
    const names = new Map(budget.allocations.map((a) => [a.categoryId, a.category.name]));
    out.push(...budgetAlerts(period, summary.categories.map((c) => ({ ...c, categoryName: names.get(c.categoryId) ?? "" }))));
  }

  // חיובים חריגים — נבדקים מול כל ההיסטוריה, מתריעים רק על 60 הימים האחרונים
  const since = addDays(today, -60);
  const recentIds = new Set(ledger.txs.filter((t) => t.transactionDate >= since).map((t) => t.id));
  out.push(...unusualChargeAlerts(ledger.txs.filter((t) => t.transactionStatus !== "CANCELLED" && t.transactionType === "EXPENSE")).filter((a) => a.entityId && recentIds.has(a.entityId)));

  const household = ledger.household;
  const fc = await computeForecast(db, householdId, ledger, today);
  out.push(...lowBalanceAlert(fc.minBase, household.lowBalanceThresholdMinor));

  const unclassified = ledger.rows.filter((r) => r.classificationSource === "NONE" && r.isBudgetRelevant && r.transactionStatus !== "CANCELLED").length;
  if (unclassified > 0) out.push({ type: "UNCLASSIFIED", severity: "INFO", title: `${unclassified} עסקאות דורשות סיווג`, body: "סווגו אותן כדי שהתקציב והדוחות יהיו מדויקים.", dedupeKey: `unclassified:${period}:${unclassified}` });

  const suggested = await db.transactionMatch.findMany({ where: { householdId, status: "SUGGESTED", type: { in: ["CARD_SETTLEMENT", "INTERNAL_TRANSFER"] } } });
  for (const s of suggested) out.push({ type: "MATCH_REVIEW", severity: "INFO", title: s.type === "CARD_SETTLEMENT" ? "התאמת חיוב כרטיס ממתינה לאישור" : "העברה פנימית ממתינה לאישור",
    body: s.differenceMinor ? `הפרש של ${formatMinor(s.differenceMinor)} בין חיוב הבנק לפירוט הכרטיס.` : "יש לאשר או לדחות את ההתאמה.", dedupeKey: `match:${s.id}`, entityType: "TransactionMatch", entityId: s.id });

  // חיוב כרטיס בבנק ללא פירוט עסקאות — סיכון לאובדן הוצאות
  const matchedIds = new Set((await db.transactionMatch.findMany({ where: { householdId, type: "CARD_SETTLEMENT", status: { not: "REJECTED" } }, select: { primaryTransactionId: true } })).map((x) => x.primaryTransactionId));
  for (const t of ledger.txs.filter((x) => x.transactionType === "CARD_SETTLEMENT" && !matchedIds.has(x.id))) {
    out.push({ type: "UNMATCHED_SETTLEMENT", severity: "WARNING", title: "חיוב כרטיס ללא פירוט עסקאות", body: `${t.originalDescription} — ${formatMinor(-t.amountMinor)}. חברו את הכרטיס או ייבאו את פירוט החיובים כדי שההוצאות ייספרו בתקציב.`, dedupeKey: `unmatched-settlement:${t.id}`, entityType: "Transaction", entityId: t.id });
  }
  return persistAlerts(db, householdId, out);
}
