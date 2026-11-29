/**
 * יבוא CSV: פרסר תקני (מרכאות, שורות מרובות, BOM), זיהוי עמודות בעברית/אנגלית, נרמול לתבנית ProviderTransaction.
 */
import { createHash } from "node:crypto";
import { parseFlexibleDate } from "@/lib/core/dates";
import { parseMajorToMinor } from "@/lib/core/money";
import type { ProviderTransaction } from "./types";

export function parseCsv(text: string): string[][] {
  const s = text.replace(/^﻿/, "");
  const delimiter = detectDelimiter(s);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (inQuotes) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; }
      else field += c;
      continue;
    }
    if (c === '"') inQuotes = true;
    else if (c === delimiter) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

function detectDelimiter(s: string): string {
  const firstLine = s.split(/\r?\n/, 1)[0] ?? "";
  const counts = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0]![0];
}

type Field = "date" | "billingDate" | "description" | "amount" | "debit" | "credit" | "currency" | "originalAmount" | "originalCurrency" | "externalId" | "installmentNumber" | "installmentCount" | "status";

const HEADER_ALIASES: Record<Field, string[]> = {
  date: ["date", "transaction_date", "תאריך", "תאריך עסקה", "תאריך העסקה", "תאריך רכישה", "תאריך ערך"],
  billingDate: ["billing_date", "charge_date", "תאריך חיוב", "מועד חיוב"],
  description: ["description", "merchant", "תיאור", "בית עסק", "שם בית העסק", "פרטים", "תיאור התנועה"],
  amount: ["amount", "סכום", "סכום חיוב", "סכום בש\"ח", "סכום החיוב", "סכום בשח"],
  debit: ["debit", "חובה", "בחובה"],
  credit: ["credit", "זכות", "בזכות"],
  currency: ["currency", "מטבע", "מטבע חיוב"],
  originalAmount: ["original_amount", "סכום עסקה", "סכום מקורי", "סכום העסקה"],
  originalCurrency: ["original_currency", "מטבע עסקה", "מטבע מקור"],
  externalId: ["id", "external_id", "reference", "אסמכתא", "מספר אסמכתא"],
  installmentNumber: ["installment_number", "מספר תשלום", "תשלום"],
  installmentCount: ["installment_count", "מספר תשלומים", "סה\"כ תשלומים"],
  status: ["status", "סטטוס"],
};

export interface CsvImportOptions {
  /** בפורמט קובצי כרטיס אשראי נפוץ: סכום חיובי = חיוב. */
  positiveIsExpense: boolean;
}

export interface CsvRowError { row: number; message: string }
export interface CsvParseResult { transactions: ProviderTransaction[]; errors: CsvRowError[]; mapping: Partial<Record<Field, number>>; rowCount: number }

export function mapHeaders(header: string[]): Partial<Record<Field, number>> {
  const norm = header.map((h) => h.trim().toLowerCase().replace(/\s+/g, " "));
  const mapping: Partial<Record<Field, number>> = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES) as [Field, string[]][]) {
    const idx = norm.findIndex((h) => aliases.some((a) => h === a.toLowerCase()));
    if (idx >= 0) mapping[field] = idx;
  }
  return mapping;
}

export function fileHash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function parseTransactionsCsv(text: string, opts: CsvImportOptions): CsvParseResult {
  const rows = parseCsv(text);
  if (rows.length < 2) return { transactions: [], errors: [{ row: 0, message: "הקובץ ריק או חסרה שורת כותרת" }], mapping: {}, rowCount: 0 };
  const mapping = mapHeaders(rows[0]!);
  const errors: CsvRowError[] = [];
  if (mapping.date === undefined) errors.push({ row: 1, message: "לא נמצאה עמודת תאריך" });
  if (mapping.description === undefined) errors.push({ row: 1, message: "לא נמצאה עמודת תיאור/בית עסק" });
  if (mapping.amount === undefined && mapping.debit === undefined && mapping.credit === undefined) errors.push({ row: 1, message: "לא נמצאה עמודת סכום" });
  if (errors.length) return { transactions: [], errors, mapping, rowCount: rows.length - 1 };

  const occurrences = new Map<string, number>();
  const txs: ProviderTransaction[] = [];
  rows.slice(1).forEach((r, i) => {
    const rowNo = i + 2;
    const get = (f: Field) => (mapping[f] !== undefined ? (r[mapping[f]!] ?? "").trim() : "");
    try {
      const date = parseFlexibleDate(get("date"));
      const billing = get("billingDate") ? parseFlexibleDate(get("billingDate")) : null;
      const description = get("description");
      if (!description) throw new Error("תיאור חסר");
      let amount: number;
      if (mapping.amount !== undefined && get("amount") !== "") {
        amount = parseMajorToMinor(get("amount"));
        if (opts.positiveIsExpense) amount = -amount;
      } else {
        const debit = get("debit") ? parseMajorToMinor(get("debit")) : 0;
        const credit = get("credit") ? parseMajorToMinor(get("credit")) : 0;
        amount = credit - debit;
      }
      if (amount === 0) throw new Error("סכום אפס");
      const origCur = get("originalCurrency") || null;
      const origAmt = get("originalAmount") ? parseMajorToMinor(get("originalAmount")) * (opts.positiveIsExpense ? -1 : 1) : null;
      const instN = get("installmentNumber") ? Number(get("installmentNumber")) : null;
      const instC = get("installmentCount") ? Number(get("installmentCount")) : null;
      const st = get("status");
      const status: ProviderTransaction["status"] = /ממתין|pending/i.test(st) ? "PENDING" : /בוטל|cancel/i.test(st) ? "CANCELLED" : "POSTED";

      let externalId = get("externalId");
      if (!externalId) {
        const base = `${date}|${amount}|${description}`;
        const n = (occurrences.get(base) ?? 0) + 1;
        occurrences.set(base, n);
        externalId = "h:" + createHash("sha256").update(`${base}|${n}`).digest("hex").slice(0, 24);
      }
      txs.push({
        externalId, transactionDate: date, postingDate: null, billingDate: billing, amountMinor: amount, currency: get("currency") || "ILS",
        originalAmountMinor: origCur && origCur !== "ILS" && origCur !== "₪" ? origAmt : null, originalCurrency: origCur && origCur !== "ILS" && origCur !== "₪" ? origCur : null,
        description, status,
        installmentNumber: instN && Number.isInteger(instN) ? instN : null, installmentCount: instC && Number.isInteger(instC) ? instC : null,
        installmentTotalMinor: instN && instC && instC > 1 ? Math.abs(amount) * instC : null,
        installmentPlanRef: instN && instC && instC > 1 ? `csv:${date}:${description}:${Math.abs(amount)}:${instC}` : null,
      });
    } catch (e) {
      errors.push({ row: rowNo, message: e instanceof Error ? e.message : String(e) });
    }
  });
  return { transactions: txs, errors, mapping, rowCount: rows.length - 1 };
}
