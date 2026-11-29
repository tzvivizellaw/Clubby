import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { requireAuth } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { lookups } from "@/lib/data/lookups";
import { formatDateHe, formatDateTimeHe, toISODate } from "@/lib/core/dates";
import { CLASS_SOURCE_LABEL, MATCH_STATUS_LABEL, MATCH_TYPE_LABEL, NECESSITY_LABEL, NECESSITY_VARIANT, SOURCE_LABEL, TX_STATUS_LABEL, TX_TYPE_LABEL } from "@/lib/labels";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/money";
import { ClassifyDialog } from "@/components/app/classify-dialog";
import { TxEditor } from "@/components/app/tx-editor";

export const dynamic = "force-dynamic";

export default async function TxDetail({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuth();
  const { id } = await params;
  const t = await db.transaction.findFirst({ where: { id, householdId: ctx.householdId }, include: { category: true, account: { include: { institution: true } }, card: { include: { institution: true } }, member: true, splits: true, refundOf: true, refunds: true, importBatch: true, syncJob: true, primaryMatches: true, counterpartMatches: true } });
  if (!t) notFound();
  const [lk, logs, refundCandidates] = await Promise.all([
    lookups(db, ctx.householdId),
    db.auditLog.findMany({ where: { householdId: ctx.householdId, entityType: "Transaction", entityId: t.id }, orderBy: { createdAt: "desc" }, take: 50 }),
    t.amountMinor > 0 ? db.transaction.findMany({ where: { householdId: ctx.householdId, amountMinor: { lte: -t.amountMinor }, transactionType: "EXPENSE", transactionDate: { lte: t.transactionDate } }, orderBy: { transactionDate: "desc" }, take: 40 }) : Promise.resolve([]),
  ]);
  const users = await db.user.findMany({ where: { id: { in: logs.map((l) => l.userId).filter(Boolean) as string[] } }, select: { id: true, displayName: true } });
  const userName = new Map(users.map((u) => [u.id, u.displayName]));
  const catName = new Map(lk.categories.map((c) => [c.id, c.name]));
  const matches = [...t.primaryMatches, ...t.counterpartMatches];
  const row = (label: string, value: React.ReactNode) => <div className="flex justify-between gap-4 border-b py-2 text-sm last:border-0"><span className="text-muted-foreground">{label}</span><span className="text-left">{value}</span></div>;

  return (
    <div className="space-y-4">
      <Link href="/transactions" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowRight className="h-4 w-4" />חזרה לעסקאות</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-xl font-bold">{t.originalDescription}</h1><p className="text-sm text-muted-foreground">{formatDateHe(t.transactionDate)} · {TX_TYPE_LABEL[t.transactionType]} · {TX_STATUS_LABEL[t.transactionStatus]}</p></div>
        <Money minor={t.amountMinor} colored className="text-2xl font-bold" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>פרטי העסקה ומקור הנתון</CardTitle></CardHeader>
          <CardContent>
            {row("תאריך עסקה", formatDateHe(t.transactionDate))}
            {row("תאריך רישום", formatDateHe(t.postingDate))}
            {row("תאריך חיוב", formatDateHe(t.billingDate))}
            {row("סכום בש״ח", <Money minor={t.amountMinor} />)}
            {t.originalCurrency ? row("סכום מקורי", <span className="num">{t.originalCurrency} {((t.originalAmountMinor ?? 0) / 100).toFixed(2)} · שער {t.exchangeRate ?? "—"}</span>) : null}
            {t.installmentCount && t.installmentCount > 1 ? row("תשלומים", <>תשלום {t.installmentNumber} מתוך {t.installmentCount} · סך עסקה <Money minor={t.installmentTotalMinor} /></>) : null}
            {row("חשבון / כרטיס", t.card ? `${t.card.name} ·${t.card.last4 ?? ""} (${t.card.institution.nameHe})` : t.account ? `${t.account.name} ·${t.account.last4 ?? ""} (${t.account.institution.nameHe})` : "ידני")}
            {row("בית עסק מנורמל", t.normalizedMerchant ?? "—")}
            {row("מקור נתונים", SOURCE_LABEL[t.sourceType])}
            {row("מזהה חיצוני", <span className="num text-xs">{t.externalId ?? "—"}</span>)}
            {t.importBatch ? row("קובץ יבוא", `${t.importBatch.fileName} · ${formatDateTimeHe(t.importBatch.createdAt)}`) : null}
            {t.syncJob ? row("סנכרון", formatDateTimeHe(t.syncJob.finishedAt ?? t.syncJob.createdAt)) : null}
            {row("נוצר / עודכן", `${formatDateTimeHe(t.createdAt)} / ${formatDateTimeHe(t.updatedAt)}`)}
            {row("נספר בתקציב", t.isBudgetRelevant && !t.isInternalTransfer ? "כן" : "לא")}
            {t.refundOf ? row("החזר עבור", <Link className="text-primary underline" href={`/transactions/${t.refundOf.id}`}>{t.refundOf.originalDescription} ({formatDateHe(t.refundOf.transactionDate)})</Link>) : null}
            {t.refunds.length ? row("זיכויים", t.refunds.map((r) => <Link key={r.id} className="block text-primary underline" href={`/transactions/${r.id}`}><Money minor={r.amountMinor} /> · {formatDateHe(r.transactionDate)}</Link>)) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>סיווג</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{t.category?.name ?? "ללא קטגוריה"}</Badge>
              <Badge variant={NECESSITY_VARIANT[t.necessityLevel]}>{NECESSITY_LABEL[t.necessityLevel]}</Badge>
              <span className="text-xs text-muted-foreground">מקור: {CLASS_SOURCE_LABEL[t.classificationSource]} · רמת ביטחון {t.classificationConfidence}%{t.categoryLocked ? " · נעול (ידני)" : ""}</span>
            </div>
            {ctx.role !== "VIEWER" ? (
              <>
                <ClassifyDialog categories={lk.categories} tx={{ id: t.id, description: t.originalDescription, merchant: t.normalizedMerchant, categoryId: t.categoryId, necessityLevel: t.necessityLevel }} trigger={<Button size="sm" variant="outline">תיקון סיווג</Button>} />
                <TxEditor members={lk.members} categories={lk.categories} refundCandidates={refundCandidates.map((c) => ({ id: c.id, label: `${formatDateHe(c.transactionDate)} · ${c.originalDescription} · ${(-c.amountMinor / 100).toFixed(2)} ₪` }))}
                  tx={{ id: t.id, amountMinor: t.amountMinor, memberId: t.memberId, notes: t.notes, isBudgetRelevant: t.isBudgetRelevant, sourceType: t.sourceType, refundOfId: t.refundOfId,
                    splits: t.splits.map((s) => ({ amount: (Math.abs(s.amountMinor) / 100).toFixed(2), categoryId: s.categoryId, necessityLevel: s.necessityLevel, memberId: s.memberId })) }} />
              </>
            ) : null}
          </CardContent>
        </Card>
        {matches.length ? (
          <Card>
            <CardHeader><CardTitle>התאמות</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {matches.map((m) => <div key={m.id} className="flex items-center justify-between"><span>{MATCH_TYPE_LABEL[m.type]} · ציון {m.score}</span><Link href="/matches" className="text-primary underline">{MATCH_STATUS_LABEL[m.status]}</Link></div>)}
            </CardContent>
          </Card>
        ) : null}
        <Card>
          <CardHeader><CardTitle>יומן ביקורת</CardTitle></CardHeader>
          <CardContent>
            {logs.length === 0 ? <p className="text-sm text-muted-foreground">אין שינויים ידניים בעסקה זו.</p> : (
              <ul className="space-y-2 text-xs">
                {logs.map((l) => {
                  const b = (l.before ?? {}) as Record<string, unknown>, a = (l.after ?? {}) as Record<string, unknown>;
                  return (
                    <li key={l.id} className="rounded-md bg-secondary/50 p-2">
                      <div className="font-medium">{l.action} · {formatDateTimeHe(l.createdAt)} · {l.userId ? userName.get(l.userId) ?? "משתמש" : "מערכת"}</div>
                      {"categoryId" in a ? <div>קטגוריה: {catName.get(String(b.categoryId)) ?? "—"} ← {catName.get(String(a.categoryId)) ?? "—"}</div> : null}
                      {"necessityLevel" in a ? <div>נחיצות: {NECESSITY_LABEL[String(b.necessityLevel)] ?? "—"} ← {NECESSITY_LABEL[String(a.necessityLevel)]}</div> : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
      <p className="text-xs text-muted-foreground">התאריכים מוצגים לפי שעון ישראל. {toISODate(t.transactionDate)}</p>
    </div>
  );
}
