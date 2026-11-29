"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { createBudgetAction, setMinSavingsAction, upsertAllocationAction } from "@/app/(app)/actions";

export function AllocationEditor({ budgetId, categoryId, plannedMinor, rollover, compact }: { budgetId: string; categoryId: string; plannedMinor: number; rollover: boolean; compact?: boolean }) {
  const [v, setV] = useState(plannedMinor ? String(plannedMinor / 100) : "");
  const [roll, setRoll] = useState(rollover);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const dirty = v !== (plannedMinor ? String(plannedMinor / 100) : "") || roll !== rollover;
  const save = () => start(async () => { const r = await upsertAllocationAction({ budgetId, categoryId, planned: v || "0", rollover: roll }); setErr(r.ok ? null : r.error); router.refresh(); });
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} dir="ltr" inputMode="decimal" className="h-8 w-24 px-2" aria-label="סכום מתוכנן" placeholder="0" />
      {!compact ? <label className="flex items-center gap-1 text-[11px] text-muted-foreground" title="העברת יתרה לחודש הבא"><input type="checkbox" checked={roll} onChange={(e) => setRoll(e.target.checked)} />העברה</label> : null}
      {dirty ? <Button size="sm" className="h-8" disabled={pending} onClick={save}>{compact ? "הוספה" : "שמירה"}</Button> : null}
      {err ? <span className="text-xs text-red-600">{err}</span> : null}
    </span>
  );
}

export function MinSavingsEditor({ budgetId, value }: { budgetId: string; value: number | null }) {
  const [v, setV] = useState(value ? String(value / 100) : "");
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">סכום מינימלי לחיסכון החודש:</span>
      <Input value={v} onChange={(e) => setV(e.target.value)} dir="ltr" inputMode="decimal" className="h-8 w-28" aria-label="חיסכון מינימלי" />
      <Button size="sm" variant="outline" className="h-8" disabled={pending} onClick={() => start(async () => { await setMinSavingsAction(budgetId, v); router.refresh(); })}>שמירה</Button>
    </div>
  );
}

export function CreateBudgetForm({ year, month, hasMonthly, members, memberId }: { year: number; month: number; hasMonthly: boolean; members: { id: string; name: string }[]; memberId: string | null }) {
  const [type, setType] = useState<"MONTHLY" | "YEARLY" | "ONE_TIME">(hasMonthly ? "ONE_TIME" : "MONTHLY");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Card>
      <CardHeader><CardTitle>תקציב חדש</CardTitle><CardDescription>חודשי (עם העתקה מהחודש הקודם והעברת יתרות), שנתי, או לאירוע חד-פעמי. ניתן להגדיר לבן משפחה.</CardDescription></CardHeader>
      <CardContent>
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          start(async () => {
            const r = await createBudgetAction({ periodType: type, year: Number(f.get("year")), month: type === "MONTHLY" ? Number(f.get("month")) : null, name: String(f.get("name") ?? "") || undefined,
              startDate: String(f.get("startDate") ?? "") || undefined, endDate: String(f.get("endDate") ?? "") || undefined, memberId: String(f.get("memberId") || "") || null, copyPrevious: f.get("copy") === "on", minSavings: String(f.get("minSavings") ?? "") || undefined });
            setMsg(r.ok ? "נוצר" : r.error);
            if (r.ok) router.refresh();
          });
        }}>
          <div className="space-y-1.5"><Label>סוג</Label><Select value={type} onChange={(e) => setType(e.target.value as never)}><option value="MONTHLY">חודשי</option><option value="YEARLY">שנתי</option><option value="ONE_TIME">אירוע חד-פעמי</option></Select></div>
          <div className="space-y-1.5"><Label htmlFor="year">שנה</Label><Input id="year" name="year" type="number" defaultValue={year} /></div>
          {type === "MONTHLY" ? <div className="space-y-1.5"><Label htmlFor="month">חודש</Label><Input id="month" name="month" type="number" min={1} max={12} defaultValue={month} /></div> : null}
          {type === "ONE_TIME" ? (
            <>
              <div className="space-y-1.5"><Label htmlFor="name">שם האירוע</Label><Input id="name" name="name" required placeholder="למשל: בר מצווה" /></div>
              <div className="space-y-1.5"><Label htmlFor="startDate">מתאריך</Label><Input id="startDate" name="startDate" type="date" required /></div>
              <div className="space-y-1.5"><Label htmlFor="endDate">עד תאריך</Label><Input id="endDate" name="endDate" type="date" required /></div>
            </>
          ) : null}
          <div className="space-y-1.5"><Label htmlFor="memberId">בן משפחה</Label><Select id="memberId" name="memberId" defaultValue={memberId ?? ""}><option value="">כל המשפחה</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></div>
          {type === "MONTHLY" ? (
            <>
              <div className="space-y-1.5"><Label htmlFor="minSavings">חיסכון מינימלי</Label><Input id="minSavings" name="minSavings" dir="ltr" inputMode="decimal" /></div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="copy" defaultChecked />העתקה מהחודש הקודם</label>
            </>
          ) : null}
          <div className="flex items-end gap-2"><Button type="submit" disabled={pending}>יצירה</Button>{msg ? <span className="text-xs">{msg}</span> : null}</div>
        </form>
      </CardContent>
    </Card>
  );
}
