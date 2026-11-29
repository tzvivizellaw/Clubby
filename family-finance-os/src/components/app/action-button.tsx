"use client";
import { useTransition, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, type ButtonProps } from "@/components/ui/button";
import type { ActionResult } from "@/app/(app)/actions";

/** כפתור שמפעיל Server Action ומציג שגיאה/הצלחה. */
export function ActionButton({ action, children, confirm, successText, ...props }: Omit<ButtonProps, "onClick" | "action"> & { action: () => Promise<ActionResult<unknown>>; confirm?: string; successText?: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button {...props} disabled={pending || props.disabled} onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        start(async () => {
          const r = await action();
          setMsg(r.ok ? (successText ? { ok: true, text: successText } : null) : { ok: false, text: r.error });
          router.refresh();
        });
      }}>{pending ? "..." : children}</Button>
      {msg ? <span className={msg.ok ? "text-xs text-emerald-700" : "text-xs text-red-600"} role="status">{msg.text}</span> : null}
    </span>
  );
}
