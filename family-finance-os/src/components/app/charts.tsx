"use client";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const ils = (agorot: number) => new Intl.NumberFormat("he-IL", { style: "currency", currency: "ILS", maximumFractionDigits: 0 }).format(agorot / 100);
const short = (agorot: number) => { const v = agorot / 100; return Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}K` : `${Math.round(v)}`; };
const tooltipStyle = { direction: "rtl" as const, borderRadius: 8, fontSize: 12 };

export function SpendOverMonthChart({ data }: { data: { day: number; current: number | null; previous: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={data} margin={{ left: 4, right: 4, top: 8 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
        <XAxis dataKey="day" tick={{ fontSize: 11 }} reversed />
        <YAxis tickFormatter={short} tick={{ fontSize: 11 }} width={40} orientation="right" />
        <Tooltip formatter={(v: number) => ils(v)} labelFormatter={(d) => `יום ${d}`} contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Line type="monotone" dataKey="current" name="החודש" stroke="#0f766e" strokeWidth={2.5} dot={false} connectNulls={false} />
        <Line type="monotone" dataKey="previous" name="חודש קודם" stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="4 4" dot={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function CategoryPie({ data }: { data: { name: string; value: number; color: string }[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} paddingAngle={2}>
          {data.map((d) => <Cell key={d.name} fill={d.color} />)}
        </Pie>
        <Tooltip formatter={(v: number) => ils(v)} contentStyle={tooltipStyle} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function BudgetVsActualChart({ data }: { data: { name: string; planned: number; actual: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(200, data.length * 28)}>
      <BarChart data={data} layout="vertical" margin={{ left: 4, right: 4 }}>
        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e5e7eb" />
        <XAxis type="number" tickFormatter={short} tick={{ fontSize: 11 }} reversed />
        <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 11, textAnchor: "end" }} orientation="right" />
        <Tooltip formatter={(v: number) => ils(v)} contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="planned" name="תקציב" fill="#cbd5e1" radius={[4, 0, 0, 4]} />
        <Bar dataKey="actual" name="בפועל" fill="#0f766e" radius={[4, 0, 0, 4]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function ForecastChart({ data, height = 240 }: { data: { date: string; base: number; optimistic: number; conservative: number }[]; height?: number }) {
  const fmtDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ left: 4, right: 4, top: 8 }}>
        <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#0f766e" stopOpacity={0.25} /><stop offset="100%" stopColor="#0f766e" stopOpacity={0} /></linearGradient></defs>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
        <XAxis dataKey="date" tickFormatter={fmtDate} tick={{ fontSize: 11 }} minTickGap={24} reversed />
        <YAxis tickFormatter={short} tick={{ fontSize: 11 }} width={44} orientation="right" />
        <Tooltip formatter={(v: number) => ils(v)} labelFormatter={(d: string) => fmtDate(d)} contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Area type="monotone" dataKey="optimistic" name="אופטימי" stroke="#22c55e" fill="none" strokeDasharray="3 3" dot={false} />
        <Area type="monotone" dataKey="base" name="בסיס" stroke="#0f766e" strokeWidth={2.5} fill="url(#g)" dot={false} />
        <Area type="monotone" dataKey="conservative" name="שמרני" stroke="#f97316" fill="none" strokeDasharray="3 3" dot={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function MonthlyBarsChart({ data }: { data: { month: string; income: number; expenses: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ left: 4, right: 4 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
        <XAxis dataKey="month" tick={{ fontSize: 11 }} reversed />
        <YAxis tickFormatter={short} tick={{ fontSize: 11 }} width={44} orientation="right" />
        <Tooltip formatter={(v: number) => ils(v)} contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="income" name="הכנסות" fill="#22c55e" radius={[4, 4, 0, 0]} />
        <Bar dataKey="expenses" name="הוצאות צרכניות" fill="#0f766e" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function TrendLine({ data, dataKey, name }: { data: Record<string, number | string>[]; dataKey: string; name: string }) {
  return (
    <ResponsiveContainer width="100%" height={180}>
      <LineChart data={data} margin={{ left: 4, right: 4, top: 8 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
        <XAxis dataKey="month" tick={{ fontSize: 11 }} reversed />
        <YAxis tickFormatter={short} tick={{ fontSize: 11 }} width={40} orientation="right" />
        <Tooltip formatter={(v: number) => ils(v)} contentStyle={tooltipStyle} />
        <Line type="monotone" dataKey={dataKey} name={name} stroke="#f97316" strokeWidth={2.5} />
      </LineChart>
    </ResponsiveContainer>
  );
}
