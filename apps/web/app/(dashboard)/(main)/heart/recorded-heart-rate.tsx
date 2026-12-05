"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  MIN_RECORDED_SECONDS, MINUTE_MS, RECORDING_WINDOW_MS,
  type RecordedReading, type RecordingDay, type RecordingMinute, type RecordingWindow,
} from "@/lib/recorded-heart-rate";

const endpoint = "/api/heart-rate/samples";
const dayQueryKey = ["recorded-heart-rate-day"];
const buttonStyle = "inline-flex min-h-9 items-center rounded-md border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-800 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-accent-500 disabled:opacity-50";
const shortTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const minuteTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
const clockTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
const calendarDay = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
const preciseTime = new Intl.DateTimeFormat(undefined, {
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3,
  timeZoneName: "short",
});

function localInputTime(ms: number) {
  const date = new Date(ms);
  return new Date(ms - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

function localDayBounds(ms: number) {
  const start = new Date(ms);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 1);
  return { fromMs: Math.max(0, start.getTime()), untilMs: end.getTime() };
}

function dayUrl(format: "day" | "csv", { fromMs, untilMs }: ReturnType<typeof localDayBounds>) {
  const query = new URLSearchParams({
    format, fromMs: String(fromMs), untilMs: String(untilMs),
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

function chartMinutes(minutes: RecordingMinute[]) {
  const points: { startMs: number; averageBpm: number | null }[] = [];
  let highest: RecordingMinute | undefined;
  let lowest: RecordingMinute | undefined;
  let previousTime: number | undefined;
  let count = 0;

  for (const minute of minutes) {
    if (minute.recordedSeconds < MIN_RECORDED_SECONDS) continue;
    if (previousTime !== undefined && minute.startMs - previousTime > MINUTE_MS) {
      points.push({ startMs: previousTime + MINUTE_MS, averageBpm: null });
    }
    points.push(minute);
    if (!highest || minute.averageBpm > highest.averageBpm) highest = minute;
    if (!lowest || minute.averageBpm < lowest.averageBpm) lowest = minute;
    previousTime = minute.startMs;
    count++;
  }

  return { points, highest, lowest, count };
}

function MinuteDetailButton({
  label, minute, onInspect,
}: {
  label: string;
  minute: RecordingMinute;
  onInspect: (ms: number) => void;
}) {
  return (
    <button type="button" onClick={() => onInspect(minute.startMs)}
      className="flex min-w-0 items-center justify-between gap-1 rounded-lg border border-neutral-200 bg-white p-3 text-left hover:border-accent-400 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-accent-500">
      <span className="min-w-0">
        <span className="block text-xs font-medium text-neutral-700">{label}</span>
        <span className="mt-1 block text-lg font-semibold leading-tight text-neutral-900 tabular-nums">
          {Math.round(minute.averageBpm)} <span className="text-xs font-medium text-neutral-600">bpm</span>
        </span>
        <time className="mt-1 block text-xs text-neutral-600" dateTime={new Date(minute.startMs).toISOString()}>
          {minuteTime.format(minute.startMs)}
        </time>
      </span>
      <ChevronRight aria-hidden="true" size={14} className="shrink-0 text-neutral-500" />
    </button>
  );
}

function RecordedDayOverview({
  day, onInspect,
}: {
  day: ReturnType<typeof localDayBounds>;
  onInspect: (ms: number) => void;
}) {
  const heading = useId();
  const { fromMs, untilMs } = day;
  const query = useQuery({
    queryKey: [...dayQueryKey, fromMs, untilMs],
    queryFn: async ({ signal }): Promise<RecordingDay> => {
      const response = await fetch(dayUrl("day", day), { signal, cache: "no-store" });
      if (!response.ok) throw new Error("Could not load the day overview.");
      return response.json();
    },
    gcTime: 0,
  });
  const { points, highest, lowest, count } = useMemo(() => chartMinutes(query.data?.minutes ?? []), [query.data]);
  const ticks = [0, 6, 12, 18].map((hour) => new Date(fromMs).setHours(hour, 0, 0, 0));

  return (
    <section aria-labelledby={heading} className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-3 sm:p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 id={heading} className="text-sm font-semibold text-neutral-900">Day overview</h3>
        <time className="text-xs text-neutral-600" dateTime={new Date(fromMs).toISOString()}>
          {calendarDay.format(fromMs)}
        </time>
      </header>
      {query.isPending ? (
        <p role="status" className="mt-3 text-sm text-neutral-600">Loading day overview…</p>
      ) : query.isError ? (
        <p role="status" className="mt-3 text-sm text-neutral-600">Could not load the day overview. Try Load latest.</p>
      ) : (
        <>
          {highest && lowest ? (
            <>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <MinuteDetailButton label={count === 1 ? "Minute average" : "Highest minute average"} minute={highest} onInspect={onInspect} />
                {count > 1 && <MinuteDetailButton label="Lowest minute average" minute={lowest} onInspect={onInspect} />}
              </div>
              <div className="mt-3 min-w-0">
                <ResponsiveContainer width="100%" height={160} minWidth={0}>
                  <LineChart data={points}>
                    <XAxis type="number" dataKey="startMs" domain={[fromMs, untilMs]} ticks={ticks}
                      tickFormatter={(ms) => shortTime.format(ms)} tick={{ fontSize: 10 }} minTickGap={12} />
                    <YAxis domain={["dataMin - 5", "dataMax + 5"]} width={36} tick={{ fontSize: 10 }} />
                    <Tooltip labelFormatter={(ms) => minuteTime.format(Number(ms))}
                      formatter={(value) => [Math.round(Number(value)) + " bpm", "Minute average"]} />
                    <Line dataKey="averageBpm" stroke="var(--color-accent-600)" strokeWidth={2}
                      dot={{ r: 2, fill: "var(--color-accent-600)", strokeWidth: 0 }} isAnimationActive={false} connectNulls={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="text-xs text-neutral-600">
                {count.toLocaleString()} {count === 1 ? "minute" : "minutes"} averaged. Blank stretches have too few readings.
              </p>
            </>
          ) : (
            <p role="status" className="mt-3 text-sm text-neutral-600">
              {query.data.minutes.length === 0 ? "No readings synced for this day." : "No minutes have enough readings to average."}
            </p>
          )}
          <p className="mt-1 text-xs text-neutral-600">
            Each minute needs readings in at least {MIN_RECORDED_SECONDS} different seconds. Individual readings are shown below.
          </p>
        </>
      )}
    </section>
  );
}

export function RecordedHeartRate() {
  const heading = useId();
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const queryClient = useQueryClient();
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
        <button type="button" onClick={() => {
          show(null);
          void queryClient.invalidateQueries({ queryKey: dayQueryKey });
        }} disabled={query.isFetching} className={buttonStyle}>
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
          <RecordedDayOverview day={localDayBounds(start)} onInspect={(ms) => {
            show(ms);
            detailHeading.current?.focus({ preventScroll: true });
            detailHeading.current?.scrollIntoView({ block: "start" });
          }} />
          <h3 ref={detailHeading} tabIndex={-1} className="mt-5 scroll-mt-28 text-sm font-semibold text-neutral-900">15-minute detail</h3>
          <div className="mt-2 flex flex-wrap items-end gap-2">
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
            <a className={buttonStyle} href={dayUrl("csv", localDayBounds(start))} download>Download day CSV</a>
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
                      dot={showDots ? { r: 1.5, fill: "var(--color-accent-500)", strokeWidth: 0 } : false}
                      isAnimationActive={false} connectNulls={false} />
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
