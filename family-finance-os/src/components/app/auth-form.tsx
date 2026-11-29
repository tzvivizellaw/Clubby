"use client";
import { useActionState } from "react";
import type { FormState } from "@/app/auth-actions";
import { Button } from "@/components/ui/button";

export function AuthForm({ action, children, submit }: { action: (s: FormState, f: FormData) => Promise<FormState>; children: React.ReactNode; submit: string }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="space-y-4">
      {children}
      {state?.error ? <p className="rounded-md bg-red-50 p-2 text-sm text-red-700" role="alert">{state.error}</p> : null}
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "רגע..." : submit}</Button>
    </form>
  );
}
