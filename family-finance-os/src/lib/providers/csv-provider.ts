import type { ISODate } from "@/lib/core/dates";
import { parseTransactionsCsv, type CsvImportOptions } from "./csv";
import type { ConnectResult, FinancialDataProvider, ProviderTransaction } from "./types";

/**
 * ספק CSV: עוטף קובץ שהועלה כמקור נתונים. אין לו חשבונות/יתרות משלו —
 * היבוא משויך לחשבון או כרטיס שהמשתמש בחר.
 */
export class CsvImportProvider implements FinancialDataProvider {
  readonly sourceType = "CSV" as const;
  readonly isDemo = false;
  private readonly parsed: ProviderTransaction[];
  constructor(text: string, opts: CsvImportOptions) {
    this.parsed = parseTransactionsCsv(text, opts).transactions;
  }
  async connect(): Promise<ConnectResult> { return { status: "ACTIVE", consentRef: null, consentExpiresAt: null, message: "יבוא קובץ" }; }
  async refreshConsent(): Promise<ConnectResult> { return this.connect(); }
  async listAccounts() { return []; }
  async fetchBalances() { return []; }
  async fetchTransactions(_c: unknown, _a: string, since: ISODate) { return this.parsed.filter((t) => t.transactionDate >= since); }
  async fetchCards() { return []; }
  async fetchCardTransactions(_c: unknown, _a: string, since: ISODate) { return this.parsed.filter((t) => t.transactionDate >= since); }
  async disconnect() {}
  async getSyncStatus() { return { available: true, message: "יבוא ידני מקובץ" }; }
}
