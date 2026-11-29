import type { Prisma } from "@prisma/client";
import { fromISODate } from "@/lib/core/dates";
import { parseMajorToMinor } from "@/lib/core/money";

export interface TxFilters { q?: string; from?: string; to?: string; source?: string; category?: string; necessity?: string; type?: string; status?: string; member?: string; unclassified?: string; min?: string; max?: string; page?: string }

const iso = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);

/** בונה where מאובטח: householdId תמיד מהסשן, שאר המסננים מוולדים. */
export function buildTxWhere(householdId: string, f: TxFilters): Prisma.TransactionWhereInput {
  const and: Prisma.TransactionWhereInput[] = [{ householdId }];
  if (f.q?.trim()) {
    const q = f.q.trim().slice(0, 100);
    and.push({ OR: [{ originalDescription: { contains: q, mode: "insensitive" } }, { normalizedMerchant: { contains: q.toLowerCase() } }, { notes: { contains: q, mode: "insensitive" } }] });
  }
  if (iso(f.from)) and.push({ transactionDate: { gte: fromISODate(f.from!) } });
  if (iso(f.to)) and.push({ transactionDate: { lte: fromISODate(f.to!) } });
  if (f.source?.startsWith("acc:")) and.push({ accountId: f.source.slice(4) });
  if (f.source?.startsWith("card:")) and.push({ cardId: f.source.slice(5) });
  if (f.category === "none") and.push({ categoryId: null });
  else if (f.category) and.push({ OR: [{ categoryId: f.category }, { splits: { some: { categoryId: f.category } } }] });
  if (f.necessity && ["essential", "discretionary", "waste", "unreviewed"].includes(f.necessity)) and.push({ necessityLevel: f.necessity as never });
  if (f.type) and.push({ transactionType: f.type as never });
  if (f.status && ["PENDING", "POSTED", "CANCELLED"].includes(f.status)) and.push({ transactionStatus: f.status as never });
  if (f.member) and.push({ memberId: f.member });
  if (f.unclassified === "1") and.push({ classificationSource: "NONE", isBudgetRelevant: true });
  try { if (f.min) and.push({ amountMinor: { lte: -Math.abs(parseMajorToMinor(f.min)) } }); } catch { /* ignore invalid */ }
  try { if (f.max) and.push({ amountMinor: { gte: -Math.abs(parseMajorToMinor(f.max)) } }); } catch { /* ignore invalid */ }
  return { AND: and };
}
