"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { syncAllAction } from "@/app/(app)/actions";

export function SyncButton({ size = "sm" }: { size?: "sm" | "default" }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();
  return (
    <span className="inline-flex items-center gap-2">
      <Button size={size} variant="outline" disabled={pending} onClick={() => start(async () => {
        const r = await syncAllAction();
        setMsg(r.ok ? (r.data && r.data.succeeded + r.data.failed === 0 ? "אין מקורות לסנכרון" : `סונכרנו ${r.data?.succeeded ?? 0} מקורות${r.data?.failed ? `, ${r.data.failed} נכשלו` : ""}`) : r.error);
        router.refresh();
      })}>
        <RefreshCw className={pending ? "animate-spin" : ""} />{pending ? "מסנכרן..." : "סנכרון נתונים"}
      </Button>
      {msg ? <span className="text-xs text-muted-foreground" role="status">{msg}</span> : null}
    </span>
  );
}
