"use client";

import { useId, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useReducedMotion } from "motion/react";
import {
  Area,
  AreaChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PulseMesh } from "./pulse-mesh";

const METRICS = {
  resting_heart_rate: { label: "Resting heart rate", unit: "bpm" },
  heart_rate_avg_daily: { label: "Daily average", unit: "bpm" },
  heart_rate_max_daily: { label: "Daily max", unit: "bpm" },
  hrv_rmssd: { label: "HRV", unit: "ms" },
  recovery_score: { label: "Recovery", unit: "%" },
} as const;

type MetricCode = keyof typeof METRICS;
type Point = { date: string; value: number; provider: string | null };
type RecordedDay = { date: string; readings: Partial<Record<MetricCode, number>> };

const METRIC_CODES = Object.keys(METRICS) as MetricCode[];
const READOUTS = ["hrv_rmssd", "recovery_score", "heart_rate_avg_daily", "heart_rate_max_daily"] as const;
const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const controlClass =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-slate-600/70 px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300 disabled:opacity-35";

function formatDay(date: string) {
  return dateFormat.format(new Date(date + "T00:00:00Z"));
}

function getRecordedDays(series: Record<string, Point[]>, cutoff: number): RecordedDay[] {
  const byDate = new Map<string, RecordedDay["readings"]>();

  for (const code of METRIC_CODES) {
    for (const point of series[code] ?? []) {
      if (point.provider !== "whoop" || !Number.isFinite(point.value)) continue;
      const timestamp = Date.parse(point.date);
      if (!Number.isFinite(timestamp) || timestamp < cutoff) continue;

      const date = point.date.slice(0, 10);
      const readings = byDate.get(date) ?? {};
      readings[code] = point.value;
      byDate.set(date, readings);
    }
  }

  return [...byDate.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, readings]) => ({ date, readings }));
}

export function HeartVisualizer({
  series,
  cutoff,
}: {
  series: Record<string, Point[]>;
  cutoff: number;
}) {
  const id = useId();
  const reduceMotion = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [historyMetric, setHistoryMetric] = useState<MetricCode>("resting_heart_rate");
  const days = useMemo(() => getRecordedDays(series, cutoff), [series, cutoff]);
  const history = useMemo(
    () => days.map(({ date, readings }) => ({ date, value: readings[historyMetric] ?? null })),
    [days, historyMetric],
  );
  const pickedIndex = days.findIndex((day) => day.date === pickedDay);
  const dayIndex = pickedIndex >= 0 ? pickedIndex : days.length - 1;
  const day = days[dayIndex];
  if (!day) return null;

  const resting = day.readings.resting_heart_rate;
  const average = day.readings.heart_rate_avg_daily;
  const rate = resting ?? average ?? null;
  const rateLabel = resting == null && average != null ? "Daily average heart rate" : "Resting heart rate";
  const canAnimate = rate != null && rate > 0 && reduceMotion === false;
  const animated = canAnimate && !paused;
  const date = formatDay(day.date);
  const historyLabel = METRICS[historyMetric];
  const historyValue = day.readings[historyMetric];
  const hasHistory = history.some((point) => point.value !== null);
  const secondaryCodes = resting == null && average != null
    ? (["hrv_rmssd", "recovery_score", "resting_heart_rate", "heart_rate_max_daily"] as const)
    : READOUTS;

  const moveTo = (index: number) => {
    const nextDay = days[index];
    if (nextDay) setPickedDay(nextDay.date);
  };

  return (
    <section
      aria-labelledby={id + "-title"}
      className="mt-6 overflow-hidden rounded-xl border border-[#253a50] bg-[#101c2a] text-slate-100"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-4 sm:px-6">
        <div>
          <h2 id={id + "-title"} className="font-display text-xl font-medium tracking-tight">
            Heart visualizer
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">WHOOP daily history</p>
        </div>
        <div role="group" aria-label="Choose a recorded day" className="flex items-center gap-2">
          <button type="button" className={controlClass} aria-label="Previous recorded day" disabled={dayIndex === 0} onClick={() => moveTo(dayIndex - 1)}>
            <ChevronLeft className="size-4" />
          </button>
          <time dateTime={day.date} className="min-w-25 text-center font-mono text-xs tabular-nums">
            {date}
          </time>
          <button type="button" className={controlClass} aria-label="Next recorded day" disabled={dayIndex === days.length - 1} onClick={() => moveTo(dayIndex + 1)}>
            <ChevronRight className="size-4" />
          </button>
        </div>
      </header>

      <div className="grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="relative isolate min-w-0 overflow-hidden border-b border-white/10 bg-[radial-gradient(ellipse_at_center,#18364d_0%,#0f2233_54%,#0b1724_90%)] lg:border-r lg:border-b-0">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10"
            style={{
              backgroundImage: "linear-gradient(to right, #78b5d01c 1px, transparent 1px), linear-gradient(to bottom, #78b5d01c 1px, transparent 1px)",
              backgroundSize: "27px 27px",
              maskImage: "radial-gradient(ellipse at center, black 15%, transparent 75%)",
            }}
          />
          <PulseMesh rate={rate} animated={animated} />
          <div className="flex min-h-13 flex-wrap items-center justify-between gap-2 px-4 pb-3 sm:px-6">
            <p className="text-xs leading-relaxed text-slate-300">
              Illustrative pulse based on daily WHOOP data
            </p>
            {canAnimate && (
              <button type="button" className={controlClass} onClick={() => setPaused(!paused)}>
                {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
                {paused ? "Play pulse" : "Pause pulse"}
              </button>
            )}
          </div>
        </div>

        <dl className="flex min-w-0 flex-col justify-center px-4 py-5 sm:px-6 lg:px-8">
          <div className="border-b border-white/10 pb-4">
            <dt className="text-sm font-medium text-slate-300">{rateLabel}</dt>
            <dd className="mt-1 flex items-baseline gap-2 font-display">
              <span className="text-5xl font-medium leading-none tracking-tight text-sky-100 tabular-nums lg:text-6xl">
                {rate?.toFixed(0) ?? "—"}
              </span>
              <span className="font-mono text-sm text-slate-400">bpm</span>
            </dd>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-4 pt-4">
            {secondaryCodes.map((code) => (
              <div key={code}>
                <dt className="text-xs text-slate-400">{METRICS[code].label}</dt>
                <dd className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-2xl font-medium leading-none tracking-tight tabular-nums">
                    {day.readings[code]?.toFixed(0) ?? "—"}
                  </span>
                  <span className="font-mono text-xs text-slate-400">{METRICS[code].unit}</span>
                </dd>
              </div>
            ))}
          </div>
        </dl>
      </div>

      <div className="border-t border-white/10 px-4 py-4 sm:px-6">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-slate-200">Recorded days</h3>
          <select
            aria-label="History metric"
            value={historyMetric}
            onChange={(event) => setHistoryMetric(event.target.value as MetricCode)}
            className="min-h-9 rounded-md border border-slate-600/70 bg-[#142336] px-2.5 text-xs text-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300"
          >
            {METRIC_CODES.map((code) => <option key={code} value={code}>{METRICS[code].label}</option>)}
          </select>
        </div>
        {hasHistory ? (
          <ResponsiveContainer width="100%" height={92} minWidth={0}>
            <AreaChart data={history} margin={{ top: 6, right: 4, left: 4, bottom: 4 }}>
              <defs>
                <linearGradient id={id + "-history"} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#69ccf7" stopOpacity={0.24} />
                  <stop offset="100%" stopColor="#69ccf7" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <XAxis dataKey="date" hide />
              <YAxis hide domain={["dataMin - 1", "dataMax + 1"]} />
              <Tooltip
                cursor={{ stroke: "#475569", strokeDasharray: "3 3" }}
                labelFormatter={(label) => typeof label === "string" ? formatDay(label) : ""}
                formatter={(value) => [String(value) + " " + historyLabel.unit, historyLabel.label]}
                contentStyle={{ backgroundColor: "#142336", borderColor: "#475569", fontSize: 12 }}
                itemStyle={{ color: "#bae6fd" }}
                labelStyle={{ color: "#f1f5f9" }}
              />
              <ReferenceLine x={day.date} stroke="#9de3ff" strokeDasharray="3 4" />
              <Area
                dataKey="value"
                type="linear"
                stroke="#7dd3fc"
                strokeWidth={1.5}
                fill={"url(#" + id + "-history)"}
                dot={false}
                isAnimationActive={false}
              />
              {historyValue != null && (
                <ReferenceDot x={day.date} y={historyValue} r={3.5} fill="#9de3ff" stroke="#101c2a" />
              )}
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <p className="flex h-[92px] items-center text-xs text-slate-400">This metric has no readings in the selected range.</p>
        )}
        <input
          type="range"
          aria-label="Recorded day"
          aria-valuetext={date}
          min={0}
          max={days.length - 1}
          value={dayIndex}
          disabled={days.length === 1}
          onChange={(event) => moveTo(event.target.valueAsNumber)}
          className="block h-6 w-full accent-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300 disabled:opacity-45"
        />
        <div aria-hidden="true" className="mt-1 flex justify-between gap-2 font-mono text-[11px] text-slate-400">
          <span>{formatDay(days[0].date)}</span>
          <span>{formatDay(days[days.length - 1].date)}</span>
        </div>
      </div>
    </section>
  );
}
