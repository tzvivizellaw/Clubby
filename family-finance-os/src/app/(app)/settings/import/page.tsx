import { requireAuth } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTimeHe } from "@/lib/core/dates";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CsvImportForm } from "@/components/app/csv-import-form";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const ctx = await requireAuth();
  const [accounts, cards, batches] = await Promise.all([
    db.financialAccount.findMany({ where: { householdId: ctx.householdId } }),
    db.paymentCard.findMany({ where: { householdId: ctx.householdId } }),
    db.importBatch.findMany({ where: { householdId: ctx.householdId }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  return (
    <div className="space-y-4">
      <div><h1 className="text-xl font-bold sm:text-2xl">יבוא CSV</h1><p className="text-xs text-muted-foreground">ייבוא פירוט מהבנק או מחברת האשראי. יבוא חוזר של אותו קובץ לא יוצר כפילויות.</p></div>
      <Card>
        <CardHeader><CardTitle>העלאת קובץ</CardTitle>
          <CardDescription>עמודות נתמכות (עברית או אנגלית): תאריך / תאריך עסקה, תאריך חיוב, תיאור / בית עסק, סכום / סכום חיוב, או חובה + זכות, מטבע, סכום מקורי, מספר תשלום, מספר תשלומים, אסמכתא, סטטוס. תאריכים: dd/mm/yyyy או yyyy-mm-dd.</CardDescription></CardHeader>
        <CardContent>
          {ctx.role === "VIEWER" ? <p className="text-sm text-muted-foreground">אין הרשאה ליבוא.</p> :
            <CsvImportForm targets={[...accounts.map((a) => ({ value: `acc:${a.id}`, label: `חשבון: ${a.name}${a.last4 ? ` ·${a.last4}` : ""}` })), ...cards.map((c) => ({ value: `card:${c.id}`, label: `כרטיס: ${c.name}${c.last4 ? ` ·${c.last4}` : ""}` }))]} />}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>יבואים קודמים</CardTitle></CardHeader>
        <CardContent>
          <table className="w-full text-sm"><thead className="text-xs text-muted-foreground"><tr className="[&>th]:text-right"><th>קובץ</th><th>מועד</th><th>שורות</th><th>חדשות</th><th>כפולות</th><th>שגיאות</th></tr></thead>
            <tbody>{batches.map((b) => <tr key={b.id} className="border-t [&>td]:py-1.5"><td>{b.fileName}</td><td>{formatDateTimeHe(b.createdAt)}</td><td>{b.rowCount}</td><td>{b.createdCount}</td><td>{b.duplicateCount}</td><td>{b.errorCount}</td></tr>)}</tbody>
          </table>
          {batches.length === 0 ? <p className="text-sm text-muted-foreground">אין</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}
