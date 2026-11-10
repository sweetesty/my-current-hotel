"use client";

import * as React from "react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from "recharts";

import type { CurrencyCode } from "@/lib/format";
import { formatMoney } from "@/lib/format";

/**
 * Charts share one palette, one grid treatment and one tooltip, so a host
 * dashboard reads as a single system rather than a collection of widgets.
 * Colours come from the design tokens, resolved at runtime so both themes work.
 */
const useTokens = () => {
  const [tokens, setTokens] = React.useState({
    brand: "#1f5e4b",
    accent: "#e8a33d",
    grid: "#e2e6e4",
    text: "#5d6865",
    surface: "#ffffff",
    border: "#e2e6e4",
  });

  React.useEffect(() => {
    const read = () => {
      const s = getComputedStyle(document.documentElement);
      setTokens({
        brand: s.getPropertyValue("--brand").trim() || "#1f5e4b",
        accent: s.getPropertyValue("--accent").trim() || "#e8a33d",
        grid: s.getPropertyValue("--border-subtle").trim() || "#e2e6e4",
        text: s.getPropertyValue("--fg-muted").trim() || "#5d6865",
        surface: s.getPropertyValue("--surface-overlay").trim() || "#ffffff",
        border: s.getPropertyValue("--border").trim() || "#e2e6e4",
      });
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  return tokens;
};

function ChartTooltip({
  active,
  payload,
  label,
  currency,
  surface,
  border,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string; dataKey?: string }[];
  label?: string;
  currency: CurrencyCode;
  surface: string;
  border: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div
      className="rounded-lg px-3 py-2 text-body-sm shadow-e3"
      style={{ background: surface, border: `1px solid ${border}` }}
    >
      <p className="mb-1 font-semibold text-fg">{label}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex items-center gap-2 text-fg-muted">
          <span className="size-2 rounded-full" style={{ background: p.color }} aria-hidden />
          {p.name}:{" "}
          <span className="font-medium text-fg tnum">
            {p.dataKey === "bookings" ? p.value : formatMoney(p.value ?? 0, currency, { compact: true })}
          </span>
        </p>
      ))}
    </div>
  );
}

export function RevenueChart({
  data,
  currency,
  height = 280,
}: {
  data: { label: string; netMinor: number; bookings: number }[];
  currency: CurrencyCode;
  height?: number;
}) {
  const t = useTokens();

  return (
    <div style={{ height }} role="img" aria-label="Net earnings by month">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="revFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={t.brand} stopOpacity={0.28} />
              <stop offset="100%" stopColor={t.brand} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={t.grid} vertical={false} />
          <XAxis
            dataKey="label"
            stroke={t.text}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 12 }}
          />
          <YAxis
            stroke={t.text}
            tickLine={false}
            axisLine={false}
            width={56}
            tick={{ fontSize: 12 }}
            tickFormatter={(v: number) => formatMoney(v, currency, { compact: true })}
          />
          <Tooltip
            content={<ChartTooltip currency={currency} surface={t.surface} border={t.border} />}
            cursor={{ stroke: t.grid }}
          />
          <Area
            type="monotone"
            dataKey="netMinor"
            name="Net earnings"
            stroke={t.brand}
            strokeWidth={2}
            fill="url(#revFill)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function OccupancyChart({
  data,
  height = 220,
}: {
  data: { label: string; occupancy: number }[];
  height?: number;
}) {
  const t = useTokens();

  return (
    <div style={{ height }} role="img" aria-label="Occupancy rate by month">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={t.grid} vertical={false} />
          <XAxis dataKey="label" stroke={t.text} tickLine={false} axisLine={false} tick={{ fontSize: 12 }} />
          <YAxis
            stroke={t.text}
            tickLine={false}
            axisLine={false}
            width={40}
            tick={{ fontSize: 12 }}
            tickFormatter={(v: number) => `${v}%`}
            domain={[0, 100]}
          />
          <Tooltip
            cursor={{ fill: t.grid, opacity: 0.4 }}
            formatter={(v) => [`${Number(v ?? 0).toFixed(0)}%`, "Occupancy"]}
            contentStyle={{
              background: t.surface,
              border: `1px solid ${t.border}`,
              borderRadius: 10,
              fontSize: 13,
            }}
          />
          <Bar dataKey="occupancy" radius={[4, 4, 0, 0]} maxBarSize={36}>
            {data.map((d, i) => (
              // Months under 50% are flagged in amber so gaps are obvious at a glance.
              <Cell key={i} fill={d.occupancy >= 50 ? t.brand : t.accent} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BookingsChart({
  data,
  height = 220,
}: {
  data: { label: string; bookings: number }[];
  height?: number;
}) {
  const t = useTokens();

  return (
    <div style={{ height }} role="img" aria-label="Bookings by month">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={t.grid} vertical={false} />
          <XAxis dataKey="label" stroke={t.text} tickLine={false} axisLine={false} tick={{ fontSize: 12 }} />
          <YAxis stroke={t.text} tickLine={false} axisLine={false} width={32} tick={{ fontSize: 12 }} allowDecimals={false} />
          <Legend wrapperStyle={{ fontSize: 13, color: t.text }} />
          <Tooltip
            cursor={{ fill: t.grid, opacity: 0.4 }}
            contentStyle={{
              background: t.surface,
              border: `1px solid ${t.border}`,
              borderRadius: 10,
              fontSize: 13,
            }}
          />
          <Bar dataKey="bookings" name="Bookings" fill={t.brand} radius={[4, 4, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
