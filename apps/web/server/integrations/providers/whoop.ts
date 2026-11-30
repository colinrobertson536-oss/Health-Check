import { createHmac, timingSafeEqual } from 'crypto';
import { registerProvider } from '../registry';
import type {
  IntegrationProvider,
  TokenSet,
  SyncResult,
  NormalizedObservation,
  WebhookEvent,
} from '../types';

const AUTH_URL = 'https://api.prod.whoop.com/oauth/oauth2/auth';
const TOKEN_URL = 'https://api.prod.whoop.com/oauth/oauth2/token';
const API_BASE = 'https://api.prod.whoop.com/developer/v2';

const SCOPES = [
  'offline',
  'read:recovery',
  'read:cycles',
  'read:sleep',
  'read:workout',
  'read:profile',
  'read:body_measurement',
];

function getClientId(): string {
  const id = process.env.WHOOP_CLIENT_ID;
  if (!id) throw new Error('WHOOP_CLIENT_ID is not set');
  return id;
}

function getClientSecret(): string {
  const secret = process.env.WHOOP_CLIENT_SECRET;
  if (!secret) throw new Error('WHOOP_CLIENT_SECRET is not set');
  return secret;
}

// Whoop allows 100 requests/minute per app. Space requests out so long
// history backfills never trip the limit, and back off if we do get a 429.
const MIN_REQUEST_INTERVAL_MS = 650;
let lastRequestAt = 0;

const sleepMs = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function apiRequest(
  url: string,
  accessToken: string,
): Promise<unknown> {
  let res: Response;
  for (let attempt = 0; ; attempt++) {
    const wait = lastRequestAt + MIN_REQUEST_INTERVAL_MS - Date.now();
    if (wait > 0) await sleepMs(wait);
    lastRequestAt = Date.now();

    res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.status !== 429 || attempt >= 3) break;

    const retryAfter = Number(res.headers.get('retry-after'));
    await sleepMs((Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 30) * 1000);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(
      `Whoop API error: ${res.status} ${res.statusText}${body ? ` — ${body}` : ''}`,
    );
  }
  return res.json();
}

interface WhoopPaginatedResponse {
  records: unknown[];
  next_token?: string | null;
}

async function fetchAllPages(
  endpoint: string,
  accessToken: string,
  params: URLSearchParams,
): Promise<unknown[]> {
  const allRecords: unknown[] = [];
  let nextToken: string | null = null;

  do {
    const p = new URLSearchParams(params);
    p.set('limit', '25'); // Whoop's max page size
    if (nextToken) p.set('nextToken', nextToken);

    const url = `${API_BASE}${endpoint}?${p.toString()}`;
    const data = (await apiRequest(url, accessToken)) as WhoopPaginatedResponse;

    if (data.records) {
      allRecords.push(...data.records);
    }
    nextToken = data.next_token ?? null;
  } while (nextToken);

  return allRecords;
}

interface WhoopCycle {
  created_at?: string;
  score?: {
    strain?: number;
    average_heart_rate?: number;
    max_heart_rate?: number;
  };
}

/** A Whoop cycle (one physiological day) → strain + daily average/max heart rate. */
function cycleObservations(
  cycle: WhoopCycle,
  metadataJson: Record<string, unknown>,
): NormalizedObservation[] {
  const date = cycle.created_at ? new Date(cycle.created_at) : null;
  if (!date || !cycle.score) return [];
  const out: NormalizedObservation[] = [];
  const add = (metricCode: string, value: number | undefined, unit: string | null, category = 'wearable') => {
    if (value != null && value > 0)
      out.push({ metricCode, category, valueNumeric: value, valueText: null, unit, observedAt: date, metadataJson });
  };
  add('strain_score', cycle.score.strain, null);
  add('heart_rate_avg_daily', cycle.score.average_heart_rate, 'bpm', 'vital_sign');
  add('heart_rate_max_daily', cycle.score.max_heart_rate, 'bpm', 'vital_sign');
  return out;
}

const whoopProvider: IntegrationProvider = {
  id: 'whoop',
  name: 'Whoop',
  scopes: SCOPES,

  buildAuthUrl(state: string, redirectUri: string): string {
    const params = new URLSearchParams({
      client_id: getClientId(),
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: SCOPES.join(' '),
      state,
    });
    return `${AUTH_URL}?${params.toString()}`;
  },

  async exchangeCode(code: string, redirectUri: string): Promise<TokenSet> {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: getClientId(),
        client_secret: getClientSecret(),
        scope: SCOPES.join(' '),
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Token exchange failed: ${res.status} ${text}`);
    }

    const data = await res.json() as Record<string, unknown>;
    console.log(
      `[whoop] token exchange response keys: ${Object.keys(data).join(', ')}`,
    );

    const accessToken = (data.access_token ?? data.accessToken) as string | undefined;
    const refreshToken = (data.refresh_token ?? data.refreshToken ?? '') as string;
    const expiresIn = (data.expires_in ?? data.expiresIn ?? 3600) as number;

    if (!accessToken) {
      throw new Error(
        `Token exchange returned no access_token. Keys: ${Object.keys(data).join(', ')}`,
      );
    }

    return {
      accessToken,
      refreshToken,
      expiresAt: new Date(Date.now() + expiresIn * 1000),
    };
  },

  async refreshTokens(refreshToken: string): Promise<TokenSet> {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: getClientId(),
        client_secret: getClientSecret(),
        scope: SCOPES.join(' '),
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Token refresh failed: ${res.status} ${text}`);
    }

    const data = await res.json() as Record<string, unknown>;

    const accessToken = (data.access_token ?? data.accessToken) as string | undefined;
    const newRefreshToken = (data.refresh_token ?? data.refreshToken ?? '') as string;
    const expiresIn = (data.expires_in ?? data.expiresIn ?? 3600) as number;

    if (!accessToken) {
      throw new Error(
        `Token refresh returned no access_token. Keys: ${Object.keys(data).join(', ')}`,
      );
    }

    return {
      accessToken,
      refreshToken: newRefreshToken,
      expiresAt: new Date(Date.now() + expiresIn * 1000),
    };
  },

  // Whoop signs webhooks with base64(HMAC-SHA256(timestamp + body, client_secret))
  // in the X-WHOOP-Signature / X-WHOOP-Signature-Timestamp headers.
  verifyWebhook(headers: Headers, rawBody: string): boolean {
    const signature = headers.get('x-whoop-signature');
    const timestamp = headers.get('x-whoop-signature-timestamp');
    const secret = process.env.WHOOP_CLIENT_SECRET;
    if (!signature || !timestamp || !secret) return false;

    // Reject replays older than 10 minutes (timestamp is epoch ms).
    const ts = Number(timestamp);
    if (Number.isFinite(ts) && Math.abs(Date.now() - ts) > 10 * 60 * 1000) {
      return false;
    }

    const expected = createHmac('sha256', secret)
      .update(timestamp + rawBody)
      .digest('base64');
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  },

  parseWebhookEvent(body: unknown): WebhookEvent | null {
    const event = body as {
      user_id?: number;
      id?: number | string; // v2: UUID for sleep/workout/recovery events
      type?: string;
    };
    if (!event.user_id || !event.id || !event.type) return null;

    // Only process events we care about
    const supportedTypes = [
      'recovery.created', 'recovery.updated',
      'cycle.created', 'cycle.updated',
      'sleep.created', 'sleep.updated',
      'workout.created', 'workout.updated',
    ];
    if (!supportedTypes.includes(event.type)) return null;

    return {
      providerUserId: String(event.user_id),
      type: event.type,
      resourceId: String(event.id),
    };
  },

  async fetchWebhookRecord(
    accessToken: string,
    event: WebhookEvent,
  ): Promise<NormalizedObservation[]> {
    const [resourceType] = event.type.split('.');
    const observations: NormalizedObservation[] = [];

    if (resourceType === 'recovery') {
      // Recovery is fetched by cycle ID. In the v2 API, recovery webhooks
      // carry the associated sleep's UUID, so resolve its cycle first.
      let cycleId = event.resourceId;
      if (!/^\d+$/.test(cycleId)) {
        const sleep = (await apiRequest(
          `${API_BASE}/activity/sleep/${cycleId}`,
          accessToken,
        )) as { cycle_id?: number };
        if (sleep.cycle_id == null) return observations;
        cycleId = String(sleep.cycle_id);
      }
      const rec = (await apiRequest(
        `${API_BASE}/cycle/${cycleId}/recovery`,
        accessToken,
      )) as {
        created_at?: string;
        score?: {
          recovery_score?: number;
          hrv_rmssd_milli?: number;
          resting_heart_rate?: number;
          spo2_percentage?: number;
        };
      };

      const date = rec.created_at ? new Date(rec.created_at) : null;
      if (date && rec.score) {
        if (rec.score.recovery_score != null)
          observations.push({ metricCode: 'recovery_score', category: 'wearable', valueNumeric: rec.score.recovery_score, valueText: null, unit: '%', observedAt: date, metadataJson: { source: 'whoop', webhook: true } });
        if (rec.score.hrv_rmssd_milli != null)
          observations.push({ metricCode: 'hrv_rmssd', category: 'wearable', valueNumeric: rec.score.hrv_rmssd_milli, valueText: null, unit: 'ms', observedAt: date, metadataJson: { source: 'whoop', webhook: true } });
        if (rec.score.resting_heart_rate != null)
          observations.push({ metricCode: 'resting_heart_rate', category: 'vital_sign', valueNumeric: rec.score.resting_heart_rate, valueText: null, unit: 'bpm', observedAt: date, metadataJson: { source: 'whoop', webhook: true } });
        if (rec.score.spo2_percentage != null)
          observations.push({ metricCode: 'spo2', category: 'vital_sign', valueNumeric: rec.score.spo2_percentage, valueText: null, unit: '%', observedAt: date, metadataJson: { source: 'whoop', webhook: true } });
      }
    } else if (resourceType === 'cycle') {
      const cycle = (await apiRequest(
        `${API_BASE}/cycle/${event.resourceId}`,
        accessToken,
      )) as WhoopCycle;
      observations.push(...cycleObservations(cycle, { source: 'whoop', webhook: true }));
    } else if (resourceType === 'sleep') {
      const sleep = (await apiRequest(
        `${API_BASE}/activity/sleep/${event.resourceId}`,
        accessToken,
      )) as {
        created_at?: string;
        score?: {
          stage_summary?: {
            total_slow_wave_sleep_time_milli?: number;
            total_rem_sleep_time_milli?: number;
            total_light_sleep_time_milli?: number;
          };
          respiratory_rate?: number;
        };
      };

      const date = sleep.created_at ? new Date(sleep.created_at) : null;
      if (date && sleep.score) {
        const summary = sleep.score.stage_summary;
        if (summary) {
          const totalMs = (summary.total_slow_wave_sleep_time_milli ?? 0) + (summary.total_rem_sleep_time_milli ?? 0) + (summary.total_light_sleep_time_milli ?? 0);
          if (totalMs > 0)
            observations.push({ metricCode: 'sleep_duration', category: 'wearable', valueNumeric: Math.round(totalMs / 60000), valueText: null, unit: 'min', observedAt: date, metadataJson: { source: 'whoop', webhook: true } });
        }
        if (sleep.score.respiratory_rate != null)
          observations.push({ metricCode: 'respiratory_rate', category: 'vital_sign', valueNumeric: sleep.score.respiratory_rate, valueText: null, unit: 'breaths/min', observedAt: date, metadataJson: { source: 'whoop', webhook: true } });
      }
    } else if (resourceType === 'workout') {
      const workout = (await apiRequest(
        `${API_BASE}/activity/workout/${event.resourceId}`,
        accessToken,
      )) as {
        created_at?: string;
        score?: { strain?: number };
      };

      const date = workout.created_at ? new Date(workout.created_at) : null;
      if (date && workout.score?.strain != null)
        observations.push({ metricCode: 'strain_score', category: 'wearable', valueNumeric: workout.score.strain, valueText: null, unit: null, observedAt: date, metadataJson: { source: 'whoop', webhook: true, workoutId: event.resourceId } });
    }

    return observations;
  },

  async fetchData(
    accessToken: string,
    cursor: string | null,
  ): Promise<SyncResult> {
    // Cursor is an ISO date. On first sync we backfill the user's entire
    // Whoop history, walking forward in fixed windows so each call stays
    // small; the sync runner keeps calling while `hasMore` is true.
    const DAY = 24 * 60 * 60 * 1000;
    const WINDOW_MS = 180 * DAY;
    // Re-read the last few days on every sync: sleeps/recoveries are scored
    // hours after they start, and duplicates are skipped on insert.
    const OVERLAP_MS = 3 * DAY;

    const backfillStart = process.env.WHOOP_BACKFILL_START ?? '2016-01-01T00:00:00.000Z';
    const start = new Date(cursor ?? backfillStart);
    const now = Date.now();
    const windowEnd = Math.min(start.getTime() + WINDOW_MS, now);
    const hasMore = windowEnd < now;

    const params = new URLSearchParams({
      start: start.toISOString(),
      end: new Date(windowEnd).toISOString(),
    });

    const observations: NormalizedObservation[] = [];

    // Fetch recovery data → recovery_score, hrv_rmssd, resting_heart_rate, spo2
    const recoveries = (await fetchAllPages(
      '/recovery',
      accessToken,
      params,
    )) as Array<{
      created_at?: string;
      score?: {
        recovery_score?: number;
        hrv_rmssd_milli?: number;
        resting_heart_rate?: number;
        spo2_percentage?: number;
      };
    }>;

    for (const rec of recoveries) {
      const date = rec.created_at ? new Date(rec.created_at) : null;
      if (!date || !rec.score) continue;

      if (rec.score.recovery_score != null) {
        observations.push({
          metricCode: 'recovery_score',
          category: 'wearable',
          valueNumeric: rec.score.recovery_score,
          valueText: null,
          unit: '%',
          observedAt: date,
          metadataJson: { source: 'whoop' },
        });
      }

      if (rec.score.hrv_rmssd_milli != null) {
        observations.push({
          metricCode: 'hrv_rmssd',
          category: 'wearable',
          valueNumeric: rec.score.hrv_rmssd_milli,
          valueText: null,
          unit: 'ms',
          observedAt: date,
          metadataJson: { source: 'whoop' },
        });
      }

      if (rec.score.resting_heart_rate != null) {
        observations.push({
          metricCode: 'resting_heart_rate',
          category: 'vital_sign',
          valueNumeric: rec.score.resting_heart_rate,
          valueText: null,
          unit: 'bpm',
          observedAt: date,
          metadataJson: { source: 'whoop' },
        });
      }

      if (rec.score.spo2_percentage != null) {
        observations.push({
          metricCode: 'spo2',
          category: 'vital_sign',
          valueNumeric: rec.score.spo2_percentage,
          valueText: null,
          unit: '%',
          observedAt: date,
          metadataJson: { source: 'whoop' },
        });
      }
    }

    // Fetch cycle data → strain_score
    const cycles = (await fetchAllPages(
      '/cycle',
      accessToken,
      params,
    )) as Array<WhoopCycle>;

    for (const cycle of cycles) {
      observations.push(...cycleObservations(cycle, { source: 'whoop' }));
    }

    // Fetch sleep data → sleep_duration, respiratory_rate
    const sleeps = (await fetchAllPages(
      '/activity/sleep',
      accessToken,
      params,
    )) as Array<{
      created_at?: string;
      score?: {
        stage_summary?: {
          total_in_bed_time_milli?: number;
          total_slow_wave_sleep_time_milli?: number;
          total_rem_sleep_time_milli?: number;
          total_light_sleep_time_milli?: number;
        };
        respiratory_rate?: number;
      };
    }>;

    for (const sleep of sleeps) {
      const date = sleep.created_at ? new Date(sleep.created_at) : null;
      if (!date || !sleep.score) continue;

      // Total sleep = SWS + REM + light sleep (in minutes)
      const summary = sleep.score.stage_summary;
      if (summary) {
        const totalMs =
          (summary.total_slow_wave_sleep_time_milli ?? 0) +
          (summary.total_rem_sleep_time_milli ?? 0) +
          (summary.total_light_sleep_time_milli ?? 0);
        if (totalMs > 0) {
          observations.push({
            metricCode: 'sleep_duration',
            category: 'wearable',
            valueNumeric: Math.round(totalMs / 60000),
            valueText: null,
            unit: 'min',
            observedAt: date,
            metadataJson: { source: 'whoop' },
          });
        }
      }

      if (sleep.score.respiratory_rate != null) {
        observations.push({
          metricCode: 'respiratory_rate',
          category: 'vital_sign',
          valueNumeric: sleep.score.respiratory_rate,
          valueText: null,
          unit: 'breaths/min',
          observedAt: date,
          metadataJson: { source: 'whoop' },
        });
      }
    }

    const newCursor = hasMore
      ? new Date(windowEnd).toISOString()
      : new Date(now - OVERLAP_MS).toISOString();

    return { observations, newCursor, hasMore };
  },
};

// Auto-register on import
registerProvider(whoopProvider);

export default whoopProvider;
