import { requireAuth } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { computeForecast, loadLedger } from "@/lib/data/finance";
import { formatDateHe, todayIL } from "@/lib/core/dates";
import { FORECAST_KIND_LABEL } from "@/lib/labels";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/money";
import { ForecastChart } from "@/components/app/charts";
import { ForecastEntryForm } from "@/components/app/forecast-form";
import { ActionButton } from "@/components/app/action-button";
import { deleteForecastEntryAction } from "@/app/(app)/actions";

export const dynamic = "force-dynamic";

const SOURCE: Record<string, string> = { CARD_BILL: "חיוב כרטיס", CARD_ESTIMATE: "הוצאה משתנה בכרטיס", RECURRING: "חיוב/תקבול חוזר", LOAN: "הלוואה", MANUAL: "הוזן ידנית", INSTALLMENT: "תשלומים", VARIABLE_BANK: "הוצאה משתנה בעו״ש" };

export default async function CashflowPage() {
  const ctx = await requireAuth();
  const today = todayIL();
  const ledger = await loadLedger(db, ctx.householdId);
  const [fc, manual, accounts] = await Promise.all([
    computeForecast(db, ctx.householdId, ledger, today),
    db.forecastEntry.findMany({ where: { householdId: ctx.householdId, isActive: true }, orderBy: { date: "asc" } }),
    db.financialAccount.findMany({ where: { householdId: ctx.householdId } }),
  ]);
  const byKind = (k: string) => fc.items.filter((i) => i.kind === k).reduce((s, i) => s + i.amountMinor, 0);
  const listed = fc.items.filter((i) => i.source !== "VARIABLE_BANK");
  const varBank = fc.items.filter((i) => i.source === "VARIABLE_BANK").reduce((s, i) => s + i.amountMinor, 0);

  return (
    <div className="space-y-4">
      <div><h1 className="text-xl font-bold sm:text-2xl">תזרים מזומנים · 90 יום</h1><p className="text-xs text-muted-foreground">תחזית = יתרת עו״ש התחלתית + תקבולים צפויים − תשלומים צפויים. מבחינים בין התחייבויות ידועות להערכות.</p></div>
      {fc.missingBalances.length ? <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">חסרה יתרה עבור: {fc.missingBalances.join(", ")}. התחזית אינה כוללת חשבונות אלה.</p> : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card className="p-4"><div className="text-xs text-muted-foreground">יתרה התחלתית</div><Money minor={fc.startingBalanceMinor} cents={false} className="text-xl font-bold" /></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">התחייבויות ידועות</div><Money minor={byKind("KNOWN_COMMITMENT") + byKind("CONFIRMED")} cents={false} signed className="text-xl font-bold" /></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">הערכות (נטו)</div><Money minor={byKind("ESTIMATE")} cents={false} signed className="text-xl font-bold" /></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">שפל צפוי (שמרני)</div><Money minor={fc.minConservative.balanceMinor} cents={false} className={`text-xl font-bold ${fc.minConservative.balanceMinor < 0 ? "text-red-600" : ""}`} /><div className="text-[11px] text-muted-foreground">{formatDateHe(fc.minConservative.date)}</div></Card>
      </div>
      <Card>
        <CardHeader><CardTitle>יתרה צפויה יומית</CardTitle><CardDescription>אופטימי: הוצאות משוערות ×0.9 · שמרני: הוצאות משוערות ×1.15, הכנסות משוערות ×0.9 · התחייבויות ידועות זהות בכל התרחישים</CardDescription></CardHeader>
        <CardContent><ForecastChart data={fc.days} height={300} /></CardContent>
      </Card>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>תנועות צפויות</CardTitle><CardDescription>{varBank ? <>בנוסף: הוצאה משתנה משוערת מהעו״ש <Money minor={varBank} cents={false} /> לכל התקופה (מפוזרת יומית)</> : null}</CardDescription></CardHeader>
          <CardContent className="max-h-[520px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-card text-xs text-muted-foreground"><tr className="[&>th]:py-1.5 [&>th]:text-right"><th>תאריך</th><th>תיאור</th><th>מקור</th><th>סוג</th><th>סכום</th></tr></thead>
              <tbody>
                {listed.map((i, n) => (
                  <tr key={n} className="border-t [&>td]:py-1.5">
                    <td className="whitespace-nowrap">{formatDateHe(i.date)}</td><td>{i.description}</td><td className="text-xs text-muted-foreground">{SOURCE[i.source]}</td>
                    <td><Badge variant={i.kind === "ESTIMATE" ? "warning" : i.kind === "CONFIRMED" ? "success" : "info"}>{FORECAST_KIND_LABEL[i.kind]}</Badge></td>
                    <td><Money minor={i.amountMinor} signed colored /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
        <div className="space-y-4">
          {ctx.role !== "VIEWER" ? <ForecastEntryForm accounts={accounts.map((a) => ({ id: a.id, name: a.name }))} today={today} /> : null}
          <Card>
            <CardHeader><CardTitle>הזנות ידניות</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {manual.map((m) => <div key={m.id} className="flex items-center justify-between gap-2"><span>{formatDateHe(m.date)} · {m.description}{m.frequency ? " (חוזר)" : ""}</span><span className="flex items-center gap-1"><Money minor={m.amountMinor} signed /><ActionButton size="sm" variant="ghost" action={deleteForecastEntryAction.bind(null, m.id)}>✕</ActionButton></span></div>)}
              {manual.length === 0 ? <p className="text-muted-foreground">אין</p> : null}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
