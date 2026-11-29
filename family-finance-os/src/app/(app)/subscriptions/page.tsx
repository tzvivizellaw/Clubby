import { requireAuth } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateHe, todayIL, toISODate } from "@/lib/core/dates";
import { monthlyEquivalentMinor, yearlyEquivalentMinor } from "@/lib/engines/recurring";
import { FREQ_LABEL } from "@/lib/labels";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/money";
import { ActionButton } from "@/components/app/action-button";
import { recurringStatusAction } from "@/app/(app)/actions";
import { LoanForm, SavingsGoalForm, GoalUpdate } from "@/components/app/commitment-forms";
import { Progress } from "@/components/ui/progress";

export const dynamic = "force-dynamic";

export default async function SubscriptionsPage() {
  const ctx = await requireAuth();
  const today = todayIL();
  const [recurring, dupMatches, loans, goals] = await Promise.all([
    db.recurringPayment.findMany({ where: { householdId: ctx.householdId }, include: { category: true }, orderBy: { expectedAmountMinor: "desc" } }),
    db.transactionMatch.findMany({ where: { householdId: ctx.householdId, type: "DUPLICATE", status: "SUGGESTED" }, include: { primary: true } }),
    db.loan.findMany({ where: { householdId: ctx.householdId } }),
    db.savingsGoal.findMany({ where: { householdId: ctx.householdId } }),
  ]);
  const expenses = recurring.filter((r) => r.direction < 0 && r.status !== "DISMISSED");
  const income = recurring.filter((r) => r.direction > 0 && r.status !== "DISMISSED");
  const monthly = expenses.reduce((s, r) => s + monthlyEquivalentMinor(r.expectedAmountMinor, r.frequency), 0);
  const yearly = expenses.reduce((s, r) => s + yearlyEquivalentMinor(r.expectedAmountMinor, r.frequency), 0);
  const increased = expenses.filter((r) => r.previousAmountMinor !== null && r.lastAmountMinor > r.previousAmountMinor && (r.lastAmountMinor - r.previousAmountMinor) / r.previousAmountMinor > 0.02);
  const canEdit = ctx.role !== "VIEWER";

  return (
    <div className="space-y-4">
      <div><h1 className="text-xl font-bold sm:text-2xl">מנויים והתחייבויות</h1><p className="text-xs text-muted-foreground">זוהו אוטומטית לפי בית עסק, תדירות, סכום וטווחי תאריכים. אשרו או בטלו זיהוי — מאושרים נכנסים לתחזית כהתחייבות ידועה.</p></div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card className="p-4"><div className="text-xs text-muted-foreground">חיובים חוזרים פעילים</div><div className="text-xl font-bold">{expenses.length}</div></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">עלות חודשית</div><Money minor={monthly} cents={false} className="text-xl font-bold" /></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">עלות שנתית</div><Money minor={yearly} cents={false} className="text-xl font-bold" /></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">התייקרו</div><div className="text-xl font-bold text-amber-600">{increased.length}</div></Card>
      </div>

      {dupMatches.length ? (
        <Card className="border-amber-200"><CardHeader><CardTitle>חיובים כפולים אפשריים</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">
          {dupMatches.map((d) => <div key={d.id}>{d.primary.originalDescription} · <Money minor={d.primary.amountMinor} /> · {formatDateHe(d.primary.transactionDate)} — <a className="text-primary underline" href="/matches">לבדיקה</a></div>)}
        </CardContent></Card>
      ) : null}

      <Card>
        <CardHeader><CardTitle>חיובים חוזרים</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground"><tr className="[&>th]:py-1.5 [&>th]:text-right"><th>בית עסק</th><th>תדירות</th><th>סכום</th><th>חודשי</th><th>שנתי</th><th>חיוב אחרון</th><th>חידוש צפוי</th><th>ביטחון</th><th>סטטוס</th><th /></tr></thead>
            <tbody>
              {recurring.filter((r) => r.direction < 0).map((r) => {
                const up = increased.includes(r);
                const overdue = toISODate(r.nextExpectedDate) < today;
                return (
                  <tr key={r.id} className={`border-t [&>td]:py-2 ${r.status === "DISMISSED" ? "opacity-50" : ""}`}>
                    <td className="font-medium">{r.merchantName}<div className="text-[11px] font-normal text-muted-foreground">{r.category?.name ?? ""}</div></td>
                    <td>{FREQ_LABEL[r.frequency]}</td>
                    <td><Money minor={r.expectedAmountMinor} />{up ? <div className="text-[11px] text-amber-600">היה <Money minor={r.previousAmountMinor} /></div> : null}</td>
                    <td><Money minor={monthlyEquivalentMinor(r.expectedAmountMinor, r.frequency)} cents={false} /></td>
                    <td><Money minor={yearlyEquivalentMinor(r.expectedAmountMinor, r.frequency)} cents={false} /></td>
                    <td className="whitespace-nowrap">{formatDateHe(r.lastChargeDate)}</td>
                    <td className="whitespace-nowrap">{formatDateHe(r.nextExpectedDate)}{overdue ? <div className="text-[11px] text-amber-600">לא חויב כצפוי</div> : null}</td>
                    <td>{r.confidence}%</td>
                    <td><Badge variant={r.status === "CONFIRMED" ? "success" : r.status === "DISMISSED" ? "outline" : "warning"}>{r.status === "CONFIRMED" ? "מאושר" : r.status === "DISMISSED" ? "בוטל" : "זוהה"}</Badge></td>
                    <td className="whitespace-nowrap">{canEdit ? (r.status !== "CONFIRMED" ? <ActionButton size="sm" variant="ghost" action={recurringStatusAction.bind(null, r.id, "CONFIRMED")}>אישור</ActionButton> : null) : null}
                      {canEdit && r.status !== "DISMISSED" ? <ActionButton size="sm" variant="ghost" action={recurringStatusAction.bind(null, r.id, "DISMISSED")}>לא חוזר</ActionButton> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {income.length ? (
        <Card><CardHeader><CardTitle>הכנסות חוזרות</CardTitle><CardDescription>משמשות כהערכה בתחזית התזרים</CardDescription></CardHeader><CardContent className="space-y-1 text-sm">
          {income.map((r) => <div key={r.id} className="flex justify-between"><span>{r.merchantName} · {FREQ_LABEL[r.frequency]} · הבא {formatDateHe(r.nextExpectedDate)}</span><Money minor={r.expectedAmountMinor} className="text-emerald-600" /></div>)}
        </CardContent></Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>הלוואות ומשכנתאות</CardTitle><CardDescription>החזרי הלוואה אינם נספרים כהוצאה צרכנית; הם מוצגים בתזרים.</CardDescription></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {loans.map((l) => (
              <div key={l.id} className="rounded-md border p-3">
                <div className="flex justify-between font-medium"><span>{l.name}</span><Money minor={l.monthlyPaymentMinor} /></div>
                <div className="text-xs text-muted-foreground">{l.lender} · ריבית {l.annualRate ?? "—"}% · יום {l.paymentDay} בחודש{l.endDate ? ` · עד ${formatDateHe(l.endDate)}` : ""}</div>
                <div className="mt-2 flex items-center gap-2"><Progress valueBps={Math.round(((l.principalMinor - l.outstandingMinor) / l.principalMinor) * 10000)} /><span className="text-xs whitespace-nowrap">יתרה <Money minor={l.outstandingMinor} cents={false} /></span></div>
              </div>
            ))}
            {loans.length === 0 ? <p className="text-muted-foreground">לא הוגדרו הלוואות</p> : null}
            {canEdit ? <LoanForm /> : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>יעדי חיסכון</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {goals.map((g) => (
              <div key={g.id} className="rounded-md border p-3">
                <div className="flex justify-between font-medium"><span>{g.name}</span><span><Money minor={g.currentMinor} cents={false} /> / <Money minor={g.targetMinor} cents={false} /></span></div>
                <Progress className="mt-2" valueBps={Math.min(Math.round((g.currentMinor / g.targetMinor) * 10000), 9999)} />
                <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground"><span>{g.targetDate ? `יעד: ${formatDateHe(g.targetDate)}` : ""}</span>{canEdit ? <GoalUpdate id={g.id} current={g.currentMinor} /> : null}</div>
              </div>
            ))}
            {canEdit ? <SavingsGoalForm /> : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
