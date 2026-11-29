import ExcelJS from "exceljs";
import { db } from "@/lib/db";
import { apiAuth } from "@/lib/auth/api";
import { buildReport } from "@/lib/data/reports";
import { todayIL } from "@/lib/core/dates";
import { minorToDecimalString } from "@/lib/core/money";
import { NECESSITY_LABEL } from "@/lib/labels";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await apiAuth();
  if (!ctx) return new Response("Unauthorized", { status: 401 });
  const period = new URL(req.url).searchParams.get("period") ?? todayIL().slice(0, 7);
  if (!/^\d{4}(-\d{2})?$/.test(period)) return new Response("Bad period", { status: 400 });
  const [y, m] = period.split("-").map(Number) as [number, number | undefined];
  const r = await buildReport(db, ctx.householdId, { year: y, month: m ?? null, today: todayIL() });
  const n = (minor: number) => Number(minorToDecimalString(minor));
  const wb = new ExcelJS.Workbook();
  const sum = wb.addWorksheet("סיכום", { views: [{ rightToLeft: true }] });
  sum.addRows([["דוח", period], ["מתאריך", r.start], ["עד תאריך", r.end], [], ["הכנסות", n(r.income)], ["הוצאות צרכניות", n(r.expenses)], ["נטו", n(r.net)], ["הפקדות לחיסכון", n(r.savingsDeposits)], ["החזרי הלוואות", n(r.loanPayments)], [],
    ...Object.entries(r.necessity).map(([k, v]) => [NECESSITY_LABEL[k] ?? k, n(v)])]);
  sum.getColumn(1).width = 24; sum.getColumn(2).width = 16;
  const cats = wb.addWorksheet("קטגוריות", { views: [{ rightToLeft: true }] });
  cats.addRow(["קטגוריה", "סכום", "אחוז"]).font = { bold: true };
  for (const c of r.categoryRows) cats.addRow([c.name, n(c.amountMinor), c.shareBps / 100]);
  cats.getColumn(1).width = 24;
  const months = wb.addWorksheet("חודשים", { views: [{ rightToLeft: true }] });
  months.addRow(["חודש", "הכנסות", "הוצאות", "נטו", "לא חיוני", "יש נתונים"]).font = { bold: true };
  for (const x of r.monthly) months.addRow([x.key, n(x.income), n(x.expenses), n(x.net), n(x.luxury), x.hasData ? "כן" : "לא"]);
  const pva = wb.addWorksheet("תקציב מול ביצוע", { views: [{ rightToLeft: true }] });
  pva.addRow(["תקציב", "מתוכנן", "בפועל", "ללא תקציב"]).font = { bold: true };
  for (const p of r.planVsActual) pva.addRow([p.name, n(p.planned), n(p.actual), n(p.unbudgeted)]);
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="report-${period}.xlsx"`, "Cache-Control": "no-store" } });
}
