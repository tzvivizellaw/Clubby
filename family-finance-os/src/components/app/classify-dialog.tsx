"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label, Select } from "@/components/ui/input";
import { classifyAction, createRuleAction } from "@/app/(app)/actions";
import { NECESSITY_LABEL } from "@/lib/labels";

export interface CategoryOpt { id: string; name: string; kind: string }

/** תיקון סיווג בלחיצה: קטגוריה + רמת נחיצות, ואפשרות ליצור כלל קבוע לבית העסק. */
export function ClassifyDialog({ trigger, tx, categories }: { trigger: React.ReactNode; tx: { id: string; description: string; merchant: string | null; categoryId: string | null; necessityLevel: string }; categories: CategoryOpt[] }) {
  const [open, setOpen] = useState(false);
  const [categoryId, setCategoryId] = useState(tx.categoryId ?? "");
  const [necessity, setNecessity] = useState(tx.necessityLevel);
  const [makeRule, setMakeRule] = useState(false);
  const [approveWaste, setApproveWaste] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title="תיקון סיווג" description={tx.description}>
        <div className="space-y-4">
          <div className="space-y-1.5"><Label htmlFor="cat">קטגוריה</Label>
            <Select id="cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">ללא קטגוריה</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
          <div className="space-y-1.5"><Label>רמת נחיצות</Label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {Object.entries(NECESSITY_LABEL).map(([k, v]) => (
                <button key={k} type="button" onClick={() => setNecessity(k)} className={`rounded-md border px-2 py-2 text-sm ${necessity === k ? "border-primary bg-accent font-medium" : "hover:bg-secondary"}`}>{v}</button>
              ))}
            </div>
          </div>
          {tx.merchant ? (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={makeRule} onChange={(e) => setMakeRule(e.target.checked)} />
              <span>צור כלל קבוע: כל עסקה בבית העסק <b>&quot;{tx.merchant}&quot;</b> תסווג כך</span>
            </label>
          ) : null}
          {makeRule && necessity === "waste" ? (
            <label className="flex items-start gap-2 rounded-md bg-amber-50 p-2 text-sm text-amber-900">
              <input type="checkbox" className="mt-1" checked={approveWaste} onChange={(e) => setApproveWaste(e.target.checked)} />
              <span>אני מאשר/ת במפורש שכל עסקה עתידית בבית עסק זה תסומן אוטומטית כ&quot;בזבוז&quot;.</span>
            </label>
          ) : null}
          {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
          <Button className="w-full" disabled={pending} onClick={() => start(async () => {
            setError(null);
            const r = await classifyAction({ transactionId: tx.id, categoryId: categoryId || null, necessityLevel: necessity, learnMerchant: true });
            if (!r.ok) { setError(r.error); return; }
            if (makeRule && tx.merchant) {
              const rr = await createRuleAction({ name: `בית עסק: ${tx.merchant}`, pattern: tx.merchant, matchField: "MERCHANT", matchType: "EQUALS", setCategoryId: categoryId || null, setNecessity: necessity === "unreviewed" ? null : necessity, approveWaste });
              if (!rr.ok) { setError(rr.error); return; }
            }
            setOpen(false);
            router.refresh();
          })}>{pending ? "שומר..." : "שמירה"}</Button>
          <p className="text-xs text-muted-foreground">תיקון ידני נשמר ביומן הביקורת וגובר על כל כלל או הצעה אוטומטית.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
