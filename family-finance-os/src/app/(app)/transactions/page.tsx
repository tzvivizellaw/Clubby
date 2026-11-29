import Link from "next/link";
import { Download, Search } from "lucide-react";
import { requireAuth } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { lookups } from "@/lib/data/lookups";
import { buildTxWhere, type TxFilters } from "@/lib/data/tx-query";
import { formatDateHe, todayIL, toISODate } from "@/lib/core/dates";
import { NECESSITY_LABEL, NECESSITY_VARIANT, SOURCE_LABEL, TX_STATUS_LABEL, TX_TYPE_LABEL, CLASS_SOURCE_LABEL } from "@/lib/labels";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Money } from "@/components/money";
import { ClassifyDialog } from "@/components/app/classify-dialog";
import { AddTransactionDialog } from "@/components/app/add-transaction-dialog";

export const dynamic = "force-dynamic";
const PAGE = 100;

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<TxFilters> }) {
  const ctx = await requireAuth();
  const f = await searchParams;
  const page = Math.max(1, Number(f.page) || 1);
  const where = buildTxWhere(ctx.householdId, f);
  const [lk, rows, count, sum] = await Promise.all([
    lookups(db, ctx.householdId),
    db.transaction.findMany({ where, orderBy: [{ transactionDate: "desc" }, { createdAt: "desc" }], skip: (page - 1) * PAGE, take: PAGE, include: { category: true, account: true, card: true, member: true, splits: { include: { category: true } } } }),
    db.transaction.count({ where }),
    db.transaction.aggregate({ where: { AND: [where, { transactionStatus: { not: "CANCELLED" } }] }, _sum: { amountMinor: true } }),
  ]);
  const qs = new URLSearchParams(Object.entries(f).filter(([k, v]) => v && k !== "page") as [string, string][]).toString();
  const cats = lk.categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind }));
  const canEdit = ctx.role !== "VIEWER";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h1 className="text-xl font-bold sm:text-2xl">כל העסקאות</h1><p className="text-xs text-muted-foreground">{count} עסקאות · סך נטו (ללא מבוטלות): <Money minor={sum._sum.amountMinor ?? 0} signed /></p></div>
        <div className="no-print flex flex-wrap gap-2">
          {canEdit ? <AddTransactionDialog lk={lk} today={todayIL()} /> : null}
          <Button asChild size="sm" variant="outline"><a href={`/api/export/transactions?format=csv&${qs}`}><Download />CSV</a></Button>
          <Button asChild size="sm" variant="outline"><a href={`/api/export/transactions?format=xlsx&${qs}`}><Download />Excel</a></Button>
        </div>
      </div>

      <Card className="no-print p-3">
        <form className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-8" method="get">
          <div className="relative col-span-2"><Search className="absolute right-2.5 top-3 h-4 w-4 text-muted-foreground" /><Input name="q" defaultValue={f.q} placeholder="חיפוש חופשי" className="pr-8" /></div>
          <Input name="from" type="date" defaultValue={f.from} aria-label="מתאריך" />
          <Input name="to" type="date" defaultValue={f.to} aria-label="עד תאריך" />
          <Select name="source" defaultValue={f.source ?? ""} aria-label="חשבון או כרטיס">
            <option value="">כל החשבונות והכרטיסים</option>
            {lk.accounts.map((a) => <option key={a.id} value={`acc:${a.id}`}>{a.name}{a.last4 ? ` ·${a.last4}` : ""}</option>)}
            {lk.cards.map((c) => <option key={c.id} value={`card:${c.id}`}>{c.name}{c.last4 ? ` ·${c.last4}` : ""}</option>)}
          </Select>
          <Select name="category" defaultValue={f.category ?? ""} aria-label="קטגוריה">
            <option value="">כל הקטגוריות</option><option value="none">ללא קטגוריה</option>
            {lk.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select name="necessity" defaultValue={f.necessity ?? ""} aria-label="נחיצות">
            <option value="">כל רמות הנחיצות</option>{Object.entries(NECESSITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select name="member" defaultValue={f.member ?? ""} aria-label="בן משפחה">
            <option value="">כל בני המשפחה</option>{lk.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
          <Select name="type" defaultValue={f.type ?? ""} aria-label="סוג"><option value="">כל הסוגים</option>{Object.entries(TX_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          <Select name="status" defaultValue={f.status ?? ""} aria-label="סטטוס"><option value="">כל הסטטוסים</option>{Object.entries(TX_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="unclassified" value="1" defaultChecked={f.unclassified === "1"} />דורש סיווג</label>
          <div className="col-span-2 flex gap-2 md:col-span-1 lg:col-span-1"><Button type="submit" size="sm" className="flex-1">סינון</Button><Button asChild size="sm" variant="ghost"><Link href="/transactions">ניקוי</Link></Button></div>
        </form>
      </Card>

      {/* מובייל: רשימה */}
      <div className="space-y-2 md:hidden">
        {rows.map((t) => (
          <Card key={t.id} className={`p-3 ${t.transactionStatus === "CANCELLED" ? "opacity-50" : ""}`}>
            <div className="flex items-start justify-between gap-2">
              <Link href={`/transactions/${t.id}`} className="min-w-0">
                <div className="truncate font-medium">{t.originalDescription}</div>
                <div className="text-xs text-muted-foreground">{formatDateHe(t.transactionDate)} · {t.card ? t.card.name : t.account?.name ?? "ידני"}{t.transactionStatus !== "POSTED" ? ` · ${TX_STATUS_LABEL[t.transactionStatus]}` : ""}</div>
              </Link>
              <Money minor={t.amountMinor} colored className="shrink-0 font-semibold" />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {canEdit ? (
                <ClassifyDialog categories={cats} tx={{ id: t.id, description: t.originalDescription, merchant: t.normalizedMerchant, categoryId: t.categoryId, necessityLevel: t.necessityLevel }}
                  trigger={<button className="rounded-full border px-2 py-0.5 text-xs hover:bg-secondary" style={{ borderColor: t.category?.color }}>{t.splits.length ? "מפוצל" : t.category?.name ?? "דורש סיווג"} ✎</button>} />
              ) : <Badge variant="secondary">{t.category?.name ?? "—"}</Badge>}
              <Badge variant={NECESSITY_VARIANT[t.necessityLevel]}>{NECESSITY_LABEL[t.necessityLevel]}</Badge>
              {t.transactionType !== "EXPENSE" ? <Badge variant="outline">{TX_TYPE_LABEL[t.transactionType]}</Badge> : null}
            </div>
          </Card>
        ))}
      </div>

      {/* דסקטופ: טבלה */}
      <Card className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead className="border-b bg-secondary/50 text-xs text-muted-foreground">
            <tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:text-right [&>th]:font-medium">
              <th>תאריך עסקה</th><th>תאריך חיוב</th><th>בית עסק / תיאור</th><th>סכום</th><th>חשבון / כרטיס</th><th>קטגוריה</th><th>נחיצות</th><th>סטטוס</th><th>מקור</th><th>הערות</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} className={`border-b last:border-0 hover:bg-secondary/30 [&>td]:px-3 [&>td]:py-2 ${t.transactionStatus === "CANCELLED" ? "text-muted-foreground line-through" : ""}`}>
                <td className="whitespace-nowrap">{formatDateHe(t.transactionDate)}</td>
                <td className="whitespace-nowrap text-muted-foreground">{t.billingDate && toISODate(t.billingDate) !== toISODate(t.transactionDate) ? formatDateHe(t.billingDate) : "—"}</td>
                <td className="max-w-[260px]">
                  <Link href={`/transactions/${t.id}`} className="block truncate font-medium hover:underline" title={t.originalDescription}>{t.originalDescription}</Link>
                  <div className="flex flex-wrap gap-1 text-[11px] text-muted-foreground">
                    {t.transactionType !== "EXPENSE" ? <span>{TX_TYPE_LABEL[t.transactionType]}</span> : null}
                    {t.installmentCount && t.installmentCount > 1 ? <span>תשלום {t.installmentNumber}/{t.installmentCount}</span> : null}
                    {t.originalCurrency ? <span className="num">{t.originalCurrency} {((t.originalAmountMinor ?? 0) / 100).toFixed(2)}</span> : null}
                    {!t.isBudgetRelevant && t.transactionType === "EXPENSE" ? <span>מוחרג מהתקציב</span> : null}
                    {t.member ? <span>· {t.member.displayName}</span> : null}
                  </div>
                </td>
                <td className="whitespace-nowrap font-medium"><Money minor={t.amountMinor} colored /></td>
                <td className="whitespace-nowrap text-xs">{t.card ? `${t.card.name} ·${t.card.last4 ?? ""}` : t.account ? `${t.account.name} ·${t.account.last4 ?? ""}` : "ידני"}</td>
                <td>
                  {canEdit ? (
                    <ClassifyDialog categories={cats} tx={{ id: t.id, description: t.originalDescription, merchant: t.normalizedMerchant, categoryId: t.categoryId, necessityLevel: t.necessityLevel }}
                      trigger={<button className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-right hover:bg-secondary" title={`${CLASS_SOURCE_LABEL[t.classificationSource]} · ביטחון ${t.classificationConfidence}%`}>
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: t.category?.color ?? "#cbd5e1" }} />
                        <span className="truncate">{t.splits.length ? `מפוצל (${t.splits.length})` : t.category?.name ?? "דורש סיווג"}</span>
                        {t.classificationSource !== "MANUAL" && t.classificationSource !== "NONE" ? <span className="text-[10px] text-muted-foreground">{t.classificationConfidence}%</span> : null}
                      </button>} />
                  ) : t.category?.name ?? "—"}
                </td>
                <td><Badge variant={NECESSITY_VARIANT[t.necessityLevel]}>{NECESSITY_LABEL[t.necessityLevel]}</Badge></td>
                <td className="whitespace-nowrap text-xs">{TX_STATUS_LABEL[t.transactionStatus]}</td>
                <td className="whitespace-nowrap text-xs text-muted-foreground">{SOURCE_LABEL[t.sourceType]}</td>
                <td className="max-w-[140px] truncate text-xs text-muted-foreground" title={t.notes ?? ""}>{t.notes ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="p-6 text-center text-sm text-muted-foreground">לא נמצאו עסקאות</p> : null}
      </Card>

      {count > PAGE ? (
        <div className="flex items-center justify-center gap-2 text-sm">
          {page > 1 ? <Button asChild size="sm" variant="outline"><Link href={`/transactions?${qs}&page=${page - 1}`}>הקודם</Link></Button> : null}
          <span>עמוד {page} מתוך {Math.ceil(count / PAGE)}</span>
          {page * PAGE < count ? <Button asChild size="sm" variant="outline"><Link href={`/transactions?${qs}&page=${page + 1}`}>הבא</Link></Button> : null}
        </div>
      ) : null}
    </div>
  );
}
