# Family Finance OS

> **EN** — A household finance system for Israeli families (Hebrew, RTL, ILS, Asia/Jerusalem). Unifies bank accounts and credit cards, prevents double-counting of card bills, classifies transactions, manages budgets, detects subscriptions, forecasts 90-day cash flow and produces reports. Phase 1 (MVP) is implemented with fictional demo data and CSV import. **No real bank connection exists yet.**
>
> **HE** — מערכת לניהול פיננסי משפחתי בישראל (עברית, RTL, ש"ח, שעון ישראל). מאחדת חשבונות בנק וכרטיסי אשראי, מונעת ספירה כפולה של חיובי אשראי, מסווגת עסקאות, מנהלת תקציבים, מזהה מנויים, חוזה תזרים ל-90 יום ומפיקה דוחות. שלב 1 (MVP) מומש עם נתוני דמה פיקטיביים ויבוא CSV. **אין עדיין חיבור לבנק אמיתי.**

---

## Stack / טכנולוגיות
Next.js 15 (App Router) · React 19 · TypeScript strict · Tailwind CSS · shadcn/ui-style components (Radix) · Recharts · Lucide · PostgreSQL 16 · Prisma 6 · Zod · Vitest · PWA (manifest + service worker)

## Quick start / הפעלה מקומית

```bash
cd family-finance-os
npm install
cp .env.example .env          # fill APP_ENCRYPTION_KEY / SESSION_SECRET / BACKUP_ENCRYPTION_KEY: openssl rand -base64 32
# PostgreSQL on 127.0.0.1:5433 with databases ffos + ffos_test (see .env.example)
npx prisma migrate deploy
npm run db:seed               # fictional demo household
npm run dev                   # http://localhost:3100
```

Demo login / כניסת דמה: `demo@family-finance.local` / `Demo-Password-2026` — **fictional data only / נתונים פיקטיביים בלבד**.
A newly registered household starts empty (no demo data). / משק בית חדש נפתח ריק.

| Command | Purpose / מטרה |
|---|---|
| `npm test` | 55 unit + integration tests (needs `ffos_test` DB) / בדיקות |
| `npm run typecheck` | TypeScript strict |
| `npm run build && npm start` | production build / בנייה לפרודקשן |
| `npm run worker -- --once` | background sync + alerts / סנכרון רקע |
| `npm run backup` / `npx tsx scripts/backup.ts --restore <file>` | encrypted backup & restore / גיבוי מוצפן ושחזור |

## Screens / מסכים
A דשבורד (8 KPI + 4 גרפים + פעולות מהירות) · B חשבונות וכרטיסים · C כל העסקאות (חיפוש, סינון, עריכה, פיצול, שיוך, החזר, CSV/Excel) · D תקציבים (חודשי/שנתי/אירוע/לבן משפחה, העברת יתרה, חיסכון מינימלי) · E בזבוזים ומותרות · F תזרים 90 יום (בסיס/אופטימי/שמרני) · G מנויים, הלוואות ויעדי חיסכון · H דוחות (Excel, PDF דרך הדפסה) · I הגדרות (משתמשים, קטגוריות, כללים, מדיניות, MFA, ייצוא/מחיקה) · התאמות · התראות · יבוא CSV.

## Key guarantees / הבטחות מרכזיות
- Money is integer agorot; never float. / כסף באגורות שלמות בלבד.
- Card purchase counts once at purchase date; the bank debit from the card issuer is matched and excluded. / רכישה בכרטיס נספרת פעם אחת; חיוב הבנק מותאם ומוחרג.
- Uncertain matches wait for user approval. / התאמה לא ודאית ממתינה לאישור.
- Manual classification beats rules and AI; every change is audit-logged; `waste` only via an explicitly approved rule. / ידני גובר; Audit Log; "בזבוז" רק בכלל מאושר.
- Re-sync / re-import never duplicates; pending→posted updates in place. / סנכרון חוזר לא יוצר כפילויות.
- Missing data is shown as missing (—), never as 0. / נתון חסר מוצג כחסר.

## Docs / תיעוד
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — architecture, folders, schema, milestones, external integrations, risks
- [docs/FORMULAS.md](docs/FORMULAS.md) — every KPI and engine formula
- [docs/SECURITY.md](docs/SECURITY.md) — implemented controls and pre-deploy gaps

## Status / סטטוס
**Phase 1 (MVP): done.** Phase 2 (real open-banking provider) requires choosing a licensed Israeli provider and your approval. AI classification is disabled until a provider and privacy policy are approved.
**שלב 1: הושלם.** שלב 2 מחייב בחירת ספק מידע פיננסי מורשה ואישורכם. סיווג AI כבוי עד אישור ספק ומדיניות פרטיות.
