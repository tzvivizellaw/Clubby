"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { dummyHash, hashPassword, verifyPassword, PASSWORD_MIN } from "@/lib/auth/password";
import { isLoginBlocked, recordLoginAttempt } from "@/lib/auth/rate-limit";
import { clientIp, createSession, currentSession, destroySession } from "@/lib/auth/session";
import { verifyTotp } from "@/lib/auth/mfa";
import { decrypt } from "@/lib/core/crypto";
import { createHousehold } from "@/lib/data/household";
import { ensureInstitutions } from "@/lib/data/institutions";

export type FormState = { error?: string } | undefined;

const loginSchema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) });

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  const p = loginSchema.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!p.success) return { error: "אימייל או סיסמה לא תקינים" };
  const ip = await clientIp();
  if (await isLoginBlocked(db, p.data.email, ip)) return { error: "יותר מדי ניסיונות כושלים. נסו שוב בעוד 15 דקות." };
  const user = await db.user.findUnique({ where: { email: p.data.email } });
  // השוואה גם כשהמשתמש לא קיים — למניעת timing attack לזיהוי משתמשים
  const ok = await verifyPassword(p.data.password, user?.passwordHash ?? dummyHash());
  await recordLoginAttempt(db, p.data.email, ip, ok && !!user);
  if (!user || !ok) return { error: "אימייל או סיסמה שגויים" };
  const m = await db.householdMember.findFirst({ where: { userId: user.id } });
  await createSession(user.id, m?.householdId ?? null, user.mfaEnabled);
  redirect(user.mfaEnabled ? "/login/mfa" : "/");
}

export async function mfaAction(_: FormState, form: FormData): Promise<FormState> {
  const s = await currentSession();
  if (!s) redirect("/login");
  const code = String(form.get("code") ?? "").trim();
  const ip = await clientIp();
  if (await isLoginBlocked(db, s.user.email, ip)) return { error: "יותר מדי ניסיונות. נסו שוב מאוחר יותר." };
  const ok = !!s.user.mfaSecretEnc && verifyTotp(code, decrypt(s.user.mfaSecretEnc));
  await recordLoginAttempt(db, s.user.email, ip, ok);
  if (!ok) return { error: "קוד שגוי" };
  await db.session.update({ where: { id: s.id }, data: { mfaPending: false } });
  redirect("/");
}

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(PASSWORD_MIN, `סיסמה של ${PASSWORD_MIN} תווים לפחות`).max(200),
  displayName: z.string().trim().min(1).max(60),
  householdName: z.string().trim().min(1).max(80),
});

export async function registerAction(_: FormState, form: FormData): Promise<FormState> {
  const p = registerSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "נתונים לא תקינים" };
  if (await db.user.findUnique({ where: { email: p.data.email } })) return { error: "לא ניתן להירשם עם אימייל זה" };
  await ensureInstitutions(db);
  const user = await db.user.create({ data: { email: p.data.email, passwordHash: await hashPassword(p.data.password), displayName: p.data.displayName } });
  const h = await createHousehold(db, { name: p.data.householdName, ownerUserId: user.id, ownerName: p.data.displayName });
  await createSession(user.id, h.id, false);
  redirect("/");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}
