import { getDb } from "@openvitals/database/client";
import { heartRateSamples } from "@openvitals/database/schema";
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAppUrl } from "@/lib/app-url";
import { RECORDING_WINDOW_MS, type RecordingDay, type RecordingMinute } from "@/lib/recorded-heart-rate";
import { auth } from "@/server/auth";

const MAX_READINGS = 3000;
const MAX_BATCH_SAMPLES = 500;
const MAX_BATCH_BYTES = 80_000;
const CSV_PAGE_SIZE = 4000;
const MAX_DAY_MS = 26 * 60 * 60 * 1000; // Includes local days with a daylight saving change.
const epochMillis = z.number().int().min(0).max(253402300799999);
const batchSchema = z.object({
  samples: z.array(z.object({
    id: z.uuid().transform((id) => id.toLowerCase()),
    recordedAtMs: epochMillis,
    bpm: z.number().int().min(1).max(65535),
  })).min(1).max(MAX_BATCH_SAMPLES).refine(
    (samples) => new Set(samples.map(({ id }) => id)).size === samples.length,
  ),
});

class SampleConflict extends Error {}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user.id) return json({ error: "Sign in to upload recordings." }, 401);

  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(getAppUrl()).origin) {
    return json({ error: "The request came from a different site." }, 403);
  }
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    return json({ error: "Send a JSON recording batch." }, 415);
  }
  if (Number(request.headers.get("content-length")) > MAX_BATCH_BYTES) {
    return json({ error: "Recording batch is too large." }, 413);
  }

  const body = await readBatchBody(request);
  if (body === null) {
    return json({ error: "Recording batch is too large." }, 413);
  }
  const payload = parseJson(body);
  if (!payload || typeof payload !== "object" || !("samples" in payload) ||
      !Array.isArray(payload.samples) || payload.samples.length > MAX_BATCH_SAMPLES) {
    return json({ error: "Invalid recording batch." }, 400);
  }
  const batch = batchSchema.safeParse(payload);
  if (!batch.success) return json({ error: "Invalid recording batch." }, 400);

  const userId = session.user.id;
  const values = batch.data.samples.map(({ id, recordedAtMs, bpm }) => ({
    userId, id, recordedAt: new Date(recordedAtMs), bpm,
  }));
  try {
    await getDb().transaction(async (tx) => {
      const inserted = await tx.insert(heartRateSamples).values(values).onConflictDoNothing()
        .returning({ id: heartRateSamples.id });
      if (inserted.length === values.length) return;

      const insertedIds = new Set(inserted.map(({ id }) => id));
      const retried = values.filter(({ id }) => !insertedIds.has(id));
      const stored = await tx.select().from(heartRateSamples).where(and(
        eq(heartRateSamples.userId, userId),
        inArray(heartRateSamples.id, retried.map(({ id }) => id)),
      ));
      const byId = new Map(stored.map((sample) => [sample.id, sample]));
      if (retried.some(({ id, bpm, recordedAt }) => {
        const sample = byId.get(id);
        return !sample || sample.bpm !== bpm || sample.recordedAt.getTime() !== recordedAt.getTime();
      })) throw new SampleConflict();
    });
  } catch (error) {
    if (error instanceof SampleConflict) {
      return json({ error: "A sample ID was already used for a different reading." }, 409);
    }
    throw error;
  }

  return json({ received: values.length });
}

async function readBatchBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let body = "";
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return body + decoder.decode();
      bytes += value.byteLength;
      if (bytes > MAX_BATCH_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
  } catch {
    return "";
  } finally {
    reader.releaseLock();
  }
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user.id) return json({ error: "Sign in to view recordings." }, 401);

  const params = new URL(request.url).searchParams;
  const start = params.get("fromMs");
  const format = params.get("format");
  if (format === "csv" || format === "day") {
    const from = parseDateParam(start);
    const until = parseDateParam(params.get("untilMs"));
    if (from === null || until === null || until <= from || until - from > MAX_DAY_MS) {
      return json({ error: "Choose a valid recording day." }, 400);
    }
    if (format === "csv") return exportDay(session.user.id, from, until);
    return json(await summarizeDay(session.user.id, from, until));
  }

  const db = getDb();
  const user = eq(heartRateSamples.userId, session.user.id);
  let fromMs: number;
  if (start === null) {
    const [latest] = await db.select({ recordedAt: heartRateSamples.recordedAt })
      .from(heartRateSamples).where(user).orderBy(desc(heartRateSamples.recordedAt)).limit(1);
    if (!latest) return json({ fromMs: null, samples: [], truncated: false });
    fromMs = Math.floor(latest.recordedAt.getTime() / RECORDING_WINDOW_MS) * RECORDING_WINDOW_MS;
  } else {
    const parsed = parseDateParam(start);
    if (parsed === null) return json({ error: "Invalid start time." }, 400);
    fromMs = parsed;
  }

  const samples = await db.select({ recordedAt: heartRateSamples.recordedAt, bpm: heartRateSamples.bpm })
    .from(heartRateSamples)
    .where(and(user, gte(heartRateSamples.recordedAt, new Date(fromMs)),
      lt(heartRateSamples.recordedAt, new Date(fromMs + RECORDING_WINDOW_MS))))
    .orderBy(heartRateSamples.recordedAt, heartRateSamples.id).limit(MAX_READINGS + 1);
  return json({
    fromMs,
    samples: samples.slice(0, MAX_READINGS).map(({ recordedAt, bpm }) => ({ recordedAtMs: recordedAt.getTime(), bpm })),
    truncated: samples.length > MAX_READINGS,
  });
}

function parseDateParam(value: string | null) {
  if (value === null || !/^\d{1,15}$/.test(value)) return null;
  const result = epochMillis.safeParse(Number(value));
  return result.success ? result.data : null;
}

async function summarizeDay(userId: string, fromMs: number, untilMs: number): Promise<RecordingDay> {
  // Weight each observed second equally, even if it contains multiple samples.
  const result = await getDb().execute<RecordingMinute>(sql`
    WITH observed_seconds AS (
      SELECT date_trunc('second', ${heartRateSamples.recordedAt}, 'UTC') AS second_at,
        avg(${heartRateSamples.bpm}) AS bpm
      FROM ${heartRateSamples}
      WHERE ${heartRateSamples.userId} = ${userId}
        AND ${heartRateSamples.recordedAt} >= ${new Date(fromMs).toISOString()}::timestamptz
        AND ${heartRateSamples.recordedAt} < ${new Date(untilMs).toISOString()}::timestamptz
      GROUP BY 1
    )
    SELECT (extract(epoch FROM date_trunc('minute', second_at, 'UTC')) * 1000)::float8 AS "startMs",
      avg(bpm)::float8 AS "averageBpm",
      count(*)::integer AS "recordedSeconds"
    FROM observed_seconds
    GROUP BY 1
    ORDER BY 1
  `);
  return { minutes: result.rows };
}

function exportDay(userId: string, fromMs: number, untilMs: number) {
  const db = getDb();
  const encoder = new TextEncoder();
  let cursor: { recordedAt: Date; id: string } | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode("recorded_at_utc,bpm\n"));
    },
    async pull(controller) {
      const page = await db.select({
        id: heartRateSamples.id,
        recordedAt: heartRateSamples.recordedAt,
        bpm: heartRateSamples.bpm,
      }).from(heartRateSamples).where(and(
        eq(heartRateSamples.userId, userId),
        gte(heartRateSamples.recordedAt, new Date(fromMs)),
        lt(heartRateSamples.recordedAt, new Date(untilMs)),
        cursor && sql`(${heartRateSamples.recordedAt}, ${heartRateSamples.id})
          > (${cursor.recordedAt.toISOString()}::timestamptz, ${cursor.id}::uuid)`,
      )).orderBy(heartRateSamples.recordedAt, heartRateSamples.id).limit(CSV_PAGE_SIZE);
      if (page.length) {
        controller.enqueue(encoder.encode(page.map(({ recordedAt, bpm }) =>
          recordedAt.toISOString() + "," + bpm + "\n").join("")));
        cursor = page.at(-1);
      }
      if (page.length < CSV_PAGE_SIZE) controller.close();
    },
  });
  return new Response(stream, { headers: {
    "Cache-Control": "private, no-store",
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="heart-rate-readings.csv"',
  } });
}
