import { PrismaClient } from "@prisma/client";
import { createHousehold } from "@/lib/data/household";
import { ensureInstitutions } from "@/lib/data/institutions";
import type { Ctx } from "@/lib/data/ctx";

export const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });

export async function resetDb() {
  const tables = await db.$queryRaw<{ tablename: string }[]>`select tablename from pg_tables where schemaname='public' and tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(",")} CASCADE`);
  await ensureInstitutions(db);
}

let n = 0;
export async function newHousehold(name = "בדיקה"): Promise<Ctx> {
  const user = await db.user.create({ data: { email: `u${Date.now()}-${n++}@test.local`, passwordHash: "x", displayName: "בודק" } });
  const h = await createHousehold(db, { name, ownerUserId: user.id, ownerName: "בודק" });
  const m = await db.householdMember.findFirstOrThrow({ where: { householdId: h.id } });
  return { userId: user.id, householdId: h.id, role: "OWNER", memberId: m.id };
}

export async function connect(ctx: Ctx, code: string) {
  const inst = await db.financialInstitution.findUniqueOrThrow({ where: { code } });
  return db.financialConnection.create({ data: { householdId: ctx.householdId, institutionId: inst.id, providerType: "MOCK", status: "DEMO", displayName: inst.nameHe } });
}

export const fastRetry = { retries: 3, baseDelayMs: 1, maxDelayMs: 2 };
export const noSleep = async () => {};
