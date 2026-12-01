"use client";

import { useId, useMemo } from "react";
import { trpc } from "@/lib/trpc/client";
import {
  BASELINE_DAYS,
  getWhoopTrend,
  MIN_BASELINE_READINGS,
  RECENT_READING_DAYS,
  TREND_QUERY_DAYS,
} from "./whoop-readings";

const METRICS = [
  { code: "resting_heart_rate", label: "Resting heart rate", unit: "bpm" },
  { code: "hrv_rmssd", label: "Heart rate variability", unit: "ms" },
] as const;

const COMPARISON = {
  above: "Above your recent range",
  below: "Below your recent range",
  within: "Within your recent range",
} as const;

const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function LatestHeartTrends() {
  const heading = useId();
  const { data, dataUpdatedAt, errorUpdatedAt, isError, isFetching, refetch } =
    trpc.heart.overview.useQuery({ days: TREND_QUERY_DAYS }, {
      refetchInterval: 60_000,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
    });
  const asOf = Math.max(dataUpdatedAt, errorUpdatedAt);
  const trends = useMemo(
    () => METRICS.map((metric) => ({
      ...metric,
      reading: getWhoopTrend(data?.series[metric.code] ?? [], asOf),
    })),
    [data, asOf],
  );

  if (!isError && !trends.some(({ reading }) => reading)) return null;

  return (
    <section aria-labelledby={heading} className="card mt-6">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5">
        <div>
          <h2 id={heading} className="text-sm font-semibold text-neutral-900">Latest WHOOP trends</h2>
          <p className="mt-0.5 text-xs text-neutral-600">Checks for newly synced readings every minute while the page is visible.</p>
        </div>
        {isError && (
          <button
            type="button"
            disabled={isFetching}
            onClick={() => void refetch()}
            className="min-h-8 rounded-md border border-neutral-200 px-2.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-accent-500 disabled:opacity-50"
          >
            Retry refresh
          </button>
        )}
      </header>
      {isError && (
        <p role="status" className="border-t bg-neutral-50 px-4 py-2 text-xs text-neutral-600 sm:px-5">
          {data ? "Refresh delayed. Showing the last readings received." : "WHOOP readings are temporarily unavailable."}
        </p>
      )}
      {data && (
        <>
          <div className="grid divide-y border-t sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            {trends.map(({ code, label, unit, reading }) => (
              <div key={code} className="min-w-0 px-4 py-3.5 sm:px-5">
                <h3 className="text-xs font-medium text-neutral-600">{label}</h3>
                {reading ? (
                  <>
                    <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <p className="font-display text-2xl font-medium tracking-tight text-neutral-900 tabular-nums">
                        {numberFormat.format(reading.value)} <span className="font-mono text-xs text-neutral-600">{unit}</span>
                      </p>
                      {reading.baseline && (
                        <span className="rounded-sm bg-neutral-100 px-1.5 py-0.5 text-xs font-medium text-neutral-700">
                          {COMPARISON[reading.baseline.comparison]}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-neutral-600">
                      Recorded <time dateTime={reading.day}>{dateFormat.format(new Date(reading.day + "T00:00:00Z"))}</time>
                      {reading.baseline && (
                        <> · Range {numberFormat.format(reading.baseline.low)}–{numberFormat.format(reading.baseline.high)} {unit} ({reading.baseline.days} days)</>
                      )}
                    </p>
                    {reading.stale && <p className="mt-1 text-xs text-neutral-600">Waiting for a reading from the last {RECENT_READING_DAYS} days.</p>}
                    {!reading.stale && !reading.baseline && (
                      <p className="mt-1 text-xs text-neutral-600">A personal range needs at least {MIN_BASELINE_READINGS} recorded days.</p>
                    )}
                  </>
                ) : (
                  <p className="mt-1 text-xs text-neutral-600">Waiting for a WHOOP reading.</p>
                )}
              </div>
            ))}
          </div>
          <p className="border-t px-4 py-2.5 text-xs leading-relaxed text-neutral-600 sm:px-5">
            Personal ranges use the middle 90% of readings from the {BASELINE_DAYS} days before each latest reading.{" "}
            <a
              className="font-medium text-accent-700 underline underline-offset-2"
              href="https://professional.heart.org/en/science-news/2023-acc-aha-accp-hrs-guideline-for-the-diagnosis-and-management-of-atrial-fibrillation"
              target="_blank"
              rel="noreferrer"
            >
              AFib assessment requires an ECG tracing.
            </a>
          </p>
        </>
      )}
    </section>
  );
}
