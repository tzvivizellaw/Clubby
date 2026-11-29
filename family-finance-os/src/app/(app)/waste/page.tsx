import Link from "next/link";
import { requireAuth } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadLedger } from "@/lib/data/finance";
import { lookups } from "@/lib/data/lookups";
import { addMonths, formatMonthHe, monthEnd, todayIL } from "@/lib/core/dates";
import { inPeriod } from "@/lib/engines/ledger";
import { monthlyEquivalentMinor } from "@/lib/engines/recurring";
import { FREQ_LABEL } from "@/lib/labels";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Money } from "@/components/money";
import { TrendLine } from "@/components/app/charts";

export const dynamic = "force-dynamic";

export default async function WastePage() {
  const ctx = await requireAuth();
  const today = todayIL();
  const start = `${today.slice(0, 7)}-01`;
  const end = monthEnd(start);
  const [ledger, lk, recurring] = await Promise.all([
    loadLedger(db, ctx.householdId), lookups(db, ctx.householdId),
    db.recurringPayment.findMany({ where: { householdId: ctx.householdId, isActive: true, direction: -1, status: { not: "DISMISSED" } }, include: { category: true } }),
  ]);
  const month = inPeriod(ledger.entries, start, end);
  const nonEssential = month.filter((e) => e.necessity === "discretionary" || e.necessity === "waste");
  const waste = month.filter((e) => e.necessity === "waste");
  const sum = (xs: typeof month) => xs.reduce((s, e) => s + e.spendMinor, 0);
  // אימפולסיבי: לא חיוני, לא חוזר, מעל 150 ₪ או 3+ רכישות לא חיוניות באותו יום
  const recurringNames = new Set(recurring.map((r) => r.normalizedMerchant));
  const perDay = new Map<string, number>();
  for (const e of nonEssential) perDay.set(e.date, (perDay.get(e.date) ?? 0) + 1);
  const impulsive = nonEssential.filter((e) => !(e.merchant && recurringNames.has(e.merchant)) && (e.spendMinor >= 15000 || (perDay.get(e.date) ?? 0) >= 3));
  const cancellable = recurring.filter((r) => r.category?.defaultNecessity === "discretionary" || r.category?.systemKey === "subscriptions" || r.category?.systemKey === "entertainment");
  const trend = [-5, -4, -3, -2, -1, 0].map((k) => {
    const s = addMonths(start, k);
    const es = inPeriod(ledger.entries, s, monthEnd(s));
    return { month: formatMonthHe(s).split(" ")[0]!, value: es.filter((e) => e.necessity === "discretionary" || e.necessity === "waste").reduce((a, e) => a + e.spendMinor, 0) };
  });
  const prev = trend[trend.length - 2]!.value, cur = trend[trend.length - 1]!.value;
  const byMerchant = new Map<string, number>();
  for (const e of nonEssential) if (e.merchant) byMerchant.set(e.merchant, (byMerchant.get(e.merchant) ?? 0) + e.spendMinor);
  const top5 = [...byMerchant.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const descOf = new Map(ledger.rows.map((r) => [r.normalizedMerchant, r.originalDescription]));
  const unreviewed = month.filter((e) => e.necessity === "unreviewed");
  const txById = new Map(ledger.rows.map((r) => [r.id, r]));
  const catName = new Map(lk.categories.map((c) => [c.id, c.name]));

  return (
    <div className="space-y-4">
      <div><h1 className="text-xl font-bold sm:text-2xl">בזבוזים ומותרות · {formatMonthHe(today)}</h1><p className="text-xs text-muted-foreground">מבוסס על רמת הנחיצות של כל עסקה. המערכת אינה מסמנת &quot;בזבוז&quot; בעצמה — רק לפי כלל שאישרתם או סימון ידני.</p></div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card className="p-4"><div className="text-xs text-muted-foreground">הוצאות לא חיוניות</div><Money minor={sum(nonEssential)} cents={false} className="text-xl font-bold" /></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">סומנו כבזבוז</div><Money minor={sum(waste)} cents={false} className="text-xl font-bold text-red-600" /></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">אימפולסיביות (משוער)</div><Money minor={sum(impulsive)} cents={false} className="text-xl font-bold" /><div className="text-[11px] text-muted-foreground">{impulsive.length} עסקאות</div></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">שינוי מול חודש קודם</div><span className={`text-xl font-bold ${cur > prev ? "text-red-600" : "text-emerald-600"}`}>{prev ? `${cur >= prev ? "+" : "−"}${Math.abs(Math.round(((cur - prev) / prev) * 100))}%` : "—"}</span></Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>מגמה — 6 חודשים</CardTitle><CardDescription>הוצאות לא חיוניות + בזבוז</CardDescription></CardHeader><CardContent><TrendLine data={trend} dataKey="value" name="לא חיוני" /></CardContent></Card>
        <Card>
          <CardHeader><CardTitle>5 בתי העסק המובילים במותרות</CardTitle><CardDescription>החודש</CardDescription></CardHeader>
          <CardContent>
            <ol className="space-y-2 text-sm">
              {top5.map(([m, v], i) => <li key={m} className="flex justify-between"><Link href={`/transactions?q=${encodeURIComponent(m)}`} className="hover:underline">{i + 1}. {descOf.get(m) ?? m}</Link><Money minor={v} cents={false} className="font-medium" /></li>)}
              {top5.length === 0 ? <li className="text-muted-foreground">אין הוצאות לא חיוניות החודש</li> : null}
            </ol>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>חיובים חוזרים שאפשר לשקול לבטל</CardTitle><CardDescription>מנויים בקטגוריות לא חיוניות</CardDescription></CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {cancellable.map((r) => <li key={r.id} className="flex justify-between"><span>{r.merchantName} <span className="text-xs text-muted-foreground">({FREQ_LABEL[r.frequency]})</span></span><span><Money minor={monthlyEquivalentMinor(r.expectedAmountMinor, r.frequency)} /> לחודש</span></li>)}
              {cancellable.length === 0 ? <li className="text-muted-foreground">לא זוהו</li> : null}
            </ul>
            <Link href="/subscriptions" className="mt-3 inline-block text-xs text-primary underline">לכל המנויים</Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>הוצאות אימפולסיביות אפשריות</CardTitle><CardDescription>לא חיוני, לא חוזר, מעל 150 ₪ או 3+ רכישות לא חיוניות ביום</CardDescription></CardHeader>
          <CardContent>
            <ul className="space-y-1.5 text-sm">
              {impulsive.slice(0, 10).map((e) => <li key={e.txId} className="flex justify-between"><Link className="hover:underline" href={`/transactions/${e.txId}`}>{txById.get(e.txId)?.originalDescription}</Link><Money minor={e.spendMinor} /></li>)}
              {impulsive.length === 0 ? <li className="text-muted-foreground">אין</li> : null}
            </ul>
          </CardContent>
        </Card>
      </div>
      {unreviewed.length ? (
        <Card><CardContent className="p-4 text-sm">{unreviewed.length} הוצאות החודש עדיין ברמת נחיצות &quot;לא נבדק&quot; ({[...new Set(unreviewed.map((u) => catName.get(u.categoryId ?? "") ?? "ללא קטגוריה"))].slice(0, 4).join(", ")}). <Link className="text-primary underline" href={`/transactions?necessity=unreviewed&from=${start}&to=${end}`}>סקירה</Link></CardContent></Card>
      ) : null}
    </div>
  );
}
