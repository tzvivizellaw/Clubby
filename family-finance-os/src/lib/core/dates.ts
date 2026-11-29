/**
 * תאריכים פיננסיים = "תאריך לוח" (YYYY-MM-DD) לפי Asia/Jerusalem.
 * בבסיס הנתונים הם נשמרים כ-DATE; Prisma מחזיר Date ב-UTC חצות. לכן כל החישובים
 * נעשים על מחרוזות ISO או על Date ב-UTC חצות — לעולם לא על שעון מקומי של השרת.
 */
export const TZ = "Asia/Jerusalem";

export type ISODate = string; // YYYY-MM-DD

const dtf = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

export function todayIL(now: Date = new Date()): ISODate {
  return dtf.format(now);
}

export function toISODate(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}

export function fromISODate(s: ISODate): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`Invalid ISO date ${s}`);
  const d = new Date(`${s}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || toISODate(d) !== s) throw new Error(`Invalid date ${s}`);
  return d;
}

export function addDays(s: ISODate, days: number): ISODate {
  const d = fromISODate(s);
  d.setUTCDate(d.getUTCDate() + days);
  return toISODate(d);
}

export function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** הוספת חודשים עם הצמדה לסוף חודש (31/01 + 1 → 28/02). */
export function addMonths(s: ISODate, months: number, preferDay?: number): ISODate {
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const day = Math.min(preferDay ?? d, daysInMonth(ny, nm));
  return `${ny}-${String(nm).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((fromISODate(b).getTime() - fromISODate(a).getTime()) / 86_400_000);
}

export function monthStart(s: ISODate): ISODate {
  return `${s.slice(0, 7)}-01`;
}

export function monthEnd(s: ISODate): ISODate {
  const [y, m] = s.split("-").map(Number) as [number, number];
  return `${s.slice(0, 7)}-${String(daysInMonth(y, m)).padStart(2, "0")}`;
}

export function monthKey(s: ISODate): string {
  return s.slice(0, 7);
}

export function monthRange(year: number, month1: number): { start: ISODate; end: ISODate } {
  const start = `${year}-${String(month1).padStart(2, "0")}-01`;
  return { start, end: monthEnd(start) };
}

export function isBetween(s: ISODate, start: ISODate, end: ISODate): boolean {
  return s >= start && s <= end;
}

/** dd/mm/yyyy, d.m.yy, yyyy-mm-dd → ISO */
export function parseFlexibleDate(input: string): ISODate {
  const s = input.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    const iso = `${m[1]}-${m[2]!.padStart(2, "0")}-${m[3]!.padStart(2, "0")}`;
    fromISODate(iso);
    return iso;
  }
  m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})$/);
  if (m) {
    const year = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
    const iso = `${year}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
    fromISODate(iso);
    return iso;
  }
  throw new Error(`Unrecognized date: "${input}"`);
}

const heDate = new Intl.DateTimeFormat("he-IL", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });
const heMonth = new Intl.DateTimeFormat("he-IL", { timeZone: "UTC", month: "long", year: "numeric" });
const heDateTime = new Intl.DateTimeFormat("he-IL", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function formatDateHe(d: Date | ISODate | null | undefined): string {
  if (!d) return "—";
  return heDate.format(typeof d === "string" ? fromISODate(d) : d);
}
export function formatMonthHe(s: ISODate): string {
  return heMonth.format(fromISODate(monthStart(s)));
}
export function formatDateTimeHe(d: Date | null | undefined): string {
  if (!d) return "—";
  return heDateTime.format(d);
}
