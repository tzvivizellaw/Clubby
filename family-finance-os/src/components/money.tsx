import { formatMinor } from "@/lib/core/money";
import { cn } from "@/lib/utils";

/** תצוגת סכום: תמיד LTR מבודד בתוך טקסט RTL. null → "—" (חסר, לא אפס). */
export function Money({ minor, className, signed = false, colored = false, cents = true, currency }: { minor: number | null | undefined; className?: string; signed?: boolean; colored?: boolean; cents?: boolean; currency?: string }) {
  if (minor === null || minor === undefined) return <span className={cn("num text-muted-foreground", className)} title="נתון חסר">—</span>;
  const text = formatMinor(Math.abs(minor), { cents, currency });
  const sign = signed ? (minor > 0 ? "+" : minor < 0 ? "−" : "") : minor < 0 ? "−" : "";
  return <span className={cn("num", colored && minor > 0 && "text-emerald-600", colored && minor < 0 && "text-foreground", className)}>{sign}{text}</span>;
}
