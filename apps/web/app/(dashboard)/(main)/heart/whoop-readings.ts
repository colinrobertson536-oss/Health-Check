export type HeartObservation = { date: string; value: number; provider: string | null };

export const BASELINE_DAYS = 30;
export const MIN_BASELINE_READINGS = 14;
export const RECENT_READING_DAYS = 3;
export const TREND_QUERY_DAYS = BASELINE_DAYS + RECENT_READING_DAYS + 1;

const DAY_MS = 86_400_000;

type DailyReading = { day: string; timestamp: number; value: number };

export function getWhoopDailyReadings(
  points: readonly HeartObservation[],
  cutoff = -Infinity,
  through = Infinity,
): DailyReading[] {
  const byDay = new Map<string, DailyReading>();
  for (const point of points) {
    if (point.provider !== "whoop" || !Number.isFinite(point.value)) continue;
    const timestamp = Date.parse(point.date);
    if (!Number.isFinite(timestamp) || timestamp < cutoff || timestamp > through) continue;

    const day = new Date(timestamp).toISOString().slice(0, 10);
    if (timestamp >= (byDay.get(day)?.timestamp ?? -Infinity)) {
      byDay.set(day, { day, timestamp, value: point.value });
    }
  }
  return [...byDay.values()].sort((left, right) => left.timestamp - right.timestamp);
}

function percentile(sortedValues: number[], fraction: number) {
  const index = (sortedValues.length - 1) * fraction;
  const lower = sortedValues[Math.floor(index)];
  const upper = sortedValues[Math.ceil(index)];
  return Math.round((lower + (upper - lower) * (index % 1)) * 10) / 10;
}

export function getWhoopTrend(points: readonly HeartObservation[], asOf: number) {
  const readings = getWhoopDailyReadings(points, -Infinity, asOf);
  const latest = readings.at(-1);
  if (!latest) return null;

  const stale = asOf - latest.timestamp > RECENT_READING_DAYS * DAY_MS;
  const firstDay = Date.parse(latest.day + "T00:00:00Z") - BASELINE_DAYS * DAY_MS;
  const priorValues = readings
    .slice(0, -1)
    .filter((reading) => reading.timestamp >= firstDay)
    .map((reading) => reading.value)
    .sort((left, right) => left - right);
  const value = Math.round(latest.value * 10) / 10;
  if (stale || priorValues.length < MIN_BASELINE_READINGS) {
    return { day: latest.day, value, stale, baseline: null };
  }

  const low = percentile(priorValues, 0.05);
  const high = percentile(priorValues, 0.95);
  const comparison: "below" | "above" | "within" = value < low ? "below" : value > high ? "above" : "within";

  return {
    day: latest.day,
    value,
    stale,
    baseline: { low, high, days: priorValues.length, comparison },
  };
}
