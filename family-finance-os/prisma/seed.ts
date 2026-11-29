import { PrismaClient } from "@prisma/client";
import { createDemoHousehold, DEMO_EMAIL, DEMO_PASSWORD } from "../src/lib/data/demo";
import { ensureInstitutions } from "../src/lib/data/institutions";

const db = new PrismaClient();
async function main() {
  await ensureInstitutions(db);
  const { household } = await createDemoHousehold(db);
  const n = await db.transaction.count({ where: { householdId: household.id } });
  console.log(`Demo household created (FICTIONAL DATA): ${household.name} — ${n} transactions`);
  console.log(`Login: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
}
main().finally(() => db.$disconnect());
