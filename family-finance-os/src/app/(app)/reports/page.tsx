import Link from "next/link";
import { Download, Printer } from "lucide-react";
import { requireAuth } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { buildReport } from "@/lib/data/reports";
import { formatDateHe, formatMonthHe, todayIL } from "@/lib/core/dates";
import { NECESSITY_LABEL } from "@/lib/labels";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Money } from "@/components/money";
import { MonthlyBarsChart } from "@/components/app/charts";
import { PrintButton } from "@/components/app/print-button";

export const dynamic = "force-dynamic";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const ctx = await requireAuth();
  const sp = await searchParams;
  const today = todayIL();
  const period = sp.period && /^\d{4}(-\d{2})?$/.test(sp.period) ? sp.period : today.slice(0, 7);
  const [y, m] = period.split("-").map(Number) as [number, number | undefined];
  const r = await buildReport(db, ctx.householdId, { year: y, month: m ?? null, today });
  const household = await db.household.findUniqueOrThrow({ where: { id: ctx.householdId } });
  const options: { v: string; l: string }[] = [];
  for (let k = 0; k < 12; k++) { const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - k, 1)); const v = d.toISOString().slice(0, 7); options.push({ v, l: formatMonthHe(`${v}-01`) }); }
  const years = [...new Set([y, Number(today.slice(0, 4)), Number(today.slice(0, 4)) - 1])];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h1 className="text-xl font-bold sm:text-2xl">דוח {m ? "חודשי" : "שנתי"} · {m ? formatMonthHe(r.start) : y}</h1><p className="text-xs text-muted-foreground">{household.name} · {formatDateHe(r.start)} עד {formatDateHe(r.end)} · הופק {formatDateHe(today)}{household.isDemo ? " · נתוני דמה" : ""}</p></div>
        <form className="no-print flex flex-wrap items-center gap-2" method="get">
          <Select name="period" defaultValue={period} className="w-44">
            {options.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
            {years.map((yy) => <option key={yy} value={String(yy)}>שנת {yy}</option>)}
          </Select>
          <Button type="submit" size="sm" variant="outline">הצגה</Button>
          <Button asChild size="sm" variant="outline"><a href={`/api/export/report?period=${period}`}><Download />Excel</a></Button>
          <PrintButton><Printer />PDF</PrintButton>
        </form>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card className="p-4"><div className="text-xs text-muted-foreground">הכנסות</div><Money minor={r.income} cents={false} className="text-xl font-bold text-emerald-600" /></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">הוצאות צרכניות</div><Money minor={r.expenses} cents={false} className="text-xl font-bold" /></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">הכנסות פחות הוצאות</div><Money minor={r.net} cents={false} signed className={`text-xl font-bold ${r.net < 0 ? "text-red-600" : ""}`} /></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">הפקדות לחיסכון</div><Money minor={r.savingsDeposits} cents={false} className="text-xl font-bold" /></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">החזרי הלוואות</div><Money minor={r.loanPayments} cents={false} className="text-xl font-bold" /></Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>הוצאות לפי קטגוריות</CardTitle><CardDescription>{r.txCount} רישומים</CardDescription></CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {r.categoryRows.map((c) => (
                <li key={c.id}>
                  <div className="flex justify-between"><Link className="hover:underline" href={`/transactions?category=${c.id === "none" ? "none" : c.id}&from=${r.start}&to=${r.end}`}>{c.name}</Link><span><Money minor={c.amountMinor} cents={false} /> <span className="text-xs text-muted-foreground">({(c.shareBps / 100).toFixed(1)}%)</span></span></div>
                  <Progress valueBps={c.shareBps} className="mt-1 h-1.5" />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>נחיצות ובזבוזים</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-2 gap-3 text-sm">
              {Object.entries(r.necessity).map(([k, v]) => <div key={k} className="rounded-md bg-secondary/60 p-2"><div className="text-xs text-muted-foreground">{NECESSITY_LABEL[k]}</div><Money minor={v} cents={false} className="font-semibold" /></div>)}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>תקציב מול ביצוע</CardTitle></CardHeader>
            <CardContent className="space-y-1.5 text-sm">
              {r.planVsActual.map((p) => <div key={p.name} className="flex justify-between"><span>{p.name}</span><span><Money minor={p.actual} cents={false} /> / <Money minor={p.planned} cents={false} />{p.unbudgeted ? <span className="text-xs text-muted-foreground"> (+<Money minor={p.unbudgeted} cents={false} /> ללא תקציב)</span> : null}</span></div>)}
              {r.planVsActual.length === 0 ? <p className="text-muted-foreground">לא הוגדר תקציב לתקופה</p> : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>התקדמות בחיסכון</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {r.goals.map((g) => <div key={g.id}><div className="flex justify-between"><span>{g.name}</span><span><Money minor={g.currentMinor} cents={false} /> / <Money minor={g.targetMinor} cents={false} /></span></div><Progress className="mt-1" valueBps={Math.min(Math.round((g.currentMinor / g.targetMinor) * 10000), 9999)} /></div>)}
              {r.goals.length === 0 ? <p className="text-muted-foreground">לא הוגדרו יעדי חיסכון</p> : null}
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="print-break">
        <CardHeader><CardTitle>מגמות והשוואה בין חודשים</CardTitle></CardHeader>
        <CardContent>
          <MonthlyBarsChart data={r.monthly.map((x) => ({ month: x.month.split(" ")[0]!, income: x.income, expenses: x.expenses }))} />
          <div className="overflow-x-auto">
            <table className="mt-3 w-full text-sm">
              <thead className="text-xs text-muted-foreground"><tr className="[&>th]:py-1 [&>th]:text-right"><th>חודש</th><th>הכנסות</th><th>הוצאות</th><th>נטו</th><th>לא חיוני</th></tr></thead>
              <tbody>{r.monthly.map((x) => <tr key={x.key} className="border-t [&>td]:py-1.5"><td>{x.month}</td>{x.hasData ? <><td><Money minor={x.income} cents={false} /></td><td><Money minor={x.expenses} cents={false} /></td><td><Money minor={x.net} cents={false} signed /></td><td><Money minor={x.luxury} cents={false} /></td></> : <td colSpan={4} className="text-muted-foreground">אין נתונים לחודש זה</td>}</tr>)}</tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
