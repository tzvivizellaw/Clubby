/**
 * שכבת אינטגרציה מודולרית למקורות פיננסיים.
 * כל ספק (Mock, CSV, ובעתיד ספק בנקאות פתוחה מורשה) מממש את FinancialDataProvider.
 * הגישה לקריאה בלבד: אין בממשק אף פעולה שמבצעת תשלום/העברה.
 */
import type { ISODate } from "@/lib/core/dates";

export type ProviderSourceType = "MOCK" | "CSV" | "MANUAL" | "OPEN_BANKING";

export interface ProviderConnectionRef {
  id: string;
  institutionCode: string;
  consentRef: string | null; // מפוענח רק בצד השרת
  consentExpiresAt: Date | null;
}

export interface ProviderAccount {
  externalId: string;
  name: string;
  accountType: "CHECKING" | "SAVINGS" | "LOAN" | "INVESTMENT";
  last4: string | null;
  currency: string;
}

export interface ProviderBalance { accountExternalId: string; balanceMinor: number; asOf: Date }

export interface ProviderCard {
  externalId: string;
  name: string;
  last4: string | null;
  cardType: "CREDIT" | "DEBIT" | "CHARGE";
  network: string | null;
  billingDay: number | null;
  settlementAccountLast4: string | null;
}

export interface ProviderTransaction {
  externalId: string;
  /** אם העסקה הסופית מחליפה עסקה ממתינה עם מזהה אחר */
  pendingExternalId?: string | null;
  transactionDate: ISODate;
  postingDate?: ISODate | null;
  billingDate?: ISODate | null;
  amountMinor: number; // ILS, שלילי = חיוב
  currency: string;
  originalAmountMinor?: number | null;
  originalCurrency?: string | null;
  exchangeRate?: string | null;
  description: string;
  status: "PENDING" | "POSTED" | "CANCELLED";
  installmentNumber?: number | null;
  installmentCount?: number | null;
  installmentTotalMinor?: number | null;
  installmentPlanRef?: string | null;
}

export interface ConnectResult { status: "ACTIVE" | "DEMO" | "ERROR"; consentRef: string | null; consentExpiresAt: Date | null; message?: string }
export interface SyncStatusInfo { available: boolean; message: string }

export interface FinancialDataProvider {
  readonly sourceType: ProviderSourceType;
  readonly isDemo: boolean;
  connect(institutionCode: string): Promise<ConnectResult>;
  refreshConsent(conn: ProviderConnectionRef): Promise<ConnectResult>;
  listAccounts(conn: ProviderConnectionRef): Promise<ProviderAccount[]>;
  fetchBalances(conn: ProviderConnectionRef): Promise<ProviderBalance[]>;
  fetchTransactions(conn: ProviderConnectionRef, accountExternalId: string, since: ISODate): Promise<ProviderTransaction[]>;
  fetchCards(conn: ProviderConnectionRef): Promise<ProviderCard[]>;
  fetchCardTransactions(conn: ProviderConnectionRef, cardExternalId: string, since: ISODate): Promise<ProviderTransaction[]>;
  disconnect(conn: ProviderConnectionRef): Promise<void>;
  getSyncStatus(conn: ProviderConnectionRef): Promise<SyncStatusInfo>;
}

export class ProviderError extends Error {
  constructor(message: string, public readonly code: string, public readonly retryable: boolean) { super(message); this.name = "ProviderError"; }
}
export class RateLimitError extends ProviderError {
  constructor(public readonly retryAfterMs: number) { super("Rate limited by provider", "RATE_LIMIT", true); this.name = "RateLimitError"; }
}
export class ConsentExpiredError extends ProviderError {
  constructor() { super("Consent expired — user must re-authorize", "CONSENT_EXPIRED", false); this.name = "ConsentExpiredError"; }
}
