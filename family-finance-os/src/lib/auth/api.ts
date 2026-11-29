import { db } from "@/lib/db";
import { currentSession } from "./session";

/** אימות לנתיבי API: מחזיר הקשר או null (ללא redirect). */
export async function apiAuth() {
  const s = await currentSession();
  if (!s || s.mfaPending) return null;
  const m = await db.householdMember.findFirst({ where: { userId: s.userId, ...(s.householdId ? { householdId: s.householdId } : {}) } });
  if (!m) return null;
  return { userId: s.userId, householdId: m.householdId, role: m.role, memberId: m.id };
}

/** מניעת CSV/Formula injection בייצוא לגיליון. */
export function safeCell(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}
