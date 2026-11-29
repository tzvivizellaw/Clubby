import Link from "next/link";
import { Info } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Money } from "@/components/money";
import { cn } from "@/lib/utils";

export function Kpi({ label, minor, hint, href, tone, footnote, estimate }: { label: string; minor: number | null; hint: string; href?: string; tone?: "good" | "bad" | "warn"; footnote?: string; estimate?: boolean }) {
  const body = (
    <Card className={cn("h-full p-3 sm:p-4", href && "transition-colors hover:border-primary/40")}>
      <div className="flex items-start justify-between gap-1">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span title={hint} aria-label={hint} className="text-muted-foreground/60"><Info className="h-3.5 w-3.5" /></span>
      </div>
      <div className={cn("mt-1 text-lg font-bold sm:text-xl", tone === "good" && "text-emerald-600", tone === "bad" && "text-red-600", tone === "warn" && "text-amber-600")}>
        <Money minor={minor} cents={false} />
      </div>
      {footnote || estimate ? <div className="mt-0.5 text-[11px] text-muted-foreground">{estimate ? "הערכה · " : ""}{footnote}</div> : null}
    </Card>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}
