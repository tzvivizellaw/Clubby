/**
 * עובד רקע: מסנכרן חיבורים פעילים ומרענן התראות.
 * הרצה: npm run worker  (לולאה)  |  npm run worker -- --once
 * Idempotency: מפתח לכל חיבור לכל שעה — הרצה כפולה באותה שעה לא תסנכרן פעמיים.
 */
import { PrismaClient } from "@prisma/client";
import { runSync } from "../src/lib/sync/sync-service";
import { runAnalysis } from "../src/lib/sync/analysis";

const db = new PrismaClient();
const INTERVAL_MS = Number(process.env.WORKER_INTERVAL_MS ?? 6 * 60 * 60 * 1000);

async function tick() {
  const conns = await db.financialConnection.findMany({ where: { providerType: { in: ["MOCK", "OPEN_BANKING"] }, status: { in: ["DEMO", "ACTIVE", "ERROR"] } } });
  const hour = new Date().toISOString().slice(0, 13);
  const households = new Set<string>();
  for (const c of conns) {
    try {
      const job = await runSync(db, c.householdId, c.id, { idempotencyKey: `worker:${c.id}:${hour}`, skipAnalysis: true });
      console.log(`[worker] ${c.displayName}: ${job.status} (+${job.itemsCreated} ~${job.itemsUpdated})`);
      households.add(c.householdId);
    } catch (e) {
      console.error(`[worker] ${c.id} failed`, e instanceof Error ? e.message : e);
    }
  }
  for (const h of households) await runAnalysis(db, h);
}

async function main() {
  const once = process.argv.includes("--once");
  do {
    await tick();
    if (!once) await new Promise((r) => setTimeout(r, INTERVAL_MS));
  } while (!once);
}
main().finally(() => db.$disconnect());
