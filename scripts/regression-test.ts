/**
 * WebPulse Regression Test
 *
 *   npx tsx scripts/regression-test.ts              # Tier 1 (fast, no network)
 *   npx tsx scripts/regression-test.ts --network    # Tier 1 + 2 (Wikipedia)
 *   npx tsx scripts/regression-test.ts --remote     # Tier 1 + 2 + 3 (Vercel E2E)
 *
 * Exit: 0 if all pass, 1 if any fail. Suitable for CI.
 */
import {
  KNOWN_DEAD_DOMAINS,
  KNOWN_PIVOTED_SERVICES,
  KNOWN_REVIVED_SERVICES,
} from '../api/recon.ts';
import { resolveWikipedia, extractPivotHint } from '../lib/wikipedia.ts';

const ARGS = process.argv.slice(2);
const NETWORK = ARGS.includes('--network') || ARGS.includes('--remote');
const REMOTE = ARGS.includes('--remote');

let passes = 0;
let failures = 0;

function expect(cond: boolean, label: string): void {
  if (cond) { passes++; console.log(`  ✅ ${label}`); }
  else { failures++; console.log(`  ❌ ${label}`); }
}

function tier1(): void {
  console.log('\n═══ Tier 1: Static (registry integrity) ═══');
  const deadKeys = Object.keys(KNOWN_DEAD_DOMAINS);
  const pivKeys = Object.keys(KNOWN_PIVOTED_SERVICES);
  const revKeys = Object.keys(KNOWN_REVIVED_SERVICES);
  const currentYear = new Date().getFullYear();

  expect(deadKeys.length === 74, `dead count = 74 (got ${deadKeys.length})`);
  expect(pivKeys.length === 28, `pivoted count = 28 (got ${pivKeys.length})`);
  expect(revKeys.length === 5, `revived count = 5 (got ${revKeys.length})`);

  const allKeys = [...deadKeys, ...pivKeys, ...revKeys];
  const malformedKeys = allKeys.filter((k) => !k || /\s/.test(k) || !k.includes('.'));
  expect(malformedKeys.length === 0, `all registry keys valid domain format (bad: ${malformedKeys.join(',') || 'none'})`);

  const badYears = deadKeys.filter((k) => {
    const yr = KNOWN_DEAD_DOMAINS[k];
    return !Number.isInteger(yr) || yr < 1990 || yr > currentYear;
  });
  expect(badYears.length === 0, `all dead years in 1990..${currentYear} (bad: ${badYears.join(',') || 'none'})`);

  const overlap = pivKeys.filter(d => revKeys.includes(d));
  expect(overlap.length === 0, `no pivoted/revived overlap (${overlap.join(',') || 'none'})`);

  const badPiv = pivKeys.filter(d => !KNOWN_PIVOTED_SERVICES[d]?.reason || !KNOWN_PIVOTED_SERVICES[d]?.newService);
  expect(badPiv.length === 0, `all pivoted have reason+newService (bad: ${badPiv.join(',') || 'none'})`);

  const badRev = revKeys.filter((d) => {
    const entry = KNOWN_REVIVED_SERVICES[d];
    return !entry?.reason || !entry?.relaunchNote || !Number.isInteger(entry?.relaunchYear) || entry.relaunchYear < 2015 || entry.relaunchYear > currentYear;
  });
  expect(badRev.length === 0, `all revived have reason+relaunchNote+valid year (bad: ${badRev.join(',') || 'none'})`);

  expect('vine.co' in KNOWN_DEAD_DOMAINS, `vine.co in dead`);
  expect(!('vine.co' in KNOWN_PIVOTED_SERVICES), `vine.co NOT in pivoted`);
  expect(KNOWN_DEAD_DOMAINS['vine.co'] === 2017, `vine.co year=2017`);
  expect('napster.com' in KNOWN_PIVOTED_SERVICES, `napster in pivoted`);
  expect('netscape.com' in KNOWN_PIVOTED_SERVICES, `netscape in pivoted`);
  expect('friendster.com' in KNOWN_REVIVED_SERVICES, `friendster in revived`);
  expect('orkut.com' in KNOWN_REVIVED_SERVICES, `orkut in revived`);
  expect('go.com' in KNOWN_PIVOTED_SERVICES, `go.com in pivoted`);
  expect(!!KNOWN_PIVOTED_SERVICES['napster.com']?.reason, `napster has reason`);
  expect(!!KNOWN_REVIVED_SERVICES['orkut.com']?.relaunchNote, `orkut has relaunchNote`);
}

interface MatrixRow {
  domain: string;
  expectHint: string | null;
  expectTitleContains?: string;
  titleOptional?: boolean;
}

async function tier2(): Promise<void> {
  console.log('\n═══ Tier 2: Wikipedia + hint matrix (10 domains) ═══');
  const matrix: MatrixRow[] = [
    { domain: 'vine.co',         expectHint: null, expectTitleContains: 'vine' },
    { domain: 'friendster.com',  expectHint: 'revived' },
    { domain: 'napster.com',     expectHint: 'revived' },
    { domain: 'path.com',        expectHint: null },
    { domain: 'geocities.com',   expectHint: null },
    { domain: 'icq.com',         expectHint: null },
    { domain: 'aim.com',         expectHint: null },
    { domain: 'orkut.com',       expectHint: null },
    { domain: 'plus.google.com', expectHint: null, expectTitleContains: 'google' },
    { domain: 'goto.com',        expectHint: null, expectTitleContains: 'goto' },
  ];
  for (const row of matrix) {
    try {
      const r = await resolveWikipedia(row.domain);
      if (!r.ok) {
        if (row.titleOptional) expect(true, `${row.domain}: not_found (tolerable)`);
        else expect(false, `${row.domain}: not_found (expected title)`);
        continue;
      }
      if (row.expectTitleContains) {
        expect(r.title.toLowerCase().includes(row.expectTitleContains),
          `${row.domain}: title="${r.title}" contains "${row.expectTitleContains}"`);
      } else {
        expect(true, `${row.domain}: title="${r.title}"`);
      }
      const h = extractPivotHint(r.extract);
      expect((h?.type ?? null) === row.expectHint,
        `${row.domain}: hint=${h?.type ?? 'null'} (want ${row.expectHint ?? 'null'})`);
    } catch (e: any) {
      expect(false, `${row.domain}: crash (${e?.message})`);
    }
  }
}

async function tier3(): Promise<void> {
  console.log('\n═══ Tier 3: Remote E2E via POST /api/recon ═══');
  const matrix: Array<[string, string]> = [
    ['friendster.com',  'revived'],
    ['orkut.com',       'revived'],
    ['sixdegrees.com',  'revived'],
    ['pseudo.com',      'revived'],
    ['napster.com',     'pivoted'],
    ['icq.com',         'pivoted'],
    ['path.com',        'pivoted'],
    ['aim.com',         'pivoted'],
    ['vine.co',         'artifact'],
  ];
  for (const [dom, want] of matrix) {
    try {
      const backendUrl = (process.env.WEBPULSE_BACKEND_URL || 'https://webpulse.saturumah.net').replace(/\/$/, '');
      const res = await fetch(`${backendUrl}/api/recon`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: dom }),
        signal: AbortSignal.timeout(45000),
      });
      const data: any = await res.json();
      expect(data.serviceType === want, `${dom}: serviceType=${data.serviceType} (want ${want})`);
    } catch (e: any) {
      expect(false, `${dom}: request error (${e?.message?.slice(0, 60)})`);
    }
  }
}

(async () => {
  console.log('═══ WebPulse Regression Test ═══');
  console.log(`Mode: Tier 1${NETWORK ? ' + 2' : ''}${REMOTE ? ' + 3' : ''}`);
  console.log(`Time: ${new Date().toISOString()}`);
  tier1();
  if (NETWORK) await tier2();
  if (REMOTE) await tier3();
  console.log('\n═══ SUMMARY ═══');
  console.log(`  Pass: ${passes}`);
  console.log(`  Fail: ${failures}`);
  console.log(failures === 0 ? '  ✅ ALL PASS' : '  ❌ FAILURES PRESENT');
  process.exit(failures > 0 ? 1 : 0);
})();
