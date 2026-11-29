import { cn } from "@/lib/utils";

/** valueBps: 10000 = 100% */
export function Progress({ valueBps, className }: { valueBps: number | null; className?: string }) {
  const pct = valueBps === null ? 0 : Math.min(valueBps / 100, 100);
  const color = valueBps === null ? "bg-muted-foreground/30" : valueBps >= 10000 ? "bg-red-500" : valueBps >= 9000 ? "bg-amber-500" : valueBps >= 7500 ? "bg-yellow-400" : "bg-primary";
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-secondary", className)} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full transition-all", color)} style={{ width: `${pct}%` }} />
    </div>
  );
}
