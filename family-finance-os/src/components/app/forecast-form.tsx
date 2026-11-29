"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { addForecastEntryAction } from "@/app/(app)/actions";
import { FREQ_LABEL } from "@/lib/labels";

export function ForecastEntryForm({ accounts, today }: { accounts: { id: string; name: string }[]; today: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Card>
      <CardHeader><CardTitle>הכנסה צפויה / הוצאה מתוכננת</CardTitle></CardHeader>
      <CardContent>
        <form className="space-y-2" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          start(async () => {
            const r = await addForecastEntryAction({ date: String(f.get("date")), amount: String(f.get("amount")), description: String(f.get("description")), isIncome: f.get("dir") === "in", frequency: (String(f.get("frequency") || "") || null) as never, accountId: String(f.get("accountId") || "") || null });
            setMsg(r.ok ? "נוסף" : r.error);
            if (r.ok) { (e.target as HTMLFormElement).reset(); router.refresh(); }
          });
        }}>
          <div className="grid grid-cols-2 gap-2">
            <Select name="dir" aria-label="כיוון"><option value="out">תשלום</option><option value="in">תקבול</option></Select>
            <Input name="amount" required dir="ltr" inputMode="decimal" placeholder="סכום" aria-label="סכום" />
          </div>
          <Input name="description" required placeholder="תיאור" aria-label="תיאור" />
          <div className="grid grid-cols-2 gap-2">
            <Input name="date" type="date" defaultValue={today} required aria-label="תאריך" />
            <Select name="frequency" aria-label="תדירות"><option value="">חד-פעמי</option>{Object.entries(FREQ_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          </div>
          <div className="space-y-1"><Label htmlFor="accountId" className="text-xs">חשבון</Label><Select id="accountId" name="accountId"><option value="">—</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></div>
          <Button type="submit" size="sm" className="w-full" disabled={pending}>הוספה</Button>
          {msg ? <p className="text-xs">{msg}</p> : null}
        </form>
      </CardContent>
    </Card>
  );
}
