"use client";

import { useId, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { RECORDING_WINDOW_MS, type RecordedReading, type RecordingWindow } from "@/lib/recorded-heart-rate";

const endpoint = "/api/heart-rate/samples";
const buttonStyle = "inline-flex min-h-9 items-center rounded-md border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-800 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-accent-500 disabled:opacity-50";
const clockTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
const preciseTime = new Intl.DateTimeFormat(undefined, {
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3,
});

function localInputTime(ms: number) {
  const date = new Date(ms);
  return new Date(ms - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

function dailyExport(ms: number) {
  const start = new Date(ms);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 1);
  const query = new URLSearchParams({
    format: "csv", fromMs: String(Math.max(0, start.getTime())), untilMs: String(end.getTime()),
  });
  return endpoint + "?" + query.toString();
}

function chartReadings(samples: RecordedReading[]) {
  const points: { recordedAtMs: number; bpm: number | null }[] = [];
  let previousTime: number | undefined;
  for (const sample of samples) {
    if (previousTime !== undefined && sample.recordedAtMs - previousTime > 3000) {
      points.push({ recordedAtMs: previousTime + 1, bpm: null });
    }
    points.push(sample);
    previousTime = sample.recordedAtMs;
  }
  return points;
}

export function RecordedHeartRate() {
  const heading = useId();
  const [fromMs, setFromMs] = useState<number | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["recorded-heart-rate", fromMs],
    queryFn: async ({ signal }): Promise<RecordingWindow> => {
      const url = fromMs === null ? endpoint : endpoint + "?fromMs=" + fromMs;
      const response = await fetch(url, { signal, cache: "no-store" });
      if (!response.ok) throw new Error("Could not load iPhone readings.");
      return response.json();
    },
    gcTime: 0,
  });
  const start = query.data?.fromMs ?? fromMs;
  const points = useMemo(() => chartReadings(query.data?.samples ?? []), [query.data]);
  const showDots = points.length === 1 || points.some((point) => point.bpm === null);
  const input = draft ?? (start === null ? "" : localInputTime(start));

  function show(ms: number | null) {
    setDraft(null);
    if (fromMs === ms) void query.refetch();
    else setFromMs(ms);
  }

  return (
    <section aria-labelledby={heading} className="card mt-6 p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={heading} className="text-sm font-semibold text-neutral-900">Recorded heart rate</h2>
          <p className="mt-0.5 text-xs text-neutral-600">Readings synced from your iPhone recorder.</p>
        </div>
        <button type="button" onClick={() => show(null)} disabled={query.isFetching} className={buttonStyle}>
          Load latest
        </button>
      </header>
      {query.isError ? (
        <p role="status" className="mt-3 text-sm text-neutral-600">Could not load readings. Try Load latest.</p>
      ) : start === null ? (
        <p role="status" className="mt-3 text-sm text-neutral-600">
          {query.isPending ? "Loading readings…" : "Start a recording on your iPhone, then open the recorder to sync it."}
        </p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-end gap-2">
            <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
              event.preventDefault();
              const ms = new Date(input).getTime();
              if (Number.isFinite(ms) && ms >= 0) show(ms);
            }}>
              <label className="grid gap-1 text-xs font-medium text-neutral-700">
                Start time
                <input
                  type="datetime-local"
                  step="1"
                  required
                  value={input}
                  onChange={(event) => setDraft(event.target.value)}
                  className="min-h-9 max-w-full rounded-md border border-neutral-200 bg-white px-2 font-mono focus-visible:outline-2 focus-visible:outline-accent-500"
                />
              </label>
              <button type="submit" className={buttonStyle}>View 15 minutes</button>
            </form>
            <button type="button" className={buttonStyle} disabled={start === 0}
              onClick={() => show(Math.max(0, start - RECORDING_WINDOW_MS))}>Earlier</button>
            <button type="button" className={buttonStyle}
              onClick={() => show(start + RECORDING_WINDOW_MS)}>Later</button>
            <a className={buttonStyle} href={dailyExport(start)} download>Download day CSV</a>
          </div>
          {query.isPending ? (
            <p role="status" className="mt-4 text-sm text-neutral-600">Loading readings…</p>
          ) : points.length === 0 ? (
            <p role="status" className="mt-4 text-sm text-neutral-600">No recordings in this 15-minute window.</p>
          ) : (
            <>
              <div className="mt-4 min-w-0">
                <ResponsiveContainer width="100%" height={220} minWidth={0}>
                  <LineChart data={points}>
                    <XAxis type="number" dataKey="recordedAtMs" domain={["dataMin", "dataMax"]}
                      tickFormatter={(ms) => clockTime.format(ms)} tick={{ fontSize: 11 }} minTickGap={30} />
                    <YAxis domain={["dataMin - 2", "dataMax + 2"]} width={42} tick={{ fontSize: 11 }} />
                    <Tooltip labelFormatter={(ms) => preciseTime.format(Number(ms))}
                      formatter={(value) => [String(value) + " bpm", "Recorded"]} />
                    <Line dataKey="bpm" stroke="var(--color-accent-500)" strokeWidth={2}
                      dot={showDots ? { r: 1.5, strokeWidth: 0 } : false} isAnimationActive={false} connectNulls={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-xs text-neutral-600">
                {query.data?.samples.length.toLocaleString()} readings. Gaps indicate missing samples.
                {query.data?.truncated ? " Download the CSV for all readings." : ""}
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
