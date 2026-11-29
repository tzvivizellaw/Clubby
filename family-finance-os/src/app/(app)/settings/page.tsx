import Link from "next/link";
import { requireAuth } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTimeHe } from "@/lib/core/dates";
import { NECESSITY_LABEL, ROLE_LABEL } from "@/lib/labels";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/app/action-button";
import { deleteRuleAction } from "@/app/(app)/actions";
import { CategoryManager, DangerZone, MemberManager, MfaManager, PoliciesForm, RuleForm } from "@/components/app/settings-forms";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const ctx = await requireAuth();
  const [household, members, categories, rules, user, audit] = await Promise.all([
    db.household.findUniqueOrThrow({ where: { id: ctx.householdId } }),
    db.householdMember.findMany({ where: { householdId: ctx.householdId }, include: { user: { select: { email: true } } }, orderBy: { createdAt: "asc" } }),
    db.category.findMany({ where: { householdId: ctx.householdId }, orderBy: [{ kind: "asc" }, { sortOrder: "asc" }] }),
    db.classificationRule.findMany({ where: { householdId: ctx.householdId, isActive: true }, include: { setCategory: true }, orderBy: { priority: "asc" } }),
    db.user.findUniqueOrThrow({ where: { id: ctx.userId } }),
    db.auditLog.findMany({ where: { householdId: ctx.householdId }, orderBy: { createdAt: "desc" }, take: 15 }),
  ]);
  const isAdmin = ctx.role === "OWNER" || ctx.role === "ADMIN";
  const catOpts = categories.filter((c) => !c.isArchived).map((c) => ({ id: c.id, name: c.name }));

  return (
    <div className="space-y-4">
      <div><h1 className="text-xl font-bold sm:text-2xl">הגדרות</h1><p className="text-xs text-muted-foreground">{household.name} · התפקיד שלך: {ROLE_LABEL[ctx.role]}</p></div>
      <nav className="flex flex-wrap gap-2 text-sm">
        {[["#members", "משתמשים והרשאות"], ["/accounts", "חיבור חשבונות וכרטיסים"], ["/settings/import", "יבוא CSV"], ["#categories", "קטגוריות"], ["#rules", "כללי סיווג"], ["/budgets", "תקציבים"], ["#policies", "מדיניות, התראות ופרטיות"], ["#security", "אבטחה"], ["#data", "ייצוא ומחיקה"]].map(([h, l]) => <Link key={h} href={h!} className="rounded-full border bg-card px-3 py-1 hover:bg-secondary">{l}</Link>)}
      </nav>

      <Card id="members">
        <CardHeader><CardTitle>משתמשים והרשאות</CardTitle><CardDescription>בני משפחה יכולים להיות משתמשים או רק שיוך לעסקאות ותקציבים. צפייה בלבד = ללא עריכה.</CardDescription></CardHeader>
        <CardContent><MemberManager members={members.map((m) => ({ id: m.id, name: m.displayName, role: m.role, email: m.user?.email ?? null }))} canManage={isAdmin} isOwner={ctx.role === "OWNER"} /></CardContent>
      </Card>

      <Card id="categories">
        <CardHeader><CardTitle>קטגוריות</CardTitle><CardDescription>רמת הנחיצות ברירת המחדל משמשת להצעת סיווג. &quot;בזבוז&quot; אינו ניתן כברירת מחדל.</CardDescription></CardHeader>
        <CardContent><CategoryManager canManage={isAdmin} categories={categories.map((c) => ({ id: c.id, name: c.name, color: c.color, kind: c.kind, defaultNecessity: c.defaultNecessity, isArchived: c.isArchived, system: !!c.systemKey }))} /></CardContent>
      </Card>

      <Card id="rules">
        <CardHeader><CardTitle>כללי סיווג אישיים</CardTitle><CardDescription>סדר עדיפויות: תיקון ידני ← כלל אישי ← בית עסק מוכר ← כלל מערכת ← AI ← &quot;דורש סיווג&quot;.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          <ul className="divide-y text-sm">
            {rules.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><b>{r.name}</b> · {r.matchField === "MERCHANT" ? "בית עסק" : "תיאור"} {r.matchType === "EQUALS" ? "שווה ל" : r.matchType === "STARTS_WITH" ? "מתחיל ב" : "מכיל"} &quot;{r.pattern}&quot; → {r.setCategory?.name ?? "—"}{r.setNecessity ? ` · ${NECESSITY_LABEL[r.setNecessity]}` : ""}
                  {r.setNecessity === "waste" ? <Badge variant="destructive" className="mr-1">אושר {formatDateTimeHe(r.approvedAt)}</Badge> : null}</span>
                {ctx.role !== "VIEWER" ? <ActionButton size="sm" variant="ghost" action={deleteRuleAction.bind(null, r.id)} confirm="להשבית את הכלל?">השבתה</ActionButton> : null}
              </li>
            ))}
            {rules.length === 0 ? <li className="py-2 text-muted-foreground">אין כללים אישיים. אפשר ליצור כלל גם ישירות מתיקון סיווג של עסקה.</li> : null}
          </ul>
          {ctx.role !== "VIEWER" ? <RuleForm categories={catOpts} /> : null}
        </CardContent>
      </Card>

      <Card id="policies">
        <CardHeader><CardTitle>מדיניות חישוב, התראות ופרטיות</CardTitle></CardHeader>
        <CardContent>
          <PoliciesForm canManage={isAdmin} value={{ installmentPolicy: household.installmentPolicy, refundPolicy: household.refundPolicy, lowBalance: String(household.lowBalanceThresholdMinor / 100), aiConsent: household.aiConsent }} />
        </CardContent>
      </Card>

      <Card id="security">
        <CardHeader><CardTitle>אבטחה</CardTitle><CardDescription>אימות דו-שלבי (TOTP) באמצעות אפליקציית אימות.</CardDescription></CardHeader>
        <CardContent><MfaManager enabled={user.mfaEnabled} /></CardContent>
      </Card>

      <Card id="data">
        <CardHeader><CardTitle>ייצוא ומחיקת נתונים</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm"><a href="/api/export/all">ייצוא מלא (JSON)</a></Button>
            <Button asChild variant="outline" size="sm"><a href="/api/export/transactions?format=xlsx">כל העסקאות (Excel)</a></Button>
          </div>
          {ctx.role === "OWNER" ? <DangerZone householdName={household.name} /> : <p className="text-xs text-muted-foreground">מחיקת משק הבית זמינה לבעלים בלבד.</p>}
          <div>
            <div className="mb-1 text-sm font-medium">פעולות אחרונות ביומן הביקורת</div>
            <ul className="space-y-1 text-xs text-muted-foreground">{audit.map((a) => <li key={a.id}>{formatDateTimeHe(a.createdAt)} · {a.action} · {a.entityType}</li>)}</ul>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
