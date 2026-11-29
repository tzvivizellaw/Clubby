"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { addLoanAction, addSavingsGoalAction, updateSavingsGoalAction } from "@/app/(app)/actions";

function useForm() {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return { msg, pending, submit: (fn: () => Promise<{ ok: boolean; error?: string }>, form: HTMLFormElement) => start(async () => { const r = await fn(); setMsg(r.ok ? "נשמר" : r.error ?? "שגיאה"); if (r.ok) { form.reset(); router.refresh(); } }) };
}

export function LoanForm() {
  const f = useForm();
  return (
    <details><summary className="cursor-pointer text-primary">הוספת הלוואה</summary>
      <form className="mt-2 grid grid-cols-2 gap-2" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); f.submit(() => addLoanAction({ name: String(d.get("name")), lender: String(d.get("lender")), loanType: String(d.get("loanType")) as never, principal: String(d.get("principal")), outstanding: String(d.get("outstanding")), monthlyPayment: String(d.get("monthly")), annualRate: String(d.get("rate") ?? ""), paymentDay: Number(d.get("day")), startDate: String(d.get("start")), endDate: String(d.get("end") || "") || undefined }), e.currentTarget); }}>
        <Input name="name" placeholder="שם" required /><Input name="lender" placeholder="גוף מלווה" required />
        <Select name="loanType"><option value="LOAN">הלוואה</option><option value="MORTGAGE">משכנתא</option></Select>
        <Input name="principal" placeholder="סכום מקורי" dir="ltr" required /><Input name="outstanding" placeholder="יתרה" dir="ltr" required /><Input name="monthly" placeholder="החזר חודשי" dir="ltr" required />
        <Input name="rate" placeholder="ריבית שנתית %" dir="ltr" /><Input name="day" type="number" min={1} max={28} placeholder="יום חיוב" required />
        <Input name="start" type="date" required aria-label="תחילה" /><Input name="end" type="date" aria-label="סיום" />
        <Button type="submit" size="sm" disabled={f.pending}>הוספה</Button>{f.msg ? <span className="text-xs">{f.msg}</span> : null}
      </form>
    </details>
  );
}

export function SavingsGoalForm() {
  const f = useForm();
  return (
    <details><summary className="cursor-pointer text-primary">יעד חיסכון חדש</summary>
      <form className="mt-2 grid grid-cols-2 gap-2" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); f.submit(() => addSavingsGoalAction({ name: String(d.get("name")), target: String(d.get("target")), current: String(d.get("current") || "0"), targetDate: String(d.get("date") || "") || undefined }), e.currentTarget); }}>
        <Input name="name" placeholder="שם היעד" required /><Input name="target" placeholder="סכום יעד" dir="ltr" required />
        <Input name="current" placeholder="נצבר עד כה" dir="ltr" /><Input name="date" type="date" aria-label="תאריך יעד" />
        <Button type="submit" size="sm" disabled={f.pending}>הוספה</Button>{f.msg ? <span className="text-xs">{f.msg}</span> : null}
      </form>
    </details>
  );
}

export function GoalUpdate({ id, current }: { id: string; current: number }) {
  const [v, setV] = useState(String(current / 100));
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <span className="flex items-center gap-1">
      <Input value={v} onChange={(e) => setV(e.target.value)} className="h-7 w-24 px-2 text-xs" dir="ltr" aria-label="נצבר" />
      <Button size="sm" variant="ghost" className="h-7" disabled={pending} onClick={() => start(async () => { await updateSavingsGoalAction(id, v); router.refresh(); })}>עדכון</Button>
    </span>
  );
}
