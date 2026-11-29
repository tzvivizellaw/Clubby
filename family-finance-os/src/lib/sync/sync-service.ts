/**
 * שירות סנכרון.
 * - Idempotency: כל הרצה מזוהה ב-idempotencyKey; הרצה חוזרת עם אותו מפתח מחזירה את התוצאה הקיימת.
 * - Retry עם exponential backoff וטיפול ב-rate limit.
 * - כל חשבון/כרטיס נקלט בטרנזקציית DB נפרדת: כשל באמצע משאיר נתונים עקביים, והרצה חוזרת משלימה בלי כפילויות.
 * - חידוש הרשאה: הסכמה שפג תוקפה → סטטוס CONSENT_EXPIRED + התראה.
 * - מעקב אחר נתונים שלא עודכנו: lastSuccessAt נשמר לכל חיבור.
 */
import type { Prisma } from "@prisma/client";
import type { Db } from "@/lib/db";
import { addDays, todayIL } from "@/lib/core/dates";
import { decrypt } from "@/lib/core/crypto";
import { withRetry } from "@/lib/core/retry";
import { loadClassificationContext } from "@/lib/data/classification-context";
import { ConsentExpiredError, ProviderError, type FinancialDataProvider, type ProviderConnectionRef } from "@/lib/providers/types";
import { getProvider } from "@/lib/providers/registry";
import { ingestTransactions } from "./ingest";
import { runAnalysis } from "./analysis";

export interface SyncOptions {
  idempotencyKey?: string;
  provider?: FinancialDataProvider;
  sinceDays?: number;
  retry?: { retries: number; baseDelayMs: number; maxDelayMs: number };
  sleep?: (ms: number) => Promise<void>;
  skipAnalysis?: boolean;
}

export async function runSync(db: Db, householdId: string, connectionId: string, opts: SyncOptions = {}) {
  const conn = await db.financialConnection.findFirst({ where: { id: connectionId, householdId }, include: { institution: true } });
  if (!conn) throw new Error("Connection not found");

  const idempotencyKey = opts.idempotencyKey ?? `${connectionId}:${new Date().toISOString().slice(0, 16)}`;
  const prior = await db.syncJob.findUnique({ where: { idempotencyKey } });
  if (prior && (prior.status === "SUCCEEDED" || prior.status === "RUNNING")) return prior;

  const job = prior
    ? await db.syncJob.update({ where: { id: prior.id }, data: { status: "RUNNING", attempts: { increment: 1 }, startedAt: new Date(), error: null } })
    : await db.syncJob.create({ data: { householdId, connectionId, idempotencyKey, status: "RUNNING", attempts: 1, startedAt: new Date() } });

  const log: Prisma.JsonArray = [];
  const note = (msg: string) => log.push({ at: new Date().toISOString(), msg });
  const provider = opts.provider ?? getProvider(conn.providerType, { anchorDate: conn.createdAt });
  const ref: ProviderConnectionRef = {
    id: conn.id, institutionCode: conn.institution.code, consentExpiresAt: conn.consentExpiresAt,
    consentRef: conn.consentRefEnc ? decrypt(conn.consentRefEnc) : null,
  };
  const retry = opts.retry ?? { retries: 4, baseDelayMs: 500, maxDelayMs: 8000 };
  const call = <T>(label: string, fn: () => Promise<T>) => withRetry(fn, { ...retry, sleep: opts.sleep, onRetry: (a, e, d) => note(`retry ${a} for ${label} in ${d}ms: ${e instanceof Error ? e.message : e}`) });

  const since = addDays(todayIL(), -(opts.sinceDays ?? 180));
  let fetched = 0, created = 0, updated = 0, completedUnits = 0;

  try {
    if (conn.consentExpiresAt && conn.consentExpiresAt < new Date()) throw new ConsentExpiredError();
    const ctx = await loadClassificationContext(db, householdId);
    const institutions = await db.financialInstitution.findMany({ select: { settlementKeywords: true } });
    const keywords = institutions.flatMap((i) => i.settlementKeywords);

    // חשבונות ויתרות
    const accounts = await call("listAccounts", () => provider.listAccounts(ref));
    const balances = accounts.length ? await call("fetchBalances", () => provider.fetchBalances(ref)) : [];
    for (const a of accounts) {
      const bal = balances.find((b) => b.accountExternalId === a.externalId);
      const acc = await db.financialAccount.upsert({
        where: { connectionId_externalId: { connectionId: conn.id, externalId: a.externalId } },
        update: { name: a.name, last4: a.last4, ...(bal ? { balanceMinor: bal.balanceMinor, balanceAsOf: bal.asOf, balanceSource: provider.sourceType } : {}) },
        create: { householdId, connectionId: conn.id, institutionId: conn.institutionId, externalId: a.externalId, name: a.name, accountType: a.accountType, last4: a.last4,
          currency: a.currency, balanceMinor: bal?.balanceMinor ?? null, balanceAsOf: bal?.asOf ?? null, balanceSource: bal ? provider.sourceType : null },
      });
      const txs = await call(`fetchTransactions:${a.externalId}`, () => provider.fetchTransactions(ref, a.externalId, since));
      fetched += txs.length;
      const r = await db.$transaction((tx) => ingestTransactions(tx, { householdId, sourceType: provider.sourceType, scope: `${conn.id}:${a.externalId}`, accountId: acc.id, cardId: null, syncJobId: job.id }, txs, ctx, keywords), { timeout: 60_000 });
      created += r.created; updated += r.updated; completedUnits++;
      note(`account ${a.externalId}: +${r.created} ~${r.updated}`);
    }

    // כרטיסים
    const cards = await call("fetchCards", () => provider.fetchCards(ref));
    for (const c of cards) {
      const settlement = c.settlementAccountLast4 ? await db.financialAccount.findFirst({ where: { householdId, last4: c.settlementAccountLast4 } }) : null;
      const card = await db.paymentCard.upsert({
        where: { connectionId_externalId: { connectionId: conn.id, externalId: c.externalId } },
        update: { name: c.name, last4: c.last4, billingDay: c.billingDay, ...(settlement ? { settlementAccountId: settlement.id } : {}) },
        create: { householdId, connectionId: conn.id, institutionId: conn.institutionId, externalId: c.externalId, name: c.name, last4: c.last4, cardType: c.cardType,
          network: c.network, billingDay: c.billingDay, settlementAccountId: settlement?.id ?? null },
      });
      const txs = await call(`fetchCardTransactions:${c.externalId}`, () => provider.fetchCardTransactions(ref, c.externalId, since));
      fetched += txs.length;
      const r = await db.$transaction((tx) => ingestTransactions(tx, { householdId, sourceType: provider.sourceType, scope: `${conn.id}:${c.externalId}`, accountId: null, cardId: card.id, syncJobId: job.id, memberId: card.holderMemberId }, txs, ctx, keywords), { timeout: 60_000 });
      created += r.created; updated += r.updated; completedUnits++;
      note(`card ${c.externalId}: +${r.created} ~${r.updated}`);
    }

    const finished = await db.syncJob.update({ where: { id: job.id }, data: { status: "SUCCEEDED", finishedAt: new Date(), itemsFetched: fetched, itemsCreated: created, itemsUpdated: updated, log } });
    await db.financialConnection.update({ where: { id: conn.id }, data: { lastSyncAt: new Date(), lastSuccessAt: new Date(), lastError: null, status: provider.isDemo ? "DEMO" : "ACTIVE" } });
    if (!opts.skipAnalysis) await runAnalysis(db, householdId);
    return finished;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    note(`failed: ${message}`);
    const status = completedUnits > 0 ? "PARTIAL" : "FAILED";
    const failed = await db.syncJob.update({ where: { id: job.id }, data: { status, finishedAt: new Date(), itemsFetched: fetched, itemsCreated: created, itemsUpdated: updated, error: message, log } });
    await db.financialConnection.update({ where: { id: conn.id }, data: { lastSyncAt: new Date(), lastError: message, status: err instanceof ConsentExpiredError ? "CONSENT_EXPIRED" : "ERROR" } });
    await db.alert.upsert({
      where: { householdId_dedupeKey: { householdId, dedupeKey: `sync-failed:${job.id}` } }, update: {},
      create: { householdId, type: "SYNC_FAILED", severity: "WARNING", title: `סנכרון נכשל: ${conn.displayName}`,
        body: err instanceof ConsentExpiredError ? "תוקף ההרשאה פג. יש לחדש הרשאה בהגדרות." : `${status === "PARTIAL" ? "הסנכרון הושלם חלקית. " : ""}${message}`,
        dedupeKey: `sync-failed:${job.id}`, entityType: "FinancialConnection", entityId: conn.id },
    });
    if (completedUnits > 0 && !opts.skipAnalysis) await runAnalysis(db, householdId);
    if (!(err instanceof ProviderError)) console.error("[sync] unexpected error", err);
    return failed;
  }
}
