# אבטחה — מה מומש ומה חסר

## מומש
- סיסמאות: bcrypt (cost 12); השוואה בזמן אחיד גם למשתמש שאינו קיים.
- סשן: טוקן אקראי 256-bit בעוגייה `httpOnly; SameSite=Lax; Secure (prod)`; ב-DB רק SHA-256 שלו; תוקף 14 יום.
- MFA: TOTP (otplib), הסוד מוצפן AES-256-GCM במפתח `APP_ENCRYPTION_KEY`.
- הגבלת ניסיונות: 5 כישלונות לאימייל / 20 ל-IP ב-15 דקות (גם לשלב MFA).
- הרשאות: `householdId` נלקח מהסשן בלבד; כל קריאה/כתיבה מסוננת לפיו; תפקידים OWNER/ADMIN/MEMBER/VIEWER נאכפים בשרת.
- CSRF: Server Actions של Next.js מאמתות Origin מול Host; נתיבי API הם GET לקריאה בלבד.
- XSS: React escaping, CSP (`frame-ancestors 'none'`, `connect-src 'self'`), X-Frame-Options, nosniff, HSTS בפרודקשן.
- SQL Injection: Prisma בלבד (שאילתות פרמטריות); אין SQL גולמי עם קלט משתמש.
- ולידציה: Zod בכל Server Action.
- אין שמירת סיסמאות בנק או מספרי כרטיס מלאים (רק 4 ספרות אחרונות); הפניות הסכמה מוצפנות.
- Audit Log: סיווג, פיצול, החזר, כללים, תקציב, התאמות, ייצוא, MFA, הרשאות.
- ייצוא ומחיקה מלאה של נתוני משק הבית; גיבוי מוצפן ושחזור (`scripts/backup.ts`).
- הגנת CSV/Formula injection בייצוא.

## חסר / לפני פריסה
- CSP עם nonce במקום `'unsafe-inline'` לסקריפטים.
- מדיניות retention ליומני ביקורת, LoginAttempt ו-Session (ניקוי מתוזמן).
- Secret Manager וסבב מפתחות (key rotation) — כרגע `.env`.
- סריקת תלויות (npm audit מדווח אזהרות בתלויות פיתוח) ובדיקת חדירות לפני פריסה.
- הזמנת משתמשים בדוא"ל ואיפוס סיסמה.
