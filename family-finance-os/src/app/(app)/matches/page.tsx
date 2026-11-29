import Link from "next/link";
import { requireAuth } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateHe } from "@/lib/core/dates";
import { MATCH_STATUS_LABEL, MATCH_TYPE_LABEL } from "@/lib/labels";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/money";
import { ActionButton } from "@/components/app/action-button";
import { decideMatchAction } from "@/app/(app)/actions";

export const dynamic = "force-dynamic";

export default async function MatchesPage() {
  const ctx = await requireAuth();
  const matches = await db.transactionMatch.findMany({ where: { householdId: ctx.householdId }, include: { primary: { include: { account: true } }, counterpart: { include: { account: true } }, card: true }, orderBy: [{ status: "asc" }, { createdAt: "desc" }] });
  const pending = matches.filter((m) => m.status === "SUGGESTED");
  const done = matches.filter((m) => m.status !== "SUGGESTED");
  const canEdit = ctx.role !== "VIEWER";

  const MatchCard = ({ m }: { m: (typeof matches)[number] }) => (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-2">
        <div><CardTitle className="text-sm">{MATCH_TYPE_LABEL[m.type]}</CardTitle><CardDescription>ציון התאמה {m.score}/100</CardDescription></div>
        <Badge variant={m.status === "SUGGESTED" ? "warning" : m.status === "REJECTED" ? "outline" : "success"}>{MATCH_STATUS_LABEL[m.status]}</Badge>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <Link href={`/transactions/${m.primary.id}`} className="flex justify-between rounded-md bg-secondary/60 p-2 hover:bg-secondary">
          <span>{m.primary.originalDescription}<span className="block text-xs text-muted-foreground">{formatDateHe(m.primary.transactionDate)} · {m.primary.account?.name ?? ""}</span></span><Money minor={m.primary.amountMinor} />
        </Link>
        {m.type === "CARD_SETTLEMENT" ? (
          <Link href={`/transactions?source=card:${m.cardId}&type=`} className="flex justify-between rounded-md bg-secondary/60 p-2 hover:bg-secondary">
            <span>פירוט {m.card?.name} ·{m.card?.last4}<span className="block text-xs text-muted-foreground">מחזור חיוב {formatDateHe(m.billingDate)}</span></span><Money minor={m.expectedTotalMinor === null ? null : -m.expectedTotalMinor} />
          </Link>
        ) : m.counterpart ? (
          <Link href={`/transactions/${m.counterpart.id}`} className="flex justify-between rounded-md bg-secondary/60 p-2 hover:bg-secondary">
            <span>{m.counterpart.originalDescription}<span className="block text-xs text-muted-foreground">{formatDateHe(m.counterpart.transactionDate)} · {m.counterpart.account?.name ?? ""}</span></span><Money minor={m.counterpart.amountMinor} />
          </Link>
        ) : null}
        {m.differenceMinor ? <p className="text-xs text-amber-700">הפרש: <Money minor={m.differenceMinor} /> (למשל עמלת כרטיס או עסקה שלא הופיעה בפירוט)</p> : null}
        <ul className="list-disc pr-4 text-xs text-muted-foreground">{(m.reasons as string[]).map((r) => <li key={r}>{r}</li>)}</ul>
        {canEdit && m.status === "SUGGESTED" ? (
          <div className="flex gap-2 pt-1">
            <ActionButton size="sm" action={decideMatchAction.bind(null, m.id, "CONFIRM")}>{m.type === "DUPLICATE" ? "כן, כפילות — להחריג" : "אישור התאמה"}</ActionButton>
            <ActionButton size="sm" variant="outline" action={decideMatchAction.bind(null, m.id, "REJECT")}>דחייה</ActionButton>
          </div>
        ) : null}
        {canEdit && m.status === "AUTO_CONFIRMED" && m.type === "INTERNAL_TRANSFER" ? <ActionButton size="sm" variant="ghost" action={decideMatchAction.bind(null, m.id, "REJECT")} confirm="לבטל את ההתאמה? שתי התנועות ייספרו כהכנסה/הוצאה.">זו לא העברה פנימית</ActionButton> : null}
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-4">
      <div><h1 className="text-xl font-bold sm:text-2xl">התאמות ומניעת כפילויות</h1><p className="text-xs text-muted-foreground">רכישה בכרטיס נספרת כהוצאה במועד הרכישה. חיוב חברת האשראי בבנק מותאם לפירוט ואינו נספר שוב. התאמה לא ודאית ממתינה לאישורכם.</p></div>
      <h2 className="text-sm font-semibold">ממתינות לאישור ({pending.length})</h2>
      <div className="grid gap-3 md:grid-cols-2">{pending.map((m) => <MatchCard key={m.id} m={m} />)}</div>
      {pending.length === 0 ? <p className="text-sm text-muted-foreground">אין התאמות שממתינות לאישור.</p> : null}
      <details><summary className="cursor-pointer text-sm font-semibold">התאמות שאושרו / נדחו ({done.length})</summary>
        <div className="mt-3 grid gap-3 md:grid-cols-2">{done.map((m) => <MatchCard key={m.id} m={m} />)}</div>
      </details>
    </div>
  );
}
