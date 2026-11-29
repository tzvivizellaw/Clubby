import { todayIL, type ISODate } from "@/lib/core/dates";
import { buildMockUniverse, type MockUniverse } from "./mock-data";
import { ProviderError, RateLimitError, type ConnectResult, type FinancialDataProvider, type ProviderConnectionRef, type ProviderTransaction } from "./types";

export interface MockProviderOptions {
  today?: ISODate;
  universe?: MockUniverse;
  /** בדיקות: כשל לאחר N קריאות fetch */
  failAfterCalls?: number;
  /** בדיקות: החזר rate-limit בקריאה הראשונה */
  rateLimitFirstCall?: boolean;
  /** בדיקות: כשל זמני (retryable) ב-N הקריאות הראשונות */
  transientFailures?: number;
}

/** ספק דמה — מחזיר נתונים פיקטיביים בלבד. מצב החיבור תמיד DEMO, לעולם לא ACTIVE. */
export class MockProvider implements FinancialDataProvider {
  readonly sourceType = "MOCK" as const;
  readonly isDemo = true;
  private calls = 0;
  private transientLeft: number;
  private rateLimited = false;
  private readonly universe: MockUniverse;

  constructor(private readonly opts: MockProviderOptions = {}) {
    this.universe = opts.universe ?? buildMockUniverse(opts.today ?? todayIL());
    this.transientLeft = opts.transientFailures ?? 0;
  }

  private gate() {
    this.calls++;
    if (this.opts.rateLimitFirstCall && !this.rateLimited) { this.rateLimited = true; throw new RateLimitError(10); }
    if (this.transientLeft > 0) { this.transientLeft--; throw new ProviderError("Temporary upstream error (mock)", "UPSTREAM_5XX", true); }
    if (this.opts.failAfterCalls !== undefined && this.calls > this.opts.failAfterCalls) throw new ProviderError("Simulated mid-sync failure (mock)", "SIMULATED_FAILURE", false);
  }

  async connect(): Promise<ConnectResult> {
    return { status: "DEMO", consentRef: `mock-consent-${Date.now()}`, consentExpiresAt: null, message: "חיבור דמה — אין חיבור לבנק אמיתי" };
  }
  async refreshConsent(): Promise<ConnectResult> { return this.connect(); }

  async listAccounts(conn: ProviderConnectionRef) { this.gate(); return this.universe.banks[conn.institutionCode]?.accounts ?? []; }
  async fetchBalances(conn: ProviderConnectionRef) {
    this.gate();
    const b = this.universe.banks[conn.institutionCode];
    if (!b) return [];
    return Object.entries(b.balances).map(([accountExternalId, balanceMinor]) => ({ accountExternalId, balanceMinor, asOf: new Date() }));
  }
  async fetchTransactions(conn: ProviderConnectionRef, accountExternalId: string, since: ISODate): Promise<ProviderTransaction[]> {
    this.gate();
    return (this.universe.banks[conn.institutionCode]?.txs[accountExternalId] ?? []).filter((t) => t.transactionDate >= since);
  }
  async fetchCards(conn: ProviderConnectionRef) { this.gate(); return this.universe.cards[conn.institutionCode]?.cards ?? []; }
  async fetchCardTransactions(conn: ProviderConnectionRef, cardExternalId: string, since: ISODate): Promise<ProviderTransaction[]> {
    this.gate();
    return (this.universe.cards[conn.institutionCode]?.txs[cardExternalId] ?? []).filter((t) => t.transactionDate >= since);
  }
  async disconnect() {}
  async getSyncStatus() { return { available: true, message: "ספק דמה" }; }
}
