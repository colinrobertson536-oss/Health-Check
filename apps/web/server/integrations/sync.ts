import { and, eq, gte, lte } from 'drizzle-orm';
import { observations } from '@openvitals/database';
import {
  updateConnectionTokens,
  updateSyncStatus,
  ensureDataSource,
} from '@openvitals/database';
import type { Database } from '@openvitals/database';
import type { IntegrationProvider, NormalizedObservation, SyncResult } from './types';
import { encrypt, decrypt } from './encryption';

interface ConnectionRow {
  id: string;
  userId: string;
  accessTokenEnc: string | null;
  refreshTokenEnc: string | null;
  tokenExpiresAt: Date | null;
  lastSyncCursor: string | null;
}

export interface SyncOptions {
  /**
   * Stop starting new backfill windows after this many ms. The cursor is
   * saved after every window, so the next run (cron or manual) resumes
   * where this one left off.
   */
  timeBudgetMs?: number;
}

const DEFAULT_TIME_BUDGET_MS = 45_000;

export async function syncProvider(
  db: Database,
  connection: ConnectionRow,
  provider: IntegrationProvider,
  options: SyncOptions = {},
): Promise<{ count: number; complete: boolean }> {
  if (!connection.accessTokenEnc) {
    throw new Error('Connection has no access token');
  }

  const startedAt = Date.now();
  const timeBudgetMs = options.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS;

  let accessToken = decrypt(connection.accessTokenEnc);
  let refreshToken = connection.refreshTokenEnc
    ? decrypt(connection.refreshTokenEnc)
    : null;
  let refreshTokenEnc = connection.refreshTokenEnc;

  async function refresh() {
    if (!refreshToken) throw new Error('No refresh token available');
    const newTokens = await provider.refreshTokens(refreshToken);
    const encRefresh = newTokens.refreshToken
      ? encrypt(newTokens.refreshToken)
      : refreshTokenEnc;

    await updateConnectionTokens(db, {
      id: connection.id,
      accessTokenEnc: encrypt(newTokens.accessToken),
      refreshTokenEnc: encRefresh!,
      tokenExpiresAt: newTokens.expiresAt,
    });

    accessToken = newTokens.accessToken;
    if (newTokens.refreshToken) {
      refreshToken = newTokens.refreshToken;
      refreshTokenEnc = encRefresh;
    }
  }

  // Refresh tokens if expired (with 5-minute buffer) and refresh token available
  const buffer = 5 * 60 * 1000;
  if (
    refreshToken &&
    connection.tokenExpiresAt &&
    connection.tokenExpiresAt.getTime() - buffer < Date.now()
  ) {
    console.log(`[sync] ${provider.id}: proactive token refresh`);
    await refresh();
  }

  async function fetchWithRetry(cursor: string | null): Promise<SyncResult> {
    try {
      return await provider.fetchData(accessToken, cursor);
    } catch (err: unknown) {
      if (err instanceof Error && err.message.includes('401') && refreshToken) {
        console.log(`[sync] ${provider.id}: 401 received, refreshing token and retrying`);
        await refresh();
        return provider.fetchData(accessToken, cursor);
      }
      throw err;
    }
  }

  // Ensure data source exists for provenance
  const dataSourceId = await ensureDataSource(db, {
    userId: connection.userId,
    provider: provider.id,
  });

  let cursor = connection.lastSyncCursor;
  let insertedCount = 0;
  let complete = false;

  // Walk forward window by window until caught up or out of time.
  for (;;) {
    const result = await fetchWithRetry(cursor);
    insertedCount += await insertObservations(
      db,
      connection.userId,
      dataSourceId,
      result.observations,
    );

    cursor = result.newCursor;
    await updateSyncStatus(db, {
      id: connection.id,
      lastSyncAt: new Date(),
      lastSyncCursor: cursor,
      lastSyncError: null,
    });

    if (!result.hasMore) {
      complete = true;
      break;
    }
    if (Date.now() - startedAt > timeBudgetMs) {
      console.log(
        `[sync] ${provider.id}: time budget reached, backfill will resume from ${cursor}`,
      );
      break;
    }
  }

  return { count: insertedCount, complete };
}

/**
 * Insert observations, skipping any that already exist for the same
 * user + metric + timestamp + source. Uses one lookup query per batch
 * rather than one per observation, which matters for multi-year backfills.
 */
export async function insertObservations(
  db: Database,
  userId: string,
  dataSourceId: string,
  incoming: NormalizedObservation[],
): Promise<number> {
  if (incoming.length === 0) return 0;

  const times = incoming.map((o) => o.observedAt.getTime());
  const minAt = new Date(Math.min(...times));
  const maxAt = new Date(Math.max(...times));

  const existing = await db
    .select({
      metricCode: observations.metricCode,
      observedAt: observations.observedAt,
    })
    .from(observations)
    .where(
      and(
        eq(observations.userId, userId),
        eq(observations.dataSourceId, dataSourceId),
        gte(observations.observedAt, minAt),
        lte(observations.observedAt, maxAt),
      ),
    );

  const key = (metricCode: string, at: Date) => `${metricCode}|${at.getTime()}`;
  const seen = new Set(existing.map((e) => key(e.metricCode, e.observedAt)));

  const rows = [];
  for (const obs of incoming) {
    const k = key(obs.metricCode, obs.observedAt);
    if (seen.has(k)) continue;
    seen.add(k);
    rows.push({
      userId,
      metricCode: obs.metricCode,
      category: obs.category,
      valueNumeric: obs.valueNumeric,
      valueText: obs.valueText,
      unit: obs.unit,
      observedAt: obs.observedAt,
      dataSourceId,
      status: 'extracted' as const,
      confidenceScore: 1.0,
      metadataJson: obs.metadataJson ?? null,
    });
  }

  for (let i = 0; i < rows.length; i += 500) {
    await db.insert(observations).values(rows.slice(i, i + 500));
  }

  return rows.length;
}
