"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { budgetRelevantAction, deleteManualTransactionAction, memberAction, notesAction, refundAction, splitAction } from "@/app/(app)/actions";
import { NECESSITY_LABEL } from "@/lib/labels";

type Opt = { id: string; name: string };

function useAct() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, okText = "נשמר") => start(async () => {
    const r = await fn();
    setMsg(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error ?? "שגיאה" });
    router.refresh();
  });
  return { pending, msg, run };
}

const Msg = ({ m }: { m: { ok: boolean; text: string } | null }) => (m ? <span role="status" className={`text-xs ${m.ok ? "text-emerald-700" : "text-red-600"}`}>{m.text}</span> : null);

export function TxEditor(props: {
  tx: { id: string; amountMinor: number; memberId: string | null; notes: string | null; isBudgetRelevant: boolean; sourceType: string; refundOfId: string | null; splits: { amount: string; categoryId: string | null; necessityLevel: string; memberId: string | null }[] };
  members: Opt[]; categories: Opt[]; refundCandidates: { id: string; label: string }[];
}) {
  const { tx } = props;
  const a1 = useAct(), a2 = useAct(), a3 = useAct(), a4 = useAct(), a5 = useAct();
  const [notes, setNotes] = useState(tx.notes ?? "");
  const [splits, setSplits] = useState(tx.splits.length ? tx.splits : []);
  const total = Math.abs(tx.amountMinor) / 100;
  const splitSum = splits.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const router = useRouter();

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <Label htmlFor="member">שיוך לבן משפחה</Label>
        <div className="flex gap-2">
          <Select id="member" defaultValue={tx.memberId ?? ""} onChange={(e) => a1.run(() => memberAction(tx.id, e.target.value || null))}>
            <option value="">ללא שיוך</option>{props.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        </div>
        <Msg m={a1.msg} />
      </section>

      <section className="space-y-2">
        <Label htmlFor="notes">הערות</Label>
        <Textarea id="notes" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
        <div className="flex items-center gap-2"><Button size="sm" variant="outline" disabled={a2.pending} onClick={() => a2.run(() => notesAction(tx.id, notes))}>שמירת הערה</Button><Msg m={a2.msg} /></div>
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between"><Label>פיצול לקטגוריות</Label>
          <Button size="sm" variant="ghost" onClick={() => setSplits([...(splits.length ? splits : [{ amount: String(total), categoryId: null, necessityLevel: "unreviewed", memberId: null }]), { amount: "0", categoryId: null, necessityLevel: "unreviewed", memberId: null }])}><Plus />חלק</Button></div>
        {splits.map((s, i) => (
          <div key={i} className="grid grid-cols-[90px_1fr_110px_32px] gap-2">
            <Input dir="ltr" inputMode="decimal" value={s.amount} aria-label="סכום" onChange={(e) => setSplits(splits.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
            <Select value={s.categoryId ?? ""} aria-label="קטגוריה" onChange={(e) => setSplits(splits.map((x, j) => (j === i ? { ...x, categoryId: e.target.value || null } : x)))}>
              <option value="">ללא</option>{props.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Select value={s.necessityLevel} aria-label="נחיצות" onChange={(e) => setSplits(splits.map((x, j) => (j === i ? { ...x, necessityLevel: e.target.value } : x)))}>
              {Object.entries(NECESSITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <Button size="icon" variant="ghost" aria-label="הסרה" onClick={() => setSplits(splits.filter((_, j) => j !== i))}><Trash2 /></Button>
          </div>
        ))}
        {splits.length ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className={Math.abs(splitSum - total) < 0.005 ? "text-emerald-700" : "text-red-600"}>סה&quot;כ {splitSum.toFixed(2)} מתוך {total.toFixed(2)}</span>
            <Button size="sm" disabled={a3.pending} onClick={() => a3.run(() => splitAction({ transactionId: tx.id, splits }))}>שמירת פיצול</Button>
            {tx.splits.length ? <Button size="sm" variant="ghost" onClick={() => { setSplits([]); a3.run(() => splitAction({ transactionId: tx.id, splits: [] }), "הפיצול בוטל"); }}>ביטול פיצול</Button> : null}
            <Msg m={a3.msg} />
          </div>
        ) : <p className="text-xs text-muted-foreground">אפשר לפצל עסקה אחת לכמה קטגוריות (למשל קנייה בסופר שכוללת מוצרים לבית).</p>}
      </section>

      {tx.amountMinor > 0 ? (
        <section className="space-y-2">
          <Label htmlFor="refund">סימון כהחזר כספי של עסקה</Label>
          <Select id="refund" defaultValue={tx.refundOfId ?? ""} onChange={(e) => a4.run(() => refundAction(tx.id, e.target.value || null))}>
            <option value="">החזר ללא שיוך לעסקה מקורית</option>
            {props.refundCandidates.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </Select>
          <Msg m={a4.msg} />
        </section>
      ) : null}

      <section className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={a5.pending} onClick={() => a5.run(() => budgetRelevantAction(tx.id, !tx.isBudgetRelevant))}>
          {tx.isBudgetRelevant ? "החרגה מהתקציב (למשל הוצאה עסקית)" : "החזרה לתקציב"}
        </Button>
        {tx.sourceType === "MANUAL" ? <Button size="sm" variant="destructive" onClick={async () => { if (confirm("למחוק את העסקה הידנית?")) { const r = await deleteManualTransactionAction(tx.id); if (r.ok) router.push("/transactions"); } }}>מחיקה</Button> : null}
        <Msg m={a5.msg} />
      </section>
    </div>
  );
}
