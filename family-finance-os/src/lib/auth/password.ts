import bcrypt from "bcryptjs";

export const PASSWORD_MIN = 10;
export async function hashPassword(p: string) { return bcrypt.hash(p, 12); }
export async function verifyPassword(p: string, hash: string) { return bcrypt.compare(p, hash); }

let dummy: string | null = null;
/** hash אמיתי לצורך השוואה כשמשתמש לא קיים (זמן תגובה אחיד). */
export function dummyHash() { return (dummy ??= bcrypt.hashSync("dummy-password-for-timing", 12)); }
