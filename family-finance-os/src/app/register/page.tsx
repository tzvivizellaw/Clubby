import Link from "next/link";
import { registerAction } from "@/app/auth-actions";
import { AuthForm } from "@/components/app/auth-form";
import { Input, Label } from "@/components/ui/input";
import { AuthShell } from "@/components/app/auth-shell";

export default function RegisterPage() {
  return (
    <AuthShell title="יצירת משק בית" subtitle="משק בית חדש מתחיל ריק — בלי נתוני דמה">
      <AuthForm action={registerAction} submit="הרשמה">
        <div className="space-y-1.5"><Label htmlFor="displayName">שם</Label><Input id="displayName" name="displayName" required /></div>
        <div className="space-y-1.5"><Label htmlFor="householdName">שם משק הבית</Label><Input id="householdName" name="householdName" required placeholder="למשל: משפחת כהן" /></div>
        <div className="space-y-1.5"><Label htmlFor="email">אימייל</Label><Input id="email" name="email" type="email" required dir="ltr" autoComplete="username" /></div>
        <div className="space-y-1.5"><Label htmlFor="password">סיסמה (10 תווים לפחות)</Label><Input id="password" name="password" type="password" minLength={10} required dir="ltr" autoComplete="new-password" /></div>
      </AuthForm>
      <p className="mt-4 text-center text-sm text-muted-foreground">כבר רשומים? <Link className="text-primary underline" href="/login">כניסה</Link></p>
    </AuthShell>
  );
}
