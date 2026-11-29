"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { addManualAccountAction, updateAccountMetaAction, updateBalanceAction } from "@/app/(app)/actions";
import { OWNERSHIP_LABEL } from "@/lib/labels";

type Opt = { id: string; name: string };

export function AccountForms({ institutions, accounts, members }: { institutions: (Opt & { type: string })[]; accounts: Opt[]; members: Opt[] }) {
  const [kind, setKind] = useState<"account" | "card">("account");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Card>
      <CardHeader><CardTitle>הוספת חשבון או כרטיס ידני</CardTitle><CardDescription>לשימוש עם יבוא CSV. אין צורך (ואין אפשרות) להזין סיסמאות או מספר כרטיס מלא — רק 4 ספרות אחרונות.</CardDescription></CardHeader>
      <CardContent>
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          start(async () => {
            const r = await addManualAccountAction({ kind, name: String(f.get("name")), institutionId: String(f.get("institutionId")), last4: String(f.get("last4") ?? ""), ownership: String(f.get("ownership") ?? "JOINT") as never,
              billingDay: f.get("billingDay") ? Number(f.get("billingDay")) : null, settlementAccountId: String(f.get("settlementAccountId") || "") || null, balance: String(f.get("balance") ?? ""), ownerMemberId: String(f.get("ownerMemberId") || "") || null });
            setMsg(r.ok ? "נוסף" : r.error);
            if (r.ok) { (e.target as HTMLFormElement).reset(); router.refresh(); }
          });
        }}>
          <div className="space-y-1.5"><Label>סוג</Label><Select value={kind} onChange={(e) => setKind(e.target.value as "account" | "card")}><option value="account">חשבון בנק</option><option value="card">כרטיס אשראי</option></Select></div>
          <div className="space-y-1.5"><Label htmlFor="name">שם</Label><Input id="name" name="name" required /></div>
          <div className="space-y-1.5"><Label htmlFor="institutionId">מוסד</Label><Select id="institutionId" name="institutionId" required>{institutions.filter((i) => (kind === "account" ? i.type !== "CARD_ISSUER" : i.type !== "BANK")).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select></div>
          <div className="space-y-1.5"><Label htmlFor="last4">4 ספרות אחרונות</Label><Input id="last4" name="last4" inputMode="numeric" pattern="\d{4}" maxLength={4} dir="ltr" /></div>
          <div className="space-y-1.5"><Label htmlFor="ownerMemberId">{kind === "account" ? "בעלים" : "מחזיק/ה"}</Label><Select id="ownerMemberId" name="ownerMemberId"><option value="">—</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></div>
          {kind === "account" ? (
            <>
              <div className="space-y-1.5"><Label htmlFor="ownership">בעלות</Label><Select id="ownership" name="ownership">{Object.entries(OWNERSHIP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></div>
              <div className="space-y-1.5"><Label htmlFor="balance">יתרה נוכחית (אופציונלי)</Label><Input id="balance" name="balance" inputMode="decimal" dir="ltr" placeholder="ריק = לא ידוע" /></div>
            </>
          ) : (
            <>
              <div className="space-y-1.5"><Label htmlFor="billingDay">יום חיוב</Label><Input id="billingDay" name="billingDay" type="number" min={1} max={28} /></div>
              <div className="space-y-1.5"><Label htmlFor="settlementAccountId">חשבון לחיוב</Label><Select id="settlementAccountId" name="settlementAccountId"><option value="">—</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></div>
            </>
          )}
          <div className="flex items-end gap-2"><Button type="submit" disabled={pending}>הוספה</Button>{msg ? <span className="text-xs">{msg}</span> : null}</div>
        </form>
      </CardContent>
    </Card>
  );
}

export function OwnershipEditor({ kind, id, ownership, ownerMemberId, members, manualBalance }: { kind: "account" | "card"; id: string; ownership?: string; ownerMemberId: string | null; members: Opt[]; manualBalance?: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();
  const [own, setOwn] = useState(ownership ?? "JOINT");
  const [member, setMember] = useState(ownerMemberId ?? "");
  const [balance, setBalance] = useState("");
  return (
    <details className="pt-1 text-xs">
      <summary className="cursor-pointer text-muted-foreground">עריכה</summary>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {kind === "account" ? <Select value={own} onChange={(e) => setOwn(e.target.value)} aria-label="בעלות">{Object.entries(OWNERSHIP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select> : null}
        <Select value={member} onChange={(e) => setMember(e.target.value)} aria-label="בן משפחה"><option value="">—</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
        <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => { const r = await updateAccountMetaAction({ kind, id, ownership: own, ownerMemberId: member || null }); setMsg(r.ok ? "נשמר" : r.error); router.refresh(); })}>שמירה</Button>
        {manualBalance ? (
          <div className="col-span-2 flex gap-2">
            <Input value={balance} onChange={(e) => setBalance(e.target.value)} placeholder="עדכון יתרה ידני" dir="ltr" inputMode="decimal" />
            <Button size="sm" variant="outline" disabled={pending || !balance} onClick={() => start(async () => { const r = await updateBalanceAction(id, balance); setMsg(r.ok ? "היתרה עודכנה" : r.error); router.refresh(); })}>עדכון</Button>
          </div>
        ) : null}
        {msg ? <span className="col-span-2">{msg}</span> : null}
      </div>
    </details>
  );
}
