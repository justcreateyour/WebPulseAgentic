/**
 * TigerData health check. Uses `pg` client directly (no psql, no URL in argv).
 *   bun run scripts/tigerdata-health.ts
 *
 * Read-only. Exit 0 if >= 5 retention policies present, else 1.
 * Never prints the connection URL.
 */
import { readFileSync } from 'fs';
import { Client } from 'pg';

// Load .env manually (no extra dep)
try {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {}

const url = process.env.TIGERDATA_URL;
if (!url) { console.error('TIGERDATA_URL not set'); process.exit(1); }

const client = new Client({
  connectionString: url.split('?')[0],
  ssl: { rejectUnauthorized: false },
});

(async () => {
  await client.connect();
  try {
    console.log('═══ TigerData Health ═══\n');

    console.log('Hypertable sizes:');
    for (const t of ['ghost_events','gate_decisions','recon_evidence','wayback_digest_timeline','registry_audit']) {
      try {
        const r = await client.query(
          `SELECT pg_size_pretty(pg_total_relation_size($1)) AS size,
                  (SELECT count(*) FROM ${t}) AS rows`,
          [t]
        );
        const { size, rows } = r.rows[0];
        console.log(`  ${t.padEnd(28)} size=${String(size).padStart(10)}  rows=${rows}`);
      } catch (e: any) {
        console.log(`  ${t.padEnd(28)} ERR: ${e.message?.slice(0, 60)}`);
      }
    }
    console.log('');

    const jobs = await client.query(
      `SELECT hypertable_name, config FROM timescaledb_information.jobs
       WHERE proc_name = 'policy_retention' ORDER BY hypertable_name`
    );
    console.log(`Retention policies (${jobs.rows.length}/5):`);
    for (const r of jobs.rows) {
      const cfg = typeof r.config === 'string' ? r.config : JSON.stringify(r.config);
      console.log(`  ✅ ${r.hypertable_name.padEnd(28)} ${cfg}`);
    }
    if (jobs.rows.length === 0) console.log('  ❌ NONE');

    const cas = await client.query(
      `SELECT view_name FROM timescaledb_information.continuous_aggregates ORDER BY view_name`
    );
    console.log(`Continuous aggregates (${cas.rows.length}/2):`);
    for (const r of cas.rows) console.log(`  ✅ ${r.view_name}`);
    if (cas.rows.length === 0) console.log('  ❌ NONE');

    const ok = jobs.rows.length >= 5 && cas.rows.length >= 2;
    console.log('');
    console.log(ok ? '✅ PASS' : `❌ FAIL (retention ${jobs.rows.length}/5, CA ${cas.rows.length}/2)`);
    process.exit(ok ? 0 : 1);
  } finally {
    await client.end();
  }
})().catch((e) => { console.error('FATAL:', e.message); process.exit(1); });
