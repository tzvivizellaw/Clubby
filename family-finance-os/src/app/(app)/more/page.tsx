import Link from "next/link";
import { NAV } from "@/components/app/nav-items";
import { Card } from "@/components/ui/card";

export default function MorePage() {
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">עוד</h1>
      <Card className="divide-y">
        {NAV.map((n) => <Link key={n.href} href={n.href} className="flex items-center gap-3 p-4 text-sm hover:bg-secondary"><n.icon className="h-5 w-5 text-muted-foreground" />{n.label}</Link>)}
      </Card>
    </div>
  );
}
