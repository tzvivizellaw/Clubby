# ארכיטקטורה — Family Finance OS

## 1. ארכיטקטורה

```
Browser (PWA, RTL, Mobile-first)
   │  HTTPS, עוגיית סשן httpOnly (ללא tokens ב-JS)
   ▼
Next.js 15 App Router (Node runtime)
   ├─ Server Components — קריאה בלבד, requireAuth() בכל דף
   ├─ Server Actions — כל שינוי: requireAuth → Zod → שכבת נתונים (בדיקת householdId) → AuditLog
   ├─ Route Handlers /api/export/* — ייצוא CSV/Excel/JSON
   └─ middleware — הפניה ל-login ללא עוגייה (בדיקה זולה; אימות אמיתי בשרת)
        │
        ▼
src/lib
   ├─ core/       כסף (אגורות + decimal.js), תאריכים (Asia/Jerusalem), הצפנה AES-GCM, retry/backoff
   ├─ engines/    לוגיקה פיננסית טהורה (ללא DB) — נבדקת ביחידה
   │     ledger · matching · classification · recurring · budget · forecast · alerts
   ├─ providers/  FinancialDataProvider: MockProvider, CsvImportProvider (+ registry לספק עתידי)
   ├─ sync/       ingest (idempotent), sync-service (jobs, retry, partial failure), analysis
   ├─ data/       שכבת נתונים מאובטחת (כל שאילתה מסוננת ב-householdId)
   └─ auth/       bcrypt, סשנים, הגבלת ניסיונות, TOTP MFA
        │
        ▼
PostgreSQL (Prisma ORM)          scripts/worker.ts — סנכרון ברקע    scripts/backup.ts — גיבוי מוצפן
```

עקרונות: המנועים הפיננסיים אינם תלויים ב-DB או ב-UI; כל חישוב בדשבורד ניתן לשחזור מעסקאות (קישור לרמת העסקה); כל נתון נושא מקור (`sourceType`, `syncJobId`, `importBatchId`) ומועד.

## 2. מבנה תיקיות

```
family-finance-os/
├─ prisma/            schema.prisma, migrations/, seed.ts (נתוני דמה פיקטיביים)
├─ src/
│  ├─ app/
│  │  ├─ (app)/       דשבורד, transactions, accounts, budgets, waste, cashflow, subscriptions,
│  │  │               matches, reports, alerts, settings(+import), more, actions.ts
│  │  ├─ api/export/  transactions, report, all
│  │  ├─ login/ register/ auth-actions.ts
│  ├─ components/ui   רכיבי shadcn/ui (Button, Card, Input, Dialog, Badge, Progress)
│  ├─ components/app  גרפים (Recharts), טפסים, ניווט
│  ├─ lib/            (ראו למעלה)
│  └─ middleware.ts
├─ tests/unit         מנועים, כסף, תאריכים, CSV
├─ tests/integration  סנכרון, idempotency, הרשאות — מול PostgreSQL אמיתי (ffos_test)
├─ scripts/           worker.ts, backup.ts
└─ docs/              ARCHITECTURE.md, FORMULAS.md, SECURITY.md
```

## 3. סכמת בסיס הנתונים

ראו `prisma/schema.prisma` (24 ישויות): Household, User, Session, LoginAttempt, HouseholdMember, FinancialInstitution, FinancialConnection, FinancialAccount, PaymentCard, Transaction, TransactionSplit, Merchant, Category, ClassificationRule, MonthlyBudget (חודשי/שנתי/אירוע, לפי בן משפחה), BudgetAllocation (rollover), RecurringPayment, Loan, LoanPayment, SavingsGoal, ForecastEntry, Alert, SyncJob, ImportBatch, TransactionMatch, AuditLog.

נקודות מפתח:
- `Transaction.amountMinor INT` + `currency`, `originalAmountMinor/originalCurrency/exchangeRate (string decimal)`.
- `@@unique([householdId, dedupeKey])` + `aliasKeys[]` — מניעת כפילויות בסנכרון/יבוא, כולל ממתינה→סופית.
- `transactionDate / postingDate / billingDate` כ-`DATE`.
- `categoryLocked` — תיקון ידני גובר על כל מנוע.
- `TransactionMatch` — חיוב כרטיס↔בנק, העברה פנימית, כפילות; סטטוס SUGGESTED/AUTO_CONFIRMED/CONFIRMED/REJECTED.

## 4. אבני דרך

| שלב | תוכן | סטטוס |
|---|---|---|
| 1 — MVP | התחברות + MFA, נתוני דמה (2 חשבונות, 2 כרטיסים), יבוא CSV, דשבורד, עסקאות, קטגוריות, כללים, תקציבים, מנוע התאמה, התראות, דוחות, תזרים, מנויים, ייצוא | **בוצע** |
| 2 — נתונים אמיתיים | בחירת ספק מורשה, מימוש `FinancialDataProvider`, חידוש הסכמה, ניטור, תור עבודות עמיד | ממתין לבחירת ספק ואישור |
| 3 — מודיעין | ספק AI (בהסכמה), המלצות חיסכון, דוח משפחתי חכם | ממתין לאישור מדיניות פרטיות |
| 4 — הרחבות | נכסים, השקעות, סימולציות, תכנון שנתי | עתידי |

## 5. אינטגרציות שדורשות ספק חיצוני

| צורך | אפשרויות (לבחירתכם) | הערות |
|---|---|---|
| בנקאות פתוחה (חשבונות + כרטיסים) | ספקי מידע פיננסי בעלי רישיון מרשות ניירות ערך/בנק ישראל לפי חוק שירות מידע פיננסי | יש לאמת רישוי, כיסוי בנקים וחברות אשראי, עלויות, SLA ותנאי שימוש. **לא נבחר ספק.** |
| AI לסיווג | Claude API או מודל מקומי | רק בהסכמה מפורשת; לשלוח תיאור+סכום בלבד |
| אירוח | שרת עצמי / ענן (Vercel+Neon, AWS, GCP, Azure) | לא נבחר — דורש אישור |
| דוא"ל להזמנות/התראות | SMTP עצמי / SES / Resend | לא מומש |
| Secret Manager | ספק הענן שייבחר | כרגע `.env` מקומי בלבד |

## 6. סיכונים

**אבטחה**: דליפת נתונים פיננסיים (מטופל: הפרדת משקי בית בכל שאילתה + בדיקות אינטגרציה, סשנים httpOnly, CSP, rate-limit, MFA, הצפנת סודות); גישה לא מורשית לגיבויים (גיבוי מוצפן AES-GCM); הזרקת נוסחאות בייצוא CSV (מטופל ב-`safeCell`); CSRF (Server Actions מאמתות Origin; ייצוא GET בלבד ללא שינוי מצב).
**פרטיות**: שליחת מידע ל-AI (חסום עד הסכמה + ספק); מחיקת נתונים (מחיקה מלאה עם cascade); שמירת יומני ביקורת — יש להגדיר retention.
**דיוק פיננסי**: ספירה כפולה (מנוע התאמה + בדיקות); חיוב כרטיס ללא פירוט (התראה ייעודית — אחרת ההוצאות נעלמות מהתקציב); נתוני CSV לא אחידים בין בנקים (מיפוי עמודות + דיווח שגיאות לכל שורה); זיהוי שגוי של העברה פנימית (אישור אוטומטי רק בציון גבוה, ניתן לביטול); הערכות בתחזית (מסומנות במפורש).
