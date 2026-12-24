"use client";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from "recharts";

export const PALETTE = ["#0f8f86", "#3b6fd8", "#d19a22", "#8b5cf6", "#94a3b8", "#d1495b", "#2f9e6b", "#e07a3f"];
const tip = { contentStyle: { background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, fontSize: 12, color: "var(--fg)" }, itemStyle: { color: "var(--fg)" }, labelStyle: { color: "var(--muted)" } };
const axis = { tick: { fill: "var(--muted)", fontSize: 11 }, stroke: "var(--line)" };

export function TrendChart({ data }: { data: { date: string; leads: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={230}>
      <AreaChart data={data} margin={{ left: -20, right: 8, top: 8 }}>
        <defs><linearGradient id="trend" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#0f8f86" stopOpacity={0.3} /><stop offset="100%" stopColor="#0f8f86" stopOpacity={0} /></linearGradient></defs>
        <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="date" {...axis} tickFormatter={(d: string) => d.slice(5)} interval="preserveStartEnd" minTickGap={24} />
        <YAxis {...axis} allowDecimals={false} />
        <Tooltip {...tip} />
        <Area type="monotone" dataKey="leads" name="Leads added" stroke="#0f8f86" strokeWidth={2} fill="url(#trend)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function Donut({ data }: { data: { name: string; value: number }[] }) {
  const d = data.filter((x) => x.value > 0);
  return (
    <ResponsiveContainer width="100%" height={230}>
      <PieChart>
        <Pie data={d} dataKey="value" nameKey="name" innerRadius={52} outerRadius={82} paddingAngle={2} stroke="var(--surface)">
          {d.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
        </Pie>
        <Tooltip {...tip} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function Bars({ data, horizontal = false, height = 230, color = "#3b6fd8" }: { data: { name: string; value: number }[]; horizontal?: boolean; height?: number; color?: string }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ left: horizontal ? 10 : -20, right: 12, top: 4 }}>
        <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" horizontal={!horizontal} vertical={horizontal} />
        {horizontal ? <><XAxis type="number" {...axis} allowDecimals={false} /><YAxis type="category" dataKey="name" {...axis} width={110} /></> : <><XAxis dataKey="name" {...axis} interval={0} /><YAxis {...axis} allowDecimals={false} /></>}
        <Tooltip {...tip} cursor={{ fill: "var(--surface-2)" }} />
        <Bar dataKey="value" radius={4} fill={color}>{data.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}</Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function ChartEmpty({ text = "No data yet" }: { text?: string }) {
  return <div className="grid h-[230px] place-items-center text-xs text-muted">{text}</div>;
}
