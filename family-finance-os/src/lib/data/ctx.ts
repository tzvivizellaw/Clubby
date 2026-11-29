import type { MemberRole } from "@prisma/client";

/** הקשר מאומת מינימלי לשכבת הנתונים (ללא תלות ב-next/headers — לשימוש גם בבדיקות ובסקריפטים). */
export interface Ctx { userId: string; householdId: string; role: MemberRole; memberId: string }

const RANK: Record<MemberRole, number> = { VIEWER: 0, MEMBER: 1, ADMIN: 2, OWNER: 3 };
export class ForbiddenError extends Error { constructor() { super("אין הרשאה לפעולה זו"); this.name = "ForbiddenError"; } }
export function assertRoleLite(ctx: Ctx, min: MemberRole) { if (RANK[ctx.role] < RANK[min]) throw new ForbiddenError(); }
