import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { getDb } from '@openvitals/database/client';
import { integrationConnections } from '@openvitals/database';
import { getProvider, syncProvider } from '@/server/integrations';

// Runs on the server on a schedule (see vercel.json), so wearable data keeps
// flowing in — and historical backfills keep progressing — with no browser
// or computer open. Webhooks deliver new data in near-real-time; this is
// the safety net that catches anything a webhook missed.

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// Leave headroom under maxDuration for the final DB writes.
const TOTAL_BUDGET_MS = 240_000;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const db = getDb();
  const connections = await db
    .select()
    .from(integrationConnections)
    .where(eq(integrationConnections.isActive, true));

  const startedAt = Date.now();
  const results: Array<{
    provider: string;
    inserted?: number;
    complete?: boolean;
    error?: string;
    skipped?: boolean;
  }> = [];

  for (const connection of connections) {
    const remaining = TOTAL_BUDGET_MS - (Date.now() - startedAt);
    const provider = getProvider(connection.provider);
    if (!provider || remaining < 20_000) {
      results.push({ provider: connection.provider, skipped: true });
      continue;
    }

    try {
      const { count, complete } = await syncProvider(db, connection, provider, {
        timeBudgetMs: remaining - 15_000,
      });
      results.push({ provider: connection.provider, inserted: count, complete });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown sync error';
      console.error(`[cron/sync] ${connection.provider} ${connection.id}:`, message);
      // Record the error only — keep whatever cursor progress was saved.
      await db
        .update(integrationConnections)
        .set({ lastSyncError: message, updatedAt: new Date() })
        .where(eq(integrationConnections.id, connection.id));
      results.push({ provider: connection.provider, error: message });
    }
  }

  return NextResponse.json({ ok: true, results });
}
