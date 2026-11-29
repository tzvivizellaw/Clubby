"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { addTransactionAction } from "@/app/(app)/actions";
import { NECESSITY_LABEL } from "@/lib/labels";
import type { Lookups } from "@/lib/data/lookups";

export function AddTransactionDialog({ lk, today, size = "sm" }: { lk: Lookups; today: string; size?: "sm" | "default" }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size={size}><Plus />הוספת הוצאה</Button></DialogTrigger>
      <DialogContent title="הוספת עסקה ידנית" description="למשל הוצאה במזומן. מסומנת כמקור 'ידני'.">
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const source = String(f.get("source") ?? "");
          start(async () => {
            const r = await addTransactionAction({
              date: String(f.get("date")), amount: String(f.get("amount")), description: String(f.get("description")), categoryId: String(f.get("categoryId") || "") || null,
              necessityLevel: String(f.get("necessity")), accountId: source.startsWith("acc:") ? source.slice(4) : null, cardId: source.startsWith("card:") ? source.slice(5) : null, isIncome: f.get("isIncome") === "on",
            });
            if (!r.ok) setError(r.error); else { setOpen(false); router.refresh(); }
          });
        }}>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="date">תאריך</Label><Input id="date" name="date" type="date" defaultValue={today} required /></div>
            <div className="space-y-1.5"><Label htmlFor="amount">סכום (₪)</Label><Input id="amount" name="amount" inputMode="decimal" required placeholder="0.00" dir="ltr" /></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="description">תיאור / בית עסק</Label><Input id="description" name="description" required /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="categoryId">קטגוריה</Label>
              <Select id="categoryId" name="categoryId"><option value="">דורש סיווג</option>{lk.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></div>
            <div className="space-y-1.5"><Label htmlFor="necessity">נחיצות</Label>
              <Select id="necessity" name="necessity" defaultValue="unreviewed">{Object.entries(NECESSITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="source">אמצעי תשלום</Label>
            <Select id="source" name="source"><option value="">מזומן / אחר</option>
              {lk.accounts.map((a) => <option key={a.id} value={`acc:${a.id}`}>{a.name}{a.last4 ? ` ·${a.last4}` : ""}</option>)}
              {lk.cards.map((c) => <option key={c.id} value={`card:${c.id}`}>{c.name}{c.last4 ? ` ·${c.last4}` : ""}</option>)}
            </Select></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isIncome" />זו הכנסה (לא הוצאה)</label>
          {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
          <Button type="submit" className="w-full" disabled={pending}>{pending ? "שומר..." : "שמירה"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
