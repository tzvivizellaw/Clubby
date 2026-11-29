"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { addCategoryAction, addMemberAction, confirmMfaAction, createRuleAction, deleteHouseholdAction, disableMfaAction, setMemberRoleAction, startMfaAction, updateCategoryAction, updatePoliciesAction } from "@/app/(app)/actions";
import { NECESSITY_LABEL, ROLE_LABEL } from "@/lib/labels";

function useRun() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, ok = "נשמר", after?: () => void) => start(async () => { const r = await fn(); setMsg(r.ok ? { ok: true, text: ok } : { ok: false, text: r.error ?? "שגיאה" }); if (r.ok) after?.(); router.refresh(); });
  const Msg = () => (msg ? <span role="status" className={`text-xs ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</span> : null);
  return { run, pending, Msg };
}

export function MemberManager({ members, canManage, isOwner }: { members: { id: string; name: string; role: string; email: string | null }[]; canManage: boolean; isOwner: boolean }) {
  const r = useRun();
  return (
    <div className="space-y-3">
      <ul className="divide-y text-sm">
        {members.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>{m.name}{m.email ? <span className="text-xs text-muted-foreground"> · {m.email}</span> : <span className="text-xs text-muted-foreground"> · ללא חשבון משתמש</span>}</span>
            {isOwner && m.role !== "OWNER" ? (
              <Select className="h-8 w-36" defaultValue={m.role} onChange={(e) => r.run(() => setMemberRoleAction(m.id, e.target.value))} aria-label="תפקיד">
                {["ADMIN", "MEMBER", "VIEWER"].map((k) => <option key={k} value={k}>{ROLE_LABEL[k]}</option>)}
              </Select>
            ) : <span className="text-xs">{ROLE_LABEL[m.role]}</span>}
          </li>
        ))}
      </ul>
      {canManage ? (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const form = e.currentTarget; r.run(() => addMemberAction({ displayName: String(f.get("name")), role: String(f.get("role")) }), "נוסף", () => form.reset()); }}>
          <Input name="name" placeholder="שם בן משפחה" required className="w-44" />
          <Select name="role" className="w-36" defaultValue="VIEWER">{["ADMIN", "MEMBER", "VIEWER"].map((k) => <option key={k} value={k}>{ROLE_LABEL[k]}</option>)}</Select>
          <Button size="sm" type="submit" disabled={r.pending}>הוספה</Button><r.Msg />
        </form>
      ) : null}
      <p className="text-xs text-muted-foreground">הזמנת בן משפחה כמשתמש עם התחברות נפרדת דורשת שליחת הזמנה (דוא״ל) — טרם מומשה; כרגע ניתן לשייך עסקאות ותקציבים לבן משפחה.</p>
    </div>
  );
}

export function CategoryManager({ categories, canManage }: { categories: { id: string; name: string; color: string; kind: string; defaultNecessity: string; isArchived: boolean; system: boolean }[]; canManage: boolean }) {
  const r = useRun();
  const kindLabel: Record<string, string> = { EXPENSE: "הוצאה", INCOME: "הכנסה", TRANSFER: "העברה", SAVINGS: "חיסכון" };
  return (
    <div className="space-y-3">
      <ul className="grid gap-2 text-sm sm:grid-cols-2">
        {categories.map((c) => (
          <li key={c.id} className={`flex items-center justify-between gap-2 rounded-md border p-2 ${c.isArchived ? "opacity-50" : ""}`}>
            <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: c.color }} />{c.name}<span className="text-[11px] text-muted-foreground">{kindLabel[c.kind]}</span></span>
            {canManage && c.kind === "EXPENSE" ? (
              <span className="flex items-center gap-1">
                <Select className="h-7 w-24 px-1 text-xs" defaultValue={c.defaultNecessity} aria-label="נחיצות" onChange={(e) => r.run(() => updateCategoryAction({ id: c.id, name: c.name, defaultNecessity: e.target.value, isArchived: c.isArchived }))}>
                  {["essential", "discretionary", "unreviewed"].map((k) => <option key={k} value={k}>{NECESSITY_LABEL[k]}</option>)}
                </Select>
                {!c.system ? <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => r.run(() => updateCategoryAction({ id: c.id, name: c.name, defaultNecessity: c.defaultNecessity, isArchived: !c.isArchived }))}>{c.isArchived ? "שחזור" : "ארכיון"}</Button> : null}
              </span>
            ) : <span className="text-[11px] text-muted-foreground">{NECESSITY_LABEL[c.defaultNecessity]}</span>}
          </li>
        ))}
      </ul>
      {canManage ? (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const form = e.currentTarget; r.run(() => addCategoryAction({ name: String(f.get("name")), kind: String(f.get("kind")), defaultNecessity: String(f.get("necessity")), color: String(f.get("color")) }), "נוספה", () => form.reset()); }}>
          <Input name="name" placeholder="קטגוריה חדשה" required className="w-44" />
          <Select name="kind" className="w-28"><option value="EXPENSE">הוצאה</option><option value="INCOME">הכנסה</option><option value="SAVINGS">חיסכון</option></Select>
          <Select name="necessity" className="w-28">{["essential", "discretionary", "unreviewed"].map((k) => <option key={k} value={k}>{NECESSITY_LABEL[k]}</option>)}</Select>
          <input type="color" name="color" defaultValue="#64748b" className="h-10 w-12 rounded-md border" aria-label="צבע" />
          <Button size="sm" type="submit" disabled={r.pending}>הוספה</Button><r.Msg />
        </form>
      ) : null}
    </div>
  );
}

export function RuleForm({ categories }: { categories: { id: string; name: string }[] }) {
  const r = useRun();
  const [necessity, setNecessity] = useState("");
  return (
    <form className="grid gap-2 rounded-md bg-secondary/50 p-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(e) => {
      e.preventDefault(); const f = new FormData(e.currentTarget); const form = e.currentTarget;
      r.run(() => createRuleAction({ name: String(f.get("name")), pattern: String(f.get("pattern")), matchField: String(f.get("matchField")), matchType: String(f.get("matchType")), setCategoryId: String(f.get("categoryId") || "") || null, setNecessity: necessity || null, approveWaste: f.get("approveWaste") === "on" }), "הכלל נוצר והוחל על עסקאות שלא תוקנו ידנית", () => form.reset());
    }}>
      <div className="space-y-1"><Label className="text-xs">שם הכלל</Label><Input name="name" required placeholder='למשל: "כל קנייה בזארה — ביגוד"' /></div>
      <div className="space-y-1"><Label className="text-xs">תבנית</Label><Input name="pattern" required placeholder="טקסט לחיפוש" /></div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1"><Label className="text-xs">שדה</Label><Select name="matchField"><option value="MERCHANT">בית עסק</option><option value="DESCRIPTION">תיאור מקורי</option></Select></div>
        <div className="space-y-1"><Label className="text-xs">התאמה</Label><Select name="matchType"><option value="CONTAINS">מכיל</option><option value="EQUALS">שווה</option><option value="STARTS_WITH">מתחיל ב</option></Select></div>
      </div>
      <div className="space-y-1"><Label className="text-xs">קטגוריה</Label><Select name="categoryId"><option value="">ללא שינוי</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></div>
      <div className="space-y-1"><Label className="text-xs">נחיצות</Label><Select value={necessity} onChange={(e) => setNecessity(e.target.value)}><option value="">לפי הקטגוריה</option>{Object.entries(NECESSITY_LABEL).filter(([k]) => k !== "unreviewed").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></div>
      {necessity === "waste" ? <label className="flex items-start gap-2 rounded bg-amber-50 p-2 text-xs text-amber-900"><input type="checkbox" name="approveWaste" className="mt-0.5" />אני מאשר/ת שעסקאות תואמות יסומנו אוטומטית כבזבוז</label> : null}
      <div className="flex items-end gap-2"><Button type="submit" size="sm" disabled={r.pending}>יצירת כלל</Button><r.Msg /></div>
    </form>
  );
}

export function PoliciesForm({ value, canManage }: { value: { installmentPolicy: string; refundPolicy: string; lowBalance: string; aiConsent: boolean }; canManage: boolean }) {
  const r = useRun();
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); r.run(() => updatePoliciesAction({ installmentPolicy: String(f.get("installmentPolicy")), refundPolicy: String(f.get("refundPolicy")), lowBalance: String(f.get("lowBalance")), aiConsent: f.get("aiConsent") === "on" })); }}>
      <div className="space-y-1"><Label>עסקאות בתשלומים — אופן זקיפה לתקציב</Label><Select name="installmentPolicy" defaultValue={value.installmentPolicy} disabled={!canManage}><option value="FULL_AT_PURCHASE">מלוא הסכום במועד הרכישה</option><option value="PER_INSTALLMENT">כל תשלום במועד החיוב שלו</option></Select></div>
      <div className="space-y-1"><Label>החזר כספי — קיזוז</Label><Select name="refundPolicy" defaultValue={value.refundPolicy} disabled={!canManage}><option value="OFFSET_ORIGINAL_PERIOD">בתקופה ובקטגוריה של העסקה המקורית</option><option value="OFFSET_REFUND_PERIOD">בתקופה שבה התקבל הזיכוי</option></Select></div>
      <div className="space-y-1"><Label>התראת יתרה צפויה נמוכה מתחת ל- (₪)</Label><Input name="lowBalance" defaultValue={value.lowBalance} dir="ltr" disabled={!canManage} /></div>
      <div className="space-y-1">
        <Label>סיווג באמצעות AI</Label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="aiConsent" defaultChecked={value.aiConsent} disabled={!canManage} className="mt-1" />
          <span>אני מסכים/ה לשליחת תיאורי עסקאות (ללא מספרי חשבון) לספק AI לצורך הצעת סיווג.<span className="block text-xs text-muted-foreground">כרגע לא הוגדר ספק AI — גם בהסכמה לא נשלח מידע. בחירת ספק ומדיניות פרטיות טעונות אישורכם.</span></span></label>
      </div>
      {canManage ? <div className="flex items-center gap-2"><Button size="sm" type="submit" disabled={r.pending}>שמירה</Button><r.Msg /></div> : null}
    </form>
  );
}

export function MfaManager({ enabled }: { enabled: boolean }) {
  const r = useRun();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  if (enabled) return (
    <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-emerald-700">אימות דו-שלבי פעיל.</span>
      <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="סיסמה לביטול" className="w-44" dir="ltr" />
      <Button size="sm" variant="outline" disabled={r.pending || !pw} onClick={() => r.run(() => disableMfaAction(pw), "בוטל")}>ביטול MFA</Button><r.Msg /></div>
  );
  return (
    <div className="space-y-2 text-sm">
      {!setup ? <Button size="sm" onClick={async () => { const res = await startMfaAction(); if (res.ok && res.data) setSetup(res.data); }}>הפעלת אימות דו-שלבי</Button> : (
        <>
          <p>הוסיפו את המפתח לאפליקציית האימות (Google Authenticator, Microsoft Authenticator וכד׳):</p>
          <code className="block break-all rounded bg-secondary p-2 text-xs" dir="ltr">{setup.secret}</code>
          <a className="text-xs text-primary underline" href={setup.uri}>פתיחה באפליקציית אימות במכשיר זה</a>
          <div className="flex gap-2"><Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="קוד בן 6 ספרות" className="w-40" dir="ltr" inputMode="numeric" /><Button size="sm" disabled={r.pending} onClick={() => r.run(() => confirmMfaAction(code), "הופעל")}>אישור</Button></div>
        </>
      )}
      <r.Msg />
    </div>
  );
}

export function DangerZone({ householdName }: { householdName: string }) {
  const [pw, setPw] = useState("");
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2 rounded-md border border-red-200 bg-red-50/50 p-3 text-sm">
      <div className="font-medium text-red-700">מחיקת כל נתוני משק הבית</div>
      <p className="text-xs text-muted-foreground">פעולה בלתי הפיכה: כל העסקאות, התקציבים, החיבורים ויומן הביקורת יימחקו. מומלץ לייצא קודם. הקלידו את שם משק הבית: <b>{householdName}</b></p>
      <div className="flex flex-wrap gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="שם משק הבית" className="w-56" />
        <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="סיסמה" className="w-40" dir="ltr" />
        <Button variant="destructive" size="sm" disabled={pending || name !== householdName || !pw} onClick={() => start(async () => { const r = await deleteHouseholdAction({ password: pw, confirmName: name }); if (r.ok) window.location.href = "/login"; else setErr(r.error); })}>מחיקה לצמיתות</Button>
      </div>
      {err ? <p className="text-xs text-red-600">{err}</p> : null}
    </div>
  );
}
