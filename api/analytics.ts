/**
 * api/analytics.ts — aggregate trends from TigerData continuous aggregates
 *
 * Design notes:
 * - Queries CAs (ghost_events_hourly, gate_decisions_hourly) rather than raw
 *   tables. CAs backfill from all history and give stable rollups; raw tables
 *   in 7-day windows can be near-empty even when data exists (observed: 3
 *   raw rows vs 14 CA rows for the same period).
 * - The `source` field in the response is always 'continuous_aggregate' —
 *   we are not lying about which table answered.
 * - Tier breakdown is NOT included in v1. Raw tier telemetry from before
 *   Phase 0.6 (commit 6433fc5) logged 'ollama' for every summon, even when
 *   the cascade fell to deterministic. Including it would propagate a known
 *   lie. Phase 0.8 will add a `telemetry_version` column to ghost_events;
 *   analytics can then filter by it.
 *
 * Endpoint:
 *   GET /api/analytics/trends?window=7d&limit=24
 *
 * Response shape:
 *   {
 *     ok: true,
 *     source: 'continuous_aggregate',
 *     window: '7d',
 *     generated_at: ISO,
 *     events: { total, success, success_rate },
 *     gates:  { total, by_outcome: {...} },
 *     hourly: { events: [...], gates: [...] }
 *   }
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ensureTigerDataReady, getPool } from '../lib/tigerdata.ts';
import * as Sentry from '@sentry/node';

const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 60_000;
const MAX_REQ = 30;

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const r = rateLimitMap.get(ip);
  if (!r || now > r.resetAt) {
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (r.count >= MAX_REQ) return false;
  r.count += 1;
  return true;
}

const WINDOW_MAP: Record<string, string> = {
  '24h': '24 hours',
  '7d': '7 days',
  '30d': '30 days',
  '90d': '90 days',
};

export default async function handler(req: any, res: any) {
  const sendJson = (status: number, data: any) => {
    if (res.status) {
      res.status(status).json(data);
    } else {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(data));
    }
  };

  // Rate limit
  const ip = (req.headers?.['x-forwarded-for'] as string)?.split(',')[0]?.trim() || 'unknown';
  if (!checkRateLimit(ip)) {
    return sendJson(429, { ok: false, error: 'rate_limited' });
  }

  // Parse params
  const windowKey = String(req.query?.window || '7d');
  const interval = WINDOW_MAP[windowKey];
  if (!interval) {
    return sendJson(400, {
      ok: false,
      error: 'invalid_window',
      allowed: Object.keys(WINDOW_MAP),
    });
  }

  const limitRaw = Number(req.query?.limit ?? 24);
  const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? limitRaw : 24, 1), 168);

  const pool = getPool();
  if (!pool) {
    return sendJson(503, { ok: false, error: 'tigerdata_unavailable' });
  }

  try {
    const ready = await ensureTigerDataReady();
    if (!ready) {
      return sendJson(503, { ok: false, error: 'tigerdata_unavailable' });
    }

    let source: 'continuous_aggregate' | 'raw_hypertable_fallback' | 'empty_fallback' = 'continuous_aggregate';
    let evTotals: any;
    let gdTotals: any;
    let gdByOutcome: any;
    let evHourly: any;
    let gdHourly: any;

    try {
      // Totals over the window (CAs aggregate; SUM over buckets = window total)
      evTotals = await pool.query(
        `SELECT COALESCE(SUM(event_count), 0)::int         AS total,
                COALESCE(SUM(success_count), 0)::int       AS success,
                COALESCE(AVG(avg_duration_ms), 0)::int     AS avg_duration_ms
         FROM ghost_events_hourly
         WHERE bucket >= NOW() - INTERVAL '${interval}'`
      );

      gdTotals = await pool.query(
        `SELECT COALESCE(SUM(decision_count), 0)::int      AS total,
                COALESCE(AVG(avg_latency_ms), 0)::int      AS avg_latency_ms
         FROM gate_decisions_hourly
         WHERE bucket >= NOW() - INTERVAL '${interval}'`
      );

      gdByOutcome = await pool.query(
        `SELECT outcome,
                SUM(decision_count)::int AS count
         FROM gate_decisions_hourly
         WHERE bucket >= NOW() - INTERVAL '${interval}'
         GROUP BY outcome
         ORDER BY count DESC`
      );

      // Hourly series for chart consumption
      evHourly = await pool.query(
        `SELECT bucket,
                SUM(event_count)::int   AS events,
                SUM(success_count)::int AS successes
         FROM ghost_events_hourly
         WHERE bucket >= NOW() - INTERVAL '${interval}'
         GROUP BY bucket
         ORDER BY bucket DESC
         LIMIT ${limit}`
      );

      gdHourly = await pool.query(
        `SELECT bucket,
                SUM(decision_count)::int AS decisions,
                AVG(avg_latency_ms)::int AS avg_latency_ms
         FROM gate_decisions_hourly
         WHERE bucket >= NOW() - INTERVAL '${interval}'
         GROUP BY bucket
         ORDER BY bucket DESC
         LIMIT ${limit}`
      );
    } catch {
      // Fallback to raw tables if CAs do not exist yet on a fresh DB
      source = 'raw_hypertable_fallback';
      try {
        evTotals = await pool.query(
          `SELECT COUNT(*)::int AS total,
                  COALESCE(SUM(CASE WHEN success THEN 1 ELSE 0 END), 0)::int AS success,
                  COALESCE(AVG(duration_ms), 0)::int AS avg_duration_ms
           FROM ghost_events
           WHERE event_time >= NOW() - INTERVAL '${interval}'`
        );
        gdTotals = await pool.query(
          `SELECT COUNT(*)::int AS total,
                  COALESCE(AVG(latency_ms), 0)::int AS avg_latency_ms
           FROM gate_decisions
           WHERE decided_at >= NOW() - INTERVAL '${interval}'`
        );
        gdByOutcome = await pool.query(
          `SELECT outcome, COUNT(*)::int AS count
           FROM gate_decisions
           WHERE decided_at >= NOW() - INTERVAL '${interval}'
           GROUP BY outcome
           ORDER BY count DESC`
        );
        evHourly = await pool.query(
          `SELECT date_trunc('hour', event_time) AS bucket,
                  COUNT(*)::int AS events,
                  COALESCE(SUM(CASE WHEN success THEN 1 ELSE 0 END), 0)::int AS successes
           FROM ghost_events
           WHERE event_time >= NOW() - INTERVAL '${interval}'
           GROUP BY bucket
           ORDER BY bucket DESC
           LIMIT ${limit}`
        );
        gdHourly = await pool.query(
          `SELECT date_trunc('hour', decided_at) AS bucket,
                  COUNT(*)::int AS decisions,
                  COALESCE(AVG(latency_ms), 0)::int AS avg_latency_ms
           FROM gate_decisions
           WHERE decided_at >= NOW() - INTERVAL '${interval}'
           GROUP BY bucket
           ORDER BY bucket DESC
           LIMIT ${limit}`
        );
      } catch (rawErr: any) {
        if (rawErr?.code === '42P01') {
          source = 'empty_fallback';
          evTotals = { rows: [{ total: 0, success: 0, avg_duration_ms: 0 }] };
          gdTotals = { rows: [{ total: 0, avg_latency_ms: 0 }] };
          gdByOutcome = { rows: [] };
          evHourly = { rows: [] };
          gdHourly = { rows: [] };
        } else {
          throw rawErr;
        }
      }
    }

    const totalEvents = evTotals.rows[0]?.total ?? 0;
    const successEvents = evTotals.rows[0]?.success ?? 0;
    const successRate = totalEvents > 0 ? Number((successEvents / totalEvents).toFixed(3)) : 0;

    return sendJson(200, {
      ok: true,
      source,
      window: windowKey,
      generated_at: new Date().toISOString(),
      events: {
        total: totalEvents,
        success: successEvents,
        success_rate: successRate,
        avg_duration_ms: evTotals.rows[0]?.avg_duration_ms ?? 0,
      },
      gates: {
        total: gdTotals.rows[0]?.total ?? 0,
        avg_latency_ms: gdTotals.rows[0]?.avg_latency_ms ?? 0,
        by_outcome: Object.fromEntries(gdByOutcome.rows.map((r: any) => [r.outcome, r.count])),
      },
      hourly: {
        events: evHourly.rows,
        gates: gdHourly.rows,
      },
      notes: [
        'Tier breakdown intentionally omitted in v1 — raw telemetry pre-Phase 0.6 mislabels tier.',
        'CAs may lag raw tables by up to 1h (continuous aggregate refresh policy).',
      ],
    });
  } catch (err: any) {
    if (Sentry) {
      Sentry.captureMessage(`Analytics query failed: ${err?.message || err}`, {
        level: 'error',
        tags: { kind: 'analytics' },
      });
      await Sentry.flush(1000).catch(() => {});
    }
    return sendJson(500, {
      ok: false,
      error: 'analytics_query_failed',
      detail: String(err?.message || err).slice(0, 200),
    });
  }
}
