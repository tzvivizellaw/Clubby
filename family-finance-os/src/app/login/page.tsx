import Link from "next/link";
import { loginAction } from "@/app/auth-actions";
import { AuthForm } from "@/components/app/auth-form";
import { Input, Label } from "@/components/ui/input";
import { AuthShell } from "@/components/app/auth-shell";

export default function LoginPage() {
  return (
    <AuthShell title="כניסה" subtitle="ניהול הכסף של המשפחה במקום אחד">
      <AuthForm action={loginAction} submit="כניסה">
        <div className="space-y-1.5"><Label htmlFor="email">אימייל</Label><Input id="email" name="email" type="email" autoComplete="username" required dir="ltr" /></div>
        <div className="space-y-1.5"><Label htmlFor="password">סיסמה</Label><Input id="password" name="password" type="password" autoComplete="current-password" required dir="ltr" /></div>
      </AuthForm>
      <p className="mt-4 text-center text-sm text-muted-foreground">אין חשבון? <Link className="text-primary underline" href="/register">הרשמה</Link></p>
    </AuthShell>
  );
}
