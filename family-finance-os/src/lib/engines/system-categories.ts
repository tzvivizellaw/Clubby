import type { NecessityLevel } from "./types";

/** קטגוריות ברירת מחדל שנוצרות לכל משק בית חדש. ניתן לערוך/להוסיף. */
export const SYSTEM_CATEGORIES: { key: string; name: string; icon: string; color: string; kind: "EXPENSE" | "INCOME" | "TRANSFER" | "SAVINGS"; necessity: NecessityLevel }[] = [
  { key: "groceries", name: "מזון וסופרמרקט", icon: "shopping-cart", color: "#16a34a", kind: "EXPENSE", necessity: "essential" },
  { key: "housing", name: "דיור וחשבונות", icon: "home", color: "#0ea5e9", kind: "EXPENSE", necessity: "essential" },
  { key: "fuel", name: "תחבורה ודלק", icon: "fuel", color: "#f59e0b", kind: "EXPENSE", necessity: "essential" },
  { key: "public_transport", name: "תחבורה ציבורית ומוניות", icon: "bus", color: "#eab308", kind: "EXPENSE", necessity: "essential" },
  { key: "health", name: "בריאות ופארם", icon: "heart-pulse", color: "#ef4444", kind: "EXPENSE", necessity: "essential" },
  { key: "telecom", name: "תקשורת", icon: "smartphone", color: "#6366f1", kind: "EXPENSE", necessity: "essential" },
  { key: "insurance", name: "ביטוחים", icon: "shield", color: "#0f766e", kind: "EXPENSE", necessity: "essential" },
  { key: "education", name: "חינוך וילדים", icon: "graduation-cap", color: "#8b5cf6", kind: "EXPENSE", necessity: "essential" },
  { key: "restaurants", name: "מסעדות ובתי קפה", icon: "utensils", color: "#f97316", kind: "EXPENSE", necessity: "discretionary" },
  { key: "entertainment", name: "פנאי ובידור", icon: "ticket", color: "#d946ef", kind: "EXPENSE", necessity: "discretionary" },
  { key: "subscriptions", name: "מנויים דיגיטליים", icon: "repeat", color: "#a855f7", kind: "EXPENSE", necessity: "discretionary" },
  { key: "clothing", name: "ביגוד והנעלה", icon: "shirt", color: "#ec4899", kind: "EXPENSE", necessity: "discretionary" },
  { key: "online_shopping", name: "קניות אונליין", icon: "package", color: "#14b8a6", kind: "EXPENSE", necessity: "discretionary" },
  { key: "home_goods", name: "לבית", icon: "sofa", color: "#78716c", kind: "EXPENSE", necessity: "discretionary" },
  { key: "donations", name: "תרומות וצדקה", icon: "hand-heart", color: "#059669", kind: "EXPENSE", necessity: "essential" },
  { key: "fees", name: "עמלות בנק", icon: "landmark", color: "#64748b", kind: "EXPENSE", necessity: "essential" },
  { key: "cash", name: "משיכת מזומן", icon: "banknote", color: "#94a3b8", kind: "EXPENSE", necessity: "unreviewed" },
  { key: "uncategorized", name: "דורש סיווג", icon: "help-circle", color: "#9ca3af", kind: "EXPENSE", necessity: "unreviewed" },
  { key: "salary", name: "משכורת", icon: "briefcase", color: "#22c55e", kind: "INCOME", necessity: "essential" },
  { key: "other_income", name: "הכנסה אחרת", icon: "plus-circle", color: "#84cc16", kind: "INCOME", necessity: "essential" },
  { key: "transfer", name: "העברה פנימית", icon: "arrow-left-right", color: "#94a3b8", kind: "TRANSFER", necessity: "essential" },
  { key: "card_settlement", name: "חיוב כרטיס אשראי", icon: "credit-card", color: "#94a3b8", kind: "TRANSFER", necessity: "essential" },
  { key: "loans", name: "הלוואות ומשכנתא", icon: "building", color: "#475569", kind: "TRANSFER", necessity: "essential" },
  { key: "savings", name: "חיסכון והשקעות", icon: "piggy-bank", color: "#0d9488", kind: "SAVINGS", necessity: "essential" },
];

/**
 * כללי סיווג מערכתיים לפי מילות מפתח בשם בית העסק (בתי עסק נפוצים בישראל).
 * הכללים לעולם אינם מסווגים ל-waste.
 */
export const SYSTEM_RULES: { keywords: string[]; categoryKey: string }[] = [
  { categoryKey: "fuel", keywords: ["פז ", "פז-", "סונול", "דלק ", "דור אלון", "אלונית", "ten ", "yellow", "סד\"ש", "חניון", "פנגו", "pango", "cellopark", "סלופארק", "כביש 6", "מוסך"] },
  { categoryKey: "groceries", keywords: ["שופרסל", "רמי לוי", "יוחננוף", "ויקטורי", "מגה ", "טיב טעם", "אושר עד", "יינות ביתן", "חצי חינם", "קרפור", "carrefour", "מעדניית", "ירקות", "מכולת", "סופר ", "מאפיית", "קצביית", "am:pm", "פרש מרקט"] },
  { categoryKey: "health", keywords: ["סופר-פארם", "סופר פארם", "superpharm", "ניו פארם", "be ", "כללית", "מכבי", "מאוחדת", "לאומית", "בית מרקחת", "רופא", "אופטיק"] },
  { categoryKey: "telecom", keywords: ["פרטנר", "סלקום", "הוט ", "hot ", "בזק", "yes ", "גולן טלקום", "פלאפון", "012", "019", "וואלה מובייל", "רמי לוי תקשורת"] },
  { categoryKey: "housing", keywords: ["חברת החשמל", "חשמל", "מי ", "תאגיד המים", "מים ", "ארנונה", "עירית", "עיריית", "ועד בית", "סופרגז", "אמישראגז", "פזגז", "שכר דירה"] },
  { categoryKey: "insurance", keywords: ["הראל", "מגדל", "כלל ביטוח", "הפניקס", "מנורה", "איילון", "ביטוח ישיר", "aig", "ביטוח"] },
  { categoryKey: "public_transport", keywords: ["רב-קו", "רב קו", "rav-kav", "רכבת ישראל", "gett", "יאנגו", "yango", "אגד", "דן ", "מונית"] },
  { categoryKey: "restaurants", keywords: ["wolt", "וולט", "תן ביס", "10bis", "מקדונלד", "ארומה", "קפה", "cafe", "פיצה", "בורגר", "מסעדת", "שווארמה", "פלאפל", "גרג", "לנדוור", "סושי"] },
  { categoryKey: "subscriptions", keywords: ["netflix", "נטפליקס", "spotify", "ספוטיפיי", "disney", "apple.com", "google", "youtube", "icloud", "microsoft", "adobe", "dropbox", "chatgpt", "openai"] },
  { categoryKey: "entertainment", keywords: ["סינמה", "יס פלאנט", "cinema", "תיאטרון", "הופעה", "כרטיסים", "לונה פארק", "בריכה"] },
  { categoryKey: "clothing", keywords: ["זארה", "zara", "h&m", "קסטרו", "fox", "פוקס", "רנואר", "גולף", "נעלי", "אמריקן איגל", "terminal x", "טרמינל"] },
  { categoryKey: "online_shopping", keywords: ["amazon", "אמזון", "aliexpress", "עלי אקספרס", "ebay", "shein", "ksp", "באג", "איביי", "temu"] },
  { categoryKey: "home_goods", keywords: ["איקאה", "ikea", "ace ", "הום סנטר", "home center", "מחסני חשמל", "שקם אלקטריק", "ניצת הדובדבן"] },
  { categoryKey: "education", keywords: ["גן ", "צהרון", "בית ספר", "חוג", "קייטנה", "ספרים", "סטימצקי", "צומת ספרים", "אוניברסיט", "מכללת"] },
  { categoryKey: "donations", keywords: ["תרומה", "צדקה", "עמותת", "קרן "] },
  { categoryKey: "cash", keywords: ["משיכת מזומן", "כספומט", "atm"] },
  { categoryKey: "fees", keywords: ["עמלת", "עמלה", "דמי ניהול חשבון"] },
];
