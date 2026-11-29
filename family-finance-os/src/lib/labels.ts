export const NECESSITY_LABEL: Record<string, string> = { essential: "חיוני", discretionary: "לא חיוני", waste: "בזבוז", unreviewed: "לא נבדק" };
export const NECESSITY_VARIANT: Record<string, "success" | "info" | "destructive" | "outline"> = { essential: "success", discretionary: "info", waste: "destructive", unreviewed: "outline" };
export const TX_TYPE_LABEL: Record<string, string> = {
  EXPENSE: "הוצאה", INCOME: "הכנסה", REFUND: "זיכוי", INTERNAL_TRANSFER: "העברה פנימית", CARD_SETTLEMENT: "חיוב כרטיס", LOAN_PAYMENT: "החזר הלוואה",
  SAVINGS_DEPOSIT: "חיסכון", INVESTMENT: "השקעה", INTEREST: "ריבית", FEE: "עמלה", ADJUSTMENT: "התאמה",
};
export const TX_STATUS_LABEL: Record<string, string> = { PENDING: "ממתינה", POSTED: "סופית", CANCELLED: "בוטלה" };
export const SOURCE_LABEL: Record<string, string> = { MOCK: "דמה", CSV: "קובץ CSV", MANUAL: "ידני", OPEN_BANKING: "בנקאות פתוחה" };
export const CLASS_SOURCE_LABEL: Record<string, string> = { MANUAL: "ידני", USER_RULE: "כלל אישי", MERCHANT: "בית עסק מוכר", SYSTEM_RULE: "כלל מערכת", AI: "AI", NONE: "לא סווג" };
export const CONN_STATUS_LABEL: Record<string, string> = { NOT_CONNECTED: "לא מחובר", DEMO: "דמה (לא חיבור אמיתי)", ACTIVE: "מחובר", CONSENT_EXPIRED: "הרשאה פגה", ERROR: "שגיאה", DISCONNECTED: "מנותק" };
export const OWNERSHIP_LABEL: Record<string, string> = { PERSONAL: "פרטי", JOINT: "משותף", BUSINESS: "עסקי" };
export const ROLE_LABEL: Record<string, string> = { OWNER: "בעלים", ADMIN: "מנהל", MEMBER: "חבר", VIEWER: "צפייה בלבד" };
export const FREQ_LABEL: Record<string, string> = { WEEKLY: "שבועי", MONTHLY: "חודשי", BIMONTHLY: "דו-חודשי", QUARTERLY: "רבעוני", YEARLY: "שנתי" };
export const MATCH_TYPE_LABEL: Record<string, string> = { CARD_SETTLEMENT: "חיוב כרטיס ↔ בנק", INTERNAL_TRANSFER: "העברה פנימית", REFUND: "זיכוי", PENDING_TO_POSTED: "ממתינה→סופית", DUPLICATE: "חשד לכפילות" };
export const MATCH_STATUS_LABEL: Record<string, string> = { SUGGESTED: "ממתין לאישור", AUTO_CONFIRMED: "אושר אוטומטית", CONFIRMED: "אושר", REJECTED: "נדחה" };
export const FORECAST_KIND_LABEL: Record<string, string> = { CONFIRMED: "מאומת", KNOWN_COMMITMENT: "התחייבות ידועה", ESTIMATE: "הערכה" };
