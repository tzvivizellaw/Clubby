import { mfaAction } from "@/app/auth-actions";
import { AuthForm } from "@/components/app/auth-form";
import { Input, Label } from "@/components/ui/input";
import { AuthShell } from "@/components/app/auth-shell";

export default function MfaPage() {
  return (
    <AuthShell title="אימות דו-שלבי" subtitle="הזינו את הקוד בן 6 הספרות מאפליקציית האימות">
      <AuthForm action={mfaAction} submit="אימות">
        <div className="space-y-1.5"><Label htmlFor="code">קוד</Label><Input id="code" name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" required dir="ltr" /></div>
      </AuthForm>
    </AuthShell>
  );
}
