/**
 * ┌──────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                      │
 * │  ──────────────────────────────────────────────────────────────────  │
 * │  File      : lib/tigerdata.ts                                          │
 * │  Purpose   : TigerData (TimescaleDB) hypertable client for event analytic │
 * │  Author    : Jack — Jack[at]SatuRumah[dot]Net                          │
 * │  GitHub    : https://github.com/setuju                                 │
 * │  Website   : https://saturumah.net                                     │
 * │  Created   : 2026-10-26                                                │
 * │  License   : MIT                                                       │
 * └──────────────────────────────────────────────────────────────────────┘
 *
 * @author    Jack <Jack[at]SatuRumah[dot]Net>
 * @created   2026-10-26
 * @package   webpulse
 * @license   MIT
 */

import { Pool } from 'pg';

let pool: Pool | null = null;
let tigerInitPromise: Promise<boolean> | null = null;

export function getPool(): Pool | null {
  const url = process.env.TIGERDATA_URL?.trim();
  if (!url) {
    console.warn('[tigerdata] TIGERDATA_URL not set — analytics disabled');
    return null;
  }
  if (!pool) {
    // Strip query string so ssl options below do not conflict
    const cleanUrl = url.split('?')[0];
    pool = new Pool({
      connectionString: cleanUrl,
      max: 3,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
      ssl: { rejectUnauthorized: false }
    });
  }
  return pool;
}

export async function initTigerData(): Promise<boolean> {
  const p = getPool();
  if (!p) return false;
  try {
    // Ensure TimescaleDB extension if permitted (no-op if already installed)
    try {
      await p.query(`CREATE EXTENSION IF NOT EXISTS timescaledb;`);
    } catch (extErr: any) {
      const msg = String(extErr?.message || '').toLowerCase();
      if (!msg.includes('already exists')) {
        console.warn('[tigerdata] extension check:', msg.slice(0, 100));
      }
    }

    // 1. Ghost Events
    await p.query(`
      CREATE TABLE IF NOT EXISTS ghost_events (
        id UUID DEFAULT gen_random_uuid(), event_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        domain TEXT NOT NULL, event_type TEXT NOT NULL, tier_used TEXT,
        duration_ms INTEGER, success BOOLEAN, error_code TEXT
      );
    `);

    // 2. Gate Decisions
    await p.query(`
      CREATE TABLE IF NOT EXISTS gate_decisions (
        id UUID DEFAULT gen_random_uuid(), decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        domain TEXT NOT NULL, outcome TEXT NOT NULL, service_type TEXT,
        reason TEXT, latency_ms INTEGER
      );
    `);

    // 3. Recon Evidence
    await p.query(`
      CREATE TABLE IF NOT EXISTS recon_evidence (
        id UUID DEFAULT gen_random_uuid(), probe_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        domain TEXT NOT NULL, http_code INT, dns_resolved BOOLEAN,
        classification_hint TEXT, error_code TEXT
      );
    `);

    // 4. Wayback Digest Timeline
    await p.query(`
      CREATE TABLE IF NOT EXISTS wayback_digest_timeline (
        id UUID DEFAULT gen_random_uuid(), captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        domain TEXT NOT NULL, first_ts TEXT, last_ts TEXT,
        distinct_versions INT, has_data BOOLEAN
      );
    `);

    // 5. Registry Audit
    await p.query(`
      CREATE TABLE IF NOT EXISTS registry_audit (
        id UUID DEFAULT gen_random_uuid(), changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        domain TEXT NOT NULL, registry_name TEXT NOT NULL, action TEXT NOT NULL, reason TEXT
      );
    `);

    // Convert tables to hypertables individually (safe if already converted or plain PG fallback)
    const HYPERTABLES: Array<[string, string]> = [
      ['ghost_events', 'event_time'],
      ['gate_decisions', 'decided_at'],
      ['recon_evidence', 'probe_time'],
      ['wayback_digest_timeline', 'captured_at'],
      ['registry_audit', 'changed_at'],
    ];
    for (const [tbl, timeCol] of HYPERTABLES) {
      try {
        await p.query(`SELECT create_hypertable('${tbl}', '${timeCol}', if_not_exists => TRUE);`);
      } catch (err: any) {
        console.warn(`[tigerdata] ! hypertable ${tbl}: ${String(err?.message || '').slice(0, 120)}`);
      }
    }

    // ── v4c: retention policies (idempotent) ──
    // TimescaleDB add_retention_policy doesn't support if_not_exists on
    // all versions, so we try/catch and swallow "already exists".
    // Intervals: 90d for high-volume events/decisions/evidence;
    // 365d for long-term archive/audit tables.
    const RETENTION: Array<[string, string]> = [
      ['ghost_events', '90 days'],
      ['gate_decisions', '90 days'],
      ['recon_evidence', '90 days'],
      ['wayback_digest_timeline', '365 days'],
      ['registry_audit', '365 days'],
    ];
    for (const [tbl, interval] of RETENTION) {
      try {
        await p.query(`SELECT add_retention_policy('${tbl}', INTERVAL '${interval}');`);
        console.log(`[tigerdata]   + retention ${tbl} (${interval})`);
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        if (!msg.includes('already exists') && !msg.includes('duplicate')) {
          console.warn(`[tigerdata]   ! retention ${tbl}: ${msg.slice(0, 100)}`);
        }
      }
    }

    // ── v4d: continuous aggregates (hourly rollups) ──
    // Infrastructure prep for Phase 4b (Redis + async queue).
    // No query consumer yet — CAs are populated but not read.
    const CONTINUOUS_AGGREGATES: Array<{ view: string; create: string; refreshSql: string }> = [
      {
        view: 'ghost_events_hourly',
        create: `CREATE MATERIALIZED VIEW IF NOT EXISTS ghost_events_hourly
          WITH (timescaledb.continuous) AS
          SELECT time_bucket('1 hour', event_time) AS bucket,
                 domain, event_type, tier_used,
                 count(*) AS event_count,
                 sum(CASE WHEN success THEN 1 ELSE 0 END) AS success_count,
                 avg(duration_ms) AS avg_duration_ms
          FROM ghost_events
          GROUP BY bucket, domain, event_type, tier_used
          WITH NO DATA`,
        refreshSql: `SELECT add_continuous_aggregate_policy('ghost_events_hourly',
          start_offset => INTERVAL '3 hours',
          end_offset   => INTERVAL '1 hour',
          schedule_interval => INTERVAL '1 hour',
          if_not_exists => TRUE)`,
      },
      {
        view: 'gate_decisions_hourly',
        create: `CREATE MATERIALIZED VIEW IF NOT EXISTS gate_decisions_hourly
          WITH (timescaledb.continuous) AS
          SELECT time_bucket('1 hour', decided_at) AS bucket,
                 outcome, service_type,
                 count(*) AS decision_count,
                 avg(latency_ms) AS avg_latency_ms
          FROM gate_decisions
          GROUP BY bucket, outcome, service_type
          WITH NO DATA`,
        refreshSql: `SELECT add_continuous_aggregate_policy('gate_decisions_hourly',
          start_offset => INTERVAL '3 hours',
          end_offset   => INTERVAL '1 hour',
          schedule_interval => INTERVAL '1 hour',
          if_not_exists => TRUE)`,
      },
    ];
    for (const ca of CONTINUOUS_AGGREGATES) {
      try {
        await p.query(ca.create);
        await p.query(ca.refreshSql);
        console.log(`[tigerdata]   + continuous aggregate ${ca.view}`);
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        if (!msg.includes('already exists') && !msg.includes('duplicate')) {
          console.warn(`[tigerdata]   ! CA ${ca.view}: ${msg.slice(0, 120)}`);
        }
      }
    }

    console.log('[tigerdata] ✅ 5 Hypertables initialized successfully!');
    return true;
  } catch (err: any) {
    console.error('[tigerdata] ❌ init failed:', err?.message);
    return false;
  }
}

export async function ensureTigerDataReady(): Promise<boolean> {
  const p = getPool();
  if (!p) return false;
  if (!tigerInitPromise) {
    tigerInitPromise = initTigerData()
      .then((ok) => {
        if (!ok) tigerInitPromise = null;
        return ok;
      })
      .catch(() => {
        tigerInitPromise = null;
        return false;
      });
  }
  return tigerInitPromise;
}

export async function logEvent(event: {
  domain: string;
  event_type: string;
  tier_used?: string;
  duration_ms?: number;
  success: boolean;
  error_code?: string;
}) {
  const p = getPool();
  if (!p) return false;
  try {
    await ensureTigerDataReady();
    await p.query(
      `INSERT INTO ghost_events (domain, event_type, tier_used, duration_ms, success, error_code)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [event.domain, event.event_type, event.tier_used, event.duration_ms, event.success, event.error_code]
    );
    return true;
  } catch (err: any) {
    console.error('[tigerdata] logEvent failed:', err?.message);
    return false;
  }
}


export async function logGateDecision(decision: {
  domain: string;
  outcome: string;
  service_type?: string;
  reason: string;
  latency_ms: number;
}) {
  const p = getPool();
  if (!p) return false;
  try {
    await ensureTigerDataReady();
    await p.query(
      `INSERT INTO gate_decisions (domain, outcome, service_type, reason, latency_ms)
       VALUES ($1, $2, $3, $4, $5)`,
      [decision.domain, decision.outcome, decision.service_type, decision.reason, decision.latency_ms]
    );
    return true;
  } catch (err: any) {
    console.error('[tigerdata] logGateDecision failed:', err?.message);
    return false;
  }
}

export async function logRegistryAudit(audit: {
  domain: string;
  registry_name: string;
  action: string;
  reason: string;
}) {
  const p = getPool();
  if (!p) return false;
  try {
    await ensureTigerDataReady();
    await p.query(
      `INSERT INTO registry_audit (domain, registry_name, action, reason)
       VALUES ($1, $2, $3, $4)`,
      [audit.domain, audit.registry_name, audit.action, audit.reason]
    );
    return true;
  } catch (err: any) {
    console.error('[tigerdata] logRegistryAudit failed:', err?.message);
    return false;
  }
}
