"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { importCsvAction } from "@/app/(app)/actions";

export function CsvImportForm({ targets }: { targets: { value: string; label: string }[] }) {
  const [result, setResult] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ row: number; message: string }[]>([]);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!targets.length) return <p className="text-sm text-muted-foreground">הוסיפו קודם חשבון או כרטיס בעמוד &quot;חשבונות וכרטיסים&quot;.</p>;
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      const file = f.get("file") as File | null;
      if (!file || !file.size) return;
      if (file.size > 5_000_000) { setResult("הקובץ גדול מדי (עד 5MB)"); return; }
      start(async () => {
        const buf = await file.arrayBuffer();
        // תמיכה בקבצים בקידוד UTF-8 או Windows-1255 (נפוץ בקבצי בנקים ישראליים)
        let text = new TextDecoder("utf-8").decode(buf);
        if (text.includes("�")) text = new TextDecoder("windows-1255").decode(buf);
        const r = await importCsvAction({ fileName: file.name, text, target: String(f.get("target")), positiveIsExpense: f.get("sign") === "positive" });
        if (r.ok && r.data) { setResult(`נוספו ${r.data.created} עסקאות · ${r.data.duplicates} כבר היו קיימות · ${r.data.errors.length} שורות שגויות`); setErrors(r.data.errors); router.refresh(); }
        else if (!r.ok) setResult(r.error);
      });
    }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5"><Label htmlFor="target">שיוך לחשבון / כרטיס</Label><Select id="target" name="target">{targets.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</Select></div>
        <div className="space-y-1.5"><Label htmlFor="sign">פורמט סכום</Label><Select id="sign" name="sign"><option value="positive">סכום חיובי = חיוב (פירוט כרטיס)</option><option value="signed">שלילי = חיוב (דף חשבון)</option></Select></div>
        <div className="space-y-1.5"><Label htmlFor="file">קובץ CSV</Label><Input id="file" name="file" type="file" accept=".csv,text/csv" required /></div>
      </div>
      <Button type="submit" disabled={pending}>{pending ? "מייבא..." : "יבוא"}</Button>
      {result ? <p className="text-sm" role="status">{result}</p> : null}
      {errors.length ? <ul className="text-xs text-red-600">{errors.map((er) => <li key={er.row}>שורה {er.row}: {er.message}</li>)}</ul> : null}
    </form>
  );
}
