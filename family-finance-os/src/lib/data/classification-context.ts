import type { Db } from "@/lib/db";
import type { ClassificationContext } from "@/lib/engines/classification";

export async function loadClassificationContext(db: Db, householdId: string): Promise<ClassificationContext> {
  const [rules, merchants, categories, household] = await Promise.all([
    db.classificationRule.findMany({ where: { householdId, isActive: true } }),
    db.merchant.findMany({ where: { householdId, defaultCategoryId: { not: null } } }),
    db.category.findMany({ where: { householdId } }),
    db.household.findUniqueOrThrow({ where: { id: householdId }, select: { aiConsent: true } }),
  ]);
  const systemCategories = new Map(categories.filter((c) => c.systemKey).map((c) => [c.systemKey!, { id: c.id, defaultNecessity: c.defaultNecessity }]));
  const categoriesById = new Map(categories.map((c) => [c.id, { id: c.id, defaultNecessity: c.defaultNecessity }]));
  return {
    userRules: rules,
    merchants: new Map(merchants.map((m) => [m.normalizedName, { categoryId: m.defaultCategoryId, necessity: m.defaultNecessity, confirmations: m.confirmations }])),
    systemCategories, categoriesById,
    // AI אינו מוגדר: לא נבחר ספק ולא אושרה מדיניות פרטיות. גם עם הסכמה — אין קריאה החוצה עד להגדרת ספק.
    ai: { enabled: household.aiConsent && false, suggest: () => null },
  };
}
