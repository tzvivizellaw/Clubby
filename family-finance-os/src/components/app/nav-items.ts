import { LayoutDashboard, Landmark, ListOrdered, PiggyBank, Flame, LineChart, Repeat, FileBarChart, Settings, Bell, GitMerge } from "lucide-react";

export const NAV = [
  { href: "/", label: "דשבורד", icon: LayoutDashboard },
  { href: "/transactions", label: "עסקאות", icon: ListOrdered },
  { href: "/budgets", label: "תקציבים", icon: PiggyBank },
  { href: "/cashflow", label: "תזרים", icon: LineChart },
  { href: "/accounts", label: "חשבונות וכרטיסים", icon: Landmark },
  { href: "/waste", label: "בזבוזים ומותרות", icon: Flame },
  { href: "/subscriptions", label: "מנויים והתחייבויות", icon: Repeat },
  { href: "/matches", label: "התאמות", icon: GitMerge },
  { href: "/reports", label: "דוחות", icon: FileBarChart },
  { href: "/alerts", label: "התראות", icon: Bell },
  { href: "/settings", label: "הגדרות", icon: Settings },
];
