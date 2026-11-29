/**
 * סשנים בצד השרת: טוקן אקראי בעוגייה httpOnly+SameSite=Lax(+Secure בפרודקשן); ב-DB נשמר רק hash.
 * הטוקן לעולם לא נחשף ל-JavaScript בדפדפן.
 */
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { randomToken, sha256 } from "@/lib/core/crypto";
import type { MemberRole } from "@prisma/client";

export const SESSION_COOKIE = "ffos_session";
const SESSION_DAYS = 14;

export async function createSession(userId: string, householdId: string | null, mfaPending: boolean) {
  const token = randomToken();
  const h = await headers();
  await db.session.create({ data: { userId, householdId, mfaPending, tokenHash: sha256(token), expiresAt: new Date(Date.now() + SESSION_DAYS * 86400_000), userAgent: h.get("user-agent")?.slice(0, 200) ?? null } });
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: SESSION_DAYS * 86400 });
}

export async function destroySession() {
  const c = await cookies();
  const token = c.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
  c.delete(SESSION_COOKIE);
}

export async function currentSession() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const s = await db.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
  if (!s || s.expiresAt < new Date()) return null;
  return s;
}

export interface AuthContext {
  userId: string;
  householdId: string;
  role: MemberRole;
  memberId: string;
  displayName: string;
  email: string;
}

/** חובה בכל דף/פעולה בצד השרת. מחזיר הקשר מאומת; householdId נלקח מהסשן בלבד — לעולם לא מהלקוח. */
export async function requireAuth(): Promise<AuthContext> {
  const s = await currentSession();
  if (!s) redirect("/login");
  if (s.mfaPending) redirect("/login/mfa");
  const membership = await db.householdMember.findFirst({ where: { userId: s.userId, ...(s.householdId ? { householdId: s.householdId } : {}) } });
  if (!membership) redirect("/login");
  return { userId: s.userId, householdId: membership.householdId, role: membership.role, memberId: membership.id, displayName: s.user.displayName, email: s.user.email };
}

const RANK: Record<MemberRole, number> = { VIEWER: 0, MEMBER: 1, ADMIN: 2, OWNER: 3 };
export class ForbiddenError extends Error { constructor() { super("אין הרשאה לפעולה זו"); } }
export function assertRole(ctx: { role: MemberRole }, min: MemberRole) {
  if (RANK[ctx.role] < RANK[min]) throw new ForbiddenError();
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
}
