import ExcelJS from "exceljs";
import { db } from "@/lib/db";
import { apiAuth, safeCell } from "@/lib/auth/api";
import { buildTxWhere, type TxFilters } from "@/lib/data/tx-query";
import { toISODate } from "@/lib/core/dates";
import { minorToDecimalString } from "@/lib/core/money";
import { audit } from "@/lib/data/household";
import { CLASS_SOURCE_LABEL, NECESSITY_LABEL, SOURCE_LABEL, TX_STATUS_LABEL, TX_TYPE_LABEL } from "@/lib/labels";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await apiAuth();
  if (!ctx) return new Response("Unauthorized", { status: 401 });
  const url = new URL(req.url);
  const f = Object.fromEntries(url.searchParams) as TxFilters & { format?: string };
  const rows = await db.transaction.findMany({ where: buildTxWhere(ctx.householdId, f), orderBy: { transactionDate: "desc" }, include: { category: true, account: true, card: true, member: true }, take: 50_000 });
  const header = ["תאריך עסקה", "תאריך חיוב", "בית עסק / תיאור", "סכום (₪)", "מטבע מקור", "סכום מקור", "חשבון / כרטיס", "קטגוריה", "רמת נחיצות", "סוג", "סטטוס", "מקור נתונים", "מקור סיווג", "ביטחון סיווג", "בן משפחה", "נספר בתקציב", "הערות", "מזהה"];
  const data = rows.map((t) => [
    toISODate(t.transactionDate), t.billingDate ? toISODate(t.billingDate) : "", safeCell(t.originalDescription), minorToDecimalString(t.amountMinor), t.originalCurrency ?? "", t.originalAmountMinor !== null ? minorToDecimalString(t.originalAmountMinor) : "",
    t.card ? `${t.card.name} ${t.card.last4 ?? ""}` : t.account ? `${t.account.name} ${t.account.last4 ?? ""}` : "ידני", t.category?.name ?? "", NECESSITY_LABEL[t.necessityLevel] ?? "", TX_TYPE_LABEL[t.transactionType] ?? "",
    TX_STATUS_LABEL[t.transactionStatus] ?? "", SOURCE_LABEL[t.sourceType] ?? "", CLASS_SOURCE_LABEL[t.classificationSource] ?? "", String(t.classificationConfidence), t.member?.displayName ?? "", t.isBudgetRelevant && !t.isInternalTransfer ? "כן" : "לא", safeCell(t.notes ?? ""), t.id,
  ]);
  await audit(db, { householdId: ctx.householdId, userId: ctx.userId, action: "export.transactions", entityType: "Household", entityId: ctx.householdId, after: { format: f.format, count: rows.length } });
  const stamp = new Date().toISOString().slice(0, 10);

  if (f.format === "xlsx") {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("עסקאות", { views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }] });
    ws.addRow(header).font = { bold: true };
    for (const r of data) {
      const row = ws.addRow(r);
      row.getCell(4).value = Number(r[3]); // הסכום כבר מעוגל ל-2 ספרות מאגורות שלמות
      row.getCell(4).numFmt = "#,##0.00";
    }
    ws.columns.forEach((c) => { c.width = 16; });
    ws.getColumn(3).width = 36;
    const buf = await wb.xlsx.writeBuffer();
    return new Response(buf as ArrayBuffer, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="transactions-${stamp}.xlsx"`, "Cache-Control": "no-store" } });
  }
  const esc = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const csv = "﻿" + [header, ...data].map((r) => r.map(esc).join(",")).join("\r\n");
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="transactions-${stamp}.csv"`, "Cache-Control": "no-store" } });
}
