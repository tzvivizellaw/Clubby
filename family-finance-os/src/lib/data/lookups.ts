import type { Db } from "@/lib/db";

export async function lookups(db: Db, householdId: string) {
  const [categories, members, accounts, cards] = await Promise.all([
    db.category.findMany({ where: { householdId, isArchived: false }, orderBy: [{ kind: "asc" }, { sortOrder: "asc" }] }),
    db.householdMember.findMany({ where: { householdId }, orderBy: { createdAt: "asc" } }),
    db.financialAccount.findMany({ where: { householdId }, include: { institution: true } }),
    db.paymentCard.findMany({ where: { householdId }, include: { institution: true } }),
  ]);
  return {
    categories: categories.map((c) => ({ id: c.id, name: c.name, color: c.color, kind: c.kind, systemKey: c.systemKey, defaultNecessity: c.defaultNecessity })),
    members: members.map((m) => ({ id: m.id, name: m.displayName, role: m.role })),
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, last4: a.last4, institution: a.institution.nameHe })),
    cards: cards.map((c) => ({ id: c.id, name: c.name, last4: c.last4, institution: c.institution.nameHe })),
  };
}
export type Lookups = Awaited<ReturnType<typeof lookups>>;
