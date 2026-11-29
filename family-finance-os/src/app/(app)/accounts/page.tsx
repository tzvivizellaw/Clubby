import { requireAuth } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTimeHe, todayIL, toISODate } from "@/lib/core/dates";
import { CONN_STATUS_LABEL, OWNERSHIP_LABEL } from "@/lib/labels";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/money";
import { SyncButton } from "@/components/app/sync-button";
import { AccountForms, OwnershipEditor } from "@/components/app/account-forms";
import { ActionButton } from "@/components/app/action-button";
import { disconnectAction } from "@/app/(app)/actions";

export const dynamic = "force-dynamic";

export default async function AccountsPage() {
  const ctx = await requireAuth();
  const today = todayIL();
  const [accounts, cards, conns, institutions, members, pendingByCard] = await Promise.all([
    db.financialAccount.findMany({ where: { householdId: ctx.householdId }, include: { institution: true, connection: true, owner: true }, orderBy: { createdAt: "asc" } }),
    db.paymentCard.findMany({ where: { householdId: ctx.householdId }, include: { institution: true, connection: true, holder: true, settlementAccount: true }, orderBy: { createdAt: "asc" } }),
    db.financialConnection.findMany({ where: { householdId: ctx.householdId }, include: { institution: true, syncJobs: { orderBy: { createdAt: "desc" }, take: 1 } } }),
    db.financialInstitution.findMany({ orderBy: [{ isDemo: "asc" }, { nameHe: "asc" }] }),
    db.householdMember.findMany({ where: { householdId: ctx.householdId } }),
    db.transaction.groupBy({ by: ["cardId"], where: { householdId: ctx.householdId, cardId: { not: null }, transactionStatus: { not: "CANCELLED" }, OR: [{ billingDate: null }, { billingDate: { gt: new Date(`${today}T00:00:00Z`) } }] }, _sum: { amountMinor: true } }),
  ]);
  const cardsByAccount = new Map<string, number>();
  for (const c of cards) if (c.settlementAccountId) {
    const p = pendingByCard.find((x) => x.cardId === c.id)?._sum.amountMinor ?? 0;
    cardsByAccount.set(c.settlementAccountId, (cardsByAccount.get(c.settlementAccountId) ?? 0) - p);
  }
  const statusVariant = (s: string) => (s === "ACTIVE" ? "success" : s === "DEMO" ? "warning" : s === "NOT_CONNECTED" || s === "DISCONNECTED" ? "outline" : "destructive") as "success" | "warning" | "outline" | "destructive";
  const isAdmin = ctx.role === "OWNER" || ctx.role === "ADMIN";
  const memberOpts = members.map((m) => ({ id: m.id, name: m.displayName }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h1 className="text-xl font-bold sm:text-2xl">חשבונות וכרטיסים</h1><p className="text-xs text-muted-foreground">כל חשבון וכרטיס בנפרד, עם מקור הנתון ומועד העדכון</p></div>
        <SyncButton />
      </div>

      <h2 className="text-sm font-semibold text-muted-foreground">חשבונות בנק</h2>
      <div className="grid gap-3 md:grid-cols-2">
        {accounts.map((a) => (
          <Card key={a.id}>
            <CardHeader className="flex-row items-start justify-between gap-2">
              <div><CardTitle>{a.name}{a.last4 ? <span className="num mr-1 text-sm text-muted-foreground">·{a.last4}</span> : null}</CardTitle><CardDescription>{a.institution.nameHe}</CardDescription></div>
              <Badge variant={statusVariant(a.connection?.status ?? "NOT_CONNECTED")}>{a.connection ? CONN_STATUS_LABEL[a.connection.status] : "ידני / CSV"}</Badge>
            </CardHeader>
            <CardContent className="space-y-1.5 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">יתרה</span><Money minor={a.balanceMinor} className="text-lg font-bold" /></div>
              <div className="flex justify-between"><span className="text-muted-foreground">חיובי כרטיסים צפויים</span><Money minor={cardsByAccount.get(a.id) ?? 0} /></div>
              <div className="flex justify-between"><span className="text-muted-foreground">בעלות</span><span>{OWNERSHIP_LABEL[a.ownership]}{a.owner ? ` · ${a.owner.displayName}` : ""}</span></div>
              <div className="flex justify-between text-xs text-muted-foreground"><span>עדכון יתרה</span><span>{a.balanceAsOf ? formatDateTimeHe(a.balanceAsOf) : "לא ידוע"}{a.balanceSource ? ` · ${a.balanceSource === "MOCK" ? "דמה" : a.balanceSource === "MANUAL" ? "הוזן ידנית" : a.balanceSource}` : ""}</span></div>
              {a.connection?.lastError ? <p className="rounded bg-red-50 p-2 text-xs text-red-700">שגיאת חיבור: {a.connection.lastError}</p> : null}
              {isAdmin ? <OwnershipEditor kind="account" id={a.id} ownership={a.ownership} ownerMemberId={a.ownerMemberId} members={memberOpts} manualBalance={!a.connectionId} /> : null}
            </CardContent>
          </Card>
        ))}
        {accounts.length === 0 ? <p className="text-sm text-muted-foreground">אין חשבונות. הוסיפו חשבון ידני למטה (ליבוא CSV).</p> : null}
      </div>

      <h2 className="text-sm font-semibold text-muted-foreground">כרטיסי אשראי</h2>
      <div className="grid gap-3 md:grid-cols-2">
        {cards.map((c) => {
          const upcoming = -(pendingByCard.find((x) => x.cardId === c.id)?._sum.amountMinor ?? 0);
          return (
            <Card key={c.id}>
              <CardHeader className="flex-row items-start justify-between gap-2">
                <div><CardTitle>{c.name}{c.last4 ? <span className="num mr-1 text-sm text-muted-foreground">·{c.last4}</span> : null}</CardTitle><CardDescription>{c.institution.nameHe}{c.network ? ` · ${c.network}` : ""}</CardDescription></div>
                <Badge variant={statusVariant(c.connection?.status ?? "NOT_CONNECTED")}>{c.connection ? CONN_STATUS_LABEL[c.connection.status] : "ידני / CSV"}</Badge>
              </CardHeader>
              <CardContent className="space-y-1.5 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">חיובים צפויים (טרם חויבו בבנק)</span><Money minor={upcoming} className="font-bold" /></div>
                <div className="flex justify-between"><span className="text-muted-foreground">יום חיוב</span><span>{c.billingDay ?? "לא ידוע"}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">חשבון לחיוב</span><span>{c.settlementAccount ? `${c.settlementAccount.name} ·${c.settlementAccount.last4 ?? ""}` : "לא הוגדר"}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">מחזיק/ה</span><span>{c.holder?.displayName ?? "—"}</span></div>
                {c.connection?.lastError ? <p className="rounded bg-red-50 p-2 text-xs text-red-700">שגיאת חיבור: {c.connection.lastError}</p> : null}
                {isAdmin ? <OwnershipEditor kind="card" id={c.id} ownerMemberId={c.holderMemberId} members={memberOpts} /> : null}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader><CardTitle>חיבורים</CardTitle><CardDescription>סנכרון לקריאה בלבד. לא נשמרות סיסמאות בנק או פרטי כרטיס מלאים.</CardDescription></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground"><tr className="[&>th]:py-1.5 [&>th]:text-right"><th>מוסד</th><th>סטטוס</th><th>סנכרון אחרון</th><th>הצלחה אחרונה</th><th>שגיאה</th><th /></tr></thead>
            <tbody>
              {conns.map((c) => {
                const stale = c.lastSuccessAt && toISODate(c.lastSuccessAt) < today ? "לא עודכן היום" : null;
                return (
                  <tr key={c.id} className="border-t [&>td]:py-2">
                    <td>{c.displayName}</td>
                    <td><Badge variant={statusVariant(c.status)}>{CONN_STATUS_LABEL[c.status]}</Badge></td>
                    <td className="text-xs">{formatDateTimeHe(c.lastSyncAt)}</td>
                    <td className="text-xs">{formatDateTimeHe(c.lastSuccessAt)}{stale ? <span className="mr-1 text-amber-600">({stale})</span> : null}</td>
                    <td className="max-w-[220px] truncate text-xs text-red-600" title={c.lastError ?? ""}>{c.lastError ?? ""}</td>
                    <td>{isAdmin && c.status !== "DISCONNECTED" ? <ActionButton size="sm" variant="ghost" action={disconnectAction.bind(null, c.id)} confirm="לנתק את החיבור? הנתונים שכבר נקלטו יישמרו.">ניתוק</ActionButton> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {conns.length === 0 ? <p className="py-3 text-sm text-muted-foreground">אין חיבורים פעילים.</p> : null}
          <p className="mt-3 rounded-md bg-secondary p-3 text-xs text-muted-foreground">
            חיבור בנקאות פתוחה אמיתי טרם הוגדר: נדרשת בחירת ספק מידע פיננסי מורשה בישראל, בדיקת רישוי, כיסוי, תנאי שימוש ועלויות — ואישורכם. עד אז ניתן לייבא קובצי CSV מהבנק ומחברות האשראי.
          </p>
        </CardContent>
      </Card>

      {isAdmin ? <AccountForms institutions={institutions.filter((i) => !i.isDemo).map((i) => ({ id: i.id, name: i.nameHe, type: i.type }))} accounts={accounts.map((a) => ({ id: a.id, name: `${a.name}${a.last4 ? ` ·${a.last4}` : ""}` }))} members={memberOpts} /> : null}
    </div>
  );
}
