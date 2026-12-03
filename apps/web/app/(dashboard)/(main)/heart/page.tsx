"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { Heart, TrendingDown, TrendingUp, Minus, Cable } from "lucide-react";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";
import { TitleActionHeader } from "@/components/title-action-header";
import { HeartVisualizer } from "./heart-visualizer";
import { LatestHeartTrends } from "./latest-heart-trends";
import { LiveHeartRate } from "./live-heart-rate";
import { RecordedHeartRate } from "./recorded-heart-rate";

const RANGES = [
  { key: "1m", label: "1M", days: 30 },
  { key: "3m", label: "3M", days: 90 },
  { key: "6m", label: "6M", days: 180 },
  { key: "1y", label: "1Y", days: 365 },
  { key: "all", label: "All", days: null },
] as const;
type RangeKey = (typeof RANGES)[number]["key"];

type Better = "lower" | "higher" | "neutral";

interface MetricConfig {
  code: string;
  name: string;
  unit: string;
  better: Better;
  precision: number;
  blurb: string;
}

const METRICS: MetricConfig[] = [
  {
    code: "resting_heart_rate",
    name: "Resting Heart Rate",
    unit: "bpm",
    better: "lower",
    precision: 0,
    blurb: "Measured during sleep. A lower, stable resting HR generally reflects better cardiovascular fitness.",
  },
  {
    code: "hrv_rmssd",
    name: "Heart Rate Variability",
    unit: "ms",
    better: "higher",
    precision: 0,
    blurb: "Beat-to-beat variation (rMSSD) during sleep. Higher than your own baseline usually means better recovery.",
  },
  {
    code: "recovery_score",
    name: "Recovery",
    unit: "%",
    better: "higher",
    precision: 0,
    blurb: "Whoop's daily readiness score, driven mostly by HRV and resting heart rate.",
  },
  {
    code: "heart_rate_avg_daily",
    name: "Average Heart Rate",
    unit: "bpm",
    better: "lower",
    precision: 0,
    blurb: "Average heart rate across each full day.",
  },
  {
    code: "heart_rate_max_daily",
    name: "Max Heart Rate",
    unit: "bpm",
    better: "neutral",
    precision: 0,
    blurb: "Highest heart rate reached each day, usually during exercise.",
  },
  {
    code: "spo2",
    name: "Blood Oxygen (SpO2)",
    unit: "%",
    better: "higher",
    precision: 1,
    blurb: "Oxygen saturation during sleep. 95–100% is typical.",
  },
  {
    code: "respiratory_rate",
    name: "Respiratory Rate",
    unit: "/min",
    better: "neutral",
    precision: 1,
    blurb: "Breaths per minute during sleep. Sudden rises can be an early sign of illness.",
  },
];

const SUMMARY_CODES = ["resting_heart_rate", "hrv_rmssd", "recovery_score", "spo2"];

type Point = { date: string; value: number };
const DAY = 24 * 60 * 60 * 1000;

function avgSince(points: Point[], fromMs: number, toMs = Infinity) {
  const vals = points
    .filter((p) => {
      const t = new Date(p.date).getTime();
      return t >= fromMs && t < toMs;
    })
    .map((p) => p.value);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

function withRollingAverage(points: Point[], window = 7) {
  return points.map((p, i) => {
    const slice = points.slice(Math.max(0, i - window + 1), i + 1);
    return {
      date: p.date,
      value: p.value,
      avg: slice.reduce((a, b) => a + b.value, 0) / slice.length,
    };
  });
}

function fmt(v: number | null, precision: number) {
  return v == null ? "—" : v.toFixed(precision);
}

function shortDate(d: string) {
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Compare the last 7 days to the 30 days before that. */
function useBaseline(points: Point[]) {
  return useMemo(() => {
    const now = Date.now();
    const recent = avgSince(points, now - 7 * DAY);
    const baseline = avgSince(points, now - 37 * DAY, now - 7 * DAY);
    const latest = points.length ? points[points.length - 1] : null;
    return { recent, baseline, latest };
  }, [points]);
}

function Delta({ recent, baseline, better, unit, precision }: {
  recent: number | null;
  baseline: number | null;
  better: Better;
  unit: string;
  precision: number;
}) {
  if (recent == null || baseline == null) {
    return <span className="text-neutral-400">Not enough data for a baseline yet</span>;
  }
  const diff = recent - baseline;
  const pct = baseline !== 0 ? Math.abs(diff / baseline) : 0;
  const flat = pct < 0.02;
  const good = better === "neutral" || flat ? null : (diff < 0) === (better === "lower");
  const Icon = flat ? Minus : diff > 0 ? TrendingUp : TrendingDown;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1",
        good === true && "text-health-normal",
        good === false && "text-health-warning",
        good === null && "text-neutral-500",
      )}
    >
      <Icon className="h-3 w-3" />
      {flat ? "Steady" : `${diff > 0 ? "+" : ""}${diff.toFixed(precision)} ${unit}`} vs your 30-day baseline
    </span>
  );
}

function SummaryCard({ metric, points }: { metric: MetricConfig; points: Point[] }) {
  const { recent, baseline, latest } = useBaseline(points);
  return (
    <Link href={`/labs/${metric.code}`} className="card block px-4 py-3.5 transition-colors hover:bg-neutral-50">
      <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-neutral-400 font-mono">
        {metric.name}
      </div>
      <div className="mt-1 flex items-baseline gap-1">
        <span className="text-2xl font-medium tracking-[-0.03em] font-display text-neutral-900">
          {fmt(latest?.value ?? null, metric.precision)}
        </span>
        <span className="text-xs text-neutral-400 font-mono">{metric.unit}</span>
      </div>
      <div className="mt-1 text-[11px] font-mono">
        <Delta recent={recent} baseline={baseline} better={metric.better} unit={metric.unit} precision={metric.precision} />
      </div>
      {latest && (
        <div className="mt-0.5 text-[10px] text-neutral-400 font-mono">Latest {shortDate(latest.date)}</div>
      )}
    </Link>
  );
}

function MetricChart({ metric, points }: { metric: MetricConfig; points: Point[] }) {
  const data = useMemo(() => withRollingAverage(points), [points]);
  const { recent } = useBaseline(points);
  if (points.length === 0) return null;

  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = (max - min) * 0.15 || 1;

  return (
    <div className="card p-5">
      <div className="mb-1 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-neutral-700 font-body">{metric.name}</h2>
          <p className="mt-0.5 max-w-xl text-xs text-neutral-400">{metric.blurb}</p>
        </div>
        <div className="text-right shrink-0">
          <div className="text-[11px] uppercase tracking-[0.04em] text-neutral-400 font-mono">7-day avg</div>
          <div className="text-lg font-medium font-display text-neutral-900">
            {fmt(recent, metric.precision)} <span className="text-xs text-neutral-400 font-mono">{metric.unit}</span>
          </div>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={220}>
        <ComposedChart data={data} margin={{ top: 12, right: 16, bottom: 4, left: 0 }}>
          <XAxis
            dataKey="date"
            tickFormatter={shortDate}
            minTickGap={48}
            tick={{ fontSize: 11, fontFamily: "var(--font-mono)", fill: "var(--color-neutral-400)" }}
            axisLine={{ stroke: "var(--color-neutral-200)" }}
            tickLine={false}
          />
          <YAxis
            domain={[Math.floor(min - pad), Math.ceil(max + pad)]}
            tick={{ fontSize: 11, fontFamily: "var(--font-mono)", fill: "var(--color-neutral-400)" }}
            axisLine={false}
            tickLine={false}
            width={40}
          />
          <Tooltip
            labelFormatter={(d) => new Date(String(d)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
            formatter={(v, name) => [`${Number(v).toFixed(metric.precision)} ${metric.unit}`, name === "avg" ? "7-day avg" : "Daily"]}
            contentStyle={{ fontSize: 12, fontFamily: "var(--font-mono)", borderRadius: 8 }}
          />
          <Line type="monotone" dataKey="value" stroke="var(--color-neutral-300)" strokeWidth={1} dot={false} isAnimationActive={false} />
          <Line type="monotone" dataKey="avg" stroke="var(--color-accent-500)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
      <div className="mt-2 flex items-center justify-between text-[11px] text-neutral-400 font-mono">
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1"><span className="inline-block h-0.5 w-3 bg-neutral-300" />Daily</span>
          <span className="flex items-center gap-1"><span className="inline-block h-0.5 w-3" style={{ background: "var(--color-accent-500)" }} />7-day average</span>
        </span>
        <Link href={`/labs/${metric.code}`} className="hover:text-neutral-600">Full history →</Link>
      </div>
    </div>
  );
}

export default function HeartPage() {
  const [range, setRange] = useState<RangeKey>("3m");
  const days = RANGES.find((r) => r.key === range)!.days;
  // Always load at least 37 days so the 7-day vs 30-day baseline cards work.
  const { data, isLoading } = trpc.heart.overview.useQuery(
    { days: days == null ? null : Math.max(days, 37) },
    // Keep showing the current charts while a different range loads.
    { placeholderData: (prev) => prev, refetchOnWindowFocus: true },
  );

  const series = data?.series ?? {};
  const cutoff = days == null ? 0 : Date.now() - days * DAY;
  const inRange = (code: string) => (series[code] ?? []).filter((p) => new Date(p.date).getTime() >= cutoff);
  const hasAny = Object.values(series).some((s) => s.length > 0);

  return (
    <div>
      <TitleActionHeader
        title="Heart Health"
        subtitle="Daily heart metrics from your Whoop, compared against your own baseline."
        actions={
          <div className="flex items-center gap-0.5 rounded-lg bg-neutral-100 p-0.5">
            {RANGES.map((r) => (
              <button
                key={r.key}
                onClick={() => setRange(r.key)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[11px] font-semibold tracking-[0.04em] font-mono transition-all",
                  range === r.key ? "bg-white text-neutral-900 shadow-sm" : "text-neutral-400 hover:text-neutral-600",
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
        }
      />

      <LiveHeartRate />
      <RecordedHeartRate />
      <LatestHeartTrends />

      {isLoading ? (
        <div className="mt-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="card h-24 animate-pulse bg-neutral-50" />
          ))}
        </div>
      ) : !hasAny ? (
        <div className="card mt-7 flex flex-col items-center px-6 py-14 text-center">
          <Heart className="h-8 w-8 text-neutral-300" />
          <h2 className="mt-3 text-base font-semibold text-neutral-800">No heart data yet</h2>
          <p className="mt-1 max-w-md text-sm text-neutral-500">
            Connect your Whoop and your history will be backfilled automatically. New days arrive on their own a few
            minutes after Whoop scores them.
          </p>
          <Link
            href="/integrations"
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800"
          >
            <Cable className="h-4 w-4" /> Connect Whoop
          </Link>
        </div>
      ) : (
        <>
          <HeartVisualizer series={series} cutoff={cutoff} />
          <div className="mt-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {METRICS.filter((m) => SUMMARY_CODES.includes(m.code)).map((m) => (
              <SummaryCard key={m.code} metric={m} points={series[m.code] ?? []} />
            ))}
          </div>
          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            {METRICS.map((m) => (
              <MetricChart key={m.code} metric={m} points={inRange(m.code)} />
            ))}
          </div>
          <p className="mt-6 text-[11px] text-neutral-400">
            For personal tracking only, not medical advice. Talk to a doctor about any concerning trend.
          </p>
        </>
      )}
    </div>
  );
}
