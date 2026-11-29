"use client";
import { Button } from "@/components/ui/button";
export function PrintButton({ children }: { children: React.ReactNode }) {
  return <Button type="button" size="sm" variant="outline" onClick={() => window.print()} title="שמירה כ-PDF דרך חלון ההדפסה">{children}</Button>;
}
