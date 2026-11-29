import type { Db } from "@/lib/db";
import { SYSTEM_CATEGORIES } from "@/lib/engines/system-categories";

export async function createHousehold(db: Db, params: { name: string; ownerUserId: string; ownerName: string; isDemo?: boolean }) {
  return db.$transaction(async (tx) => {
    const h = await tx.household.create({ data: { name: params.name, isDemo: params.isDemo ?? false } });
    await tx.householdMember.create({ data: { householdId: h.id, userId: params.ownerUserId, displayName: params.ownerName, role: "OWNER" } });
    await tx.category.createMany({ data: SYSTEM_CATEGORIES.map((c, i) => ({ householdId: h.id, name: c.name, icon: c.icon, color: c.color, kind: c.kind, systemKey: c.key, defaultNecessity: c.necessity, sortOrder: i })) });
    return h;
  });
}

export async function audit(db: Db, p: { householdId: string; userId: string | null; action: string; entityType: string; entityId: string; before?: unknown; after?: unknown; ip?: string }) {
  await db.auditLog.create({ data: { householdId: p.householdId, userId: p.userId, action: p.action, entityType: p.entityType, entityId: p.entityId,
    before: p.before === undefined ? undefined : JSON.parse(JSON.stringify(p.before)), after: p.after === undefined ? undefined : JSON.parse(JSON.stringify(p.after)), ip: p.ip } });
}
