/**
 * WebPulse Smoke Test (Safe / Non-Destructive)
 * Verifies:
 *  1. Required documentation & reference materials
 *  2. Production build artifact (dist/index.html + assets)
 *  3. Route wiring in server-production.ts, src/main.tsx, and src/App.tsx
 *  4. Optional live local/remote health & API checks when --local or --remote is passed
 */
import fs from 'node:fs';

const ARGS = process.argv.slice(2);
const CHECK_LOCAL = ARGS.includes('--local');
const CHECK_REMOTE = ARGS.includes('--remote');

let passed = 0;
let failed = 0;

function check(cond: boolean, label: string, detail = ''): void {
  if (cond) {
    passed++;
    console.log(`  ✅ ${label}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed++;
    console.log(`  ❌ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function run(): Promise<void> {
  console.log('═══ WebPulse Smoke Test ═══');
  console.log(`Time: ${new Date().toISOString()}`);

  console.log('\n── 1. Docs & Reference Artifacts ──');
  const requiredDocs = [
    'README.md',
    'LICENSE',
    'CONTRIBUTING.md',
    'CODE_OF_CONDUCT.md',
    'SECURITY.md',
    'CHANGELOG.md',
    'ARCHITECTURE.md',
  ];
  for (const doc of requiredDocs) {
    check(fs.existsSync(doc), `doc exists: ${doc}`);
  }
  check(fs.existsSync('lib/seo-pages.ts'), 'reference module exists: lib/seo-pages.ts');
  check(fs.existsSync('dist/index.html'), 'build artifact exists: dist/index.html');

  console.log('\n── 2. Route & Feature Wiring ──');
  const mainTsx = fs.readFileSync('src/main.tsx', 'utf8');
  const appTsx = fs.readFileSync('src/App.tsx', 'utf8');
  const serverProd = fs.readFileSync('server-production.ts', 'utf8');

  check(mainTsx.includes('/privacy') && mainTsx.includes('/terms') && mainTsx.includes('/contact'), 'legal routes wired in src/main.tsx');
  check(appTsx.includes('ActiveDomainView') && appTsx.includes('Evidence Ledger'), 'ActiveDomainView & Evidence Ledger wired in src/App.tsx');
  check(appTsx.includes('/admin/verify') && appTsx.includes('/api/verify-flag'), 'Admin Verify & Verification Flag wired in src/App.tsx');
  check(fs.existsSync('api/verify-flag.ts') && fs.existsSync('api/admin/verify.ts'), 'Vercel verification endpoints exist');
  const vercelJson = fs.readFileSync('vercel.json', 'utf8');
  check(vercelJson.includes('api/verify-flag.ts') && vercelJson.includes('api/admin/verify.ts'), 'verification functions configured in vercel.json');
  check(serverProd.includes('/api/living-narrative') && serverProd.includes('/api/gallery'), 'living-narrative & gallery mounted in server-production.ts');
  check(
    serverProd.includes('/api/seo/pages') &&
    serverProd.includes('/sitemap.xml') &&
    serverProd.includes('/robots.txt') &&
    serverProd.includes('/domain/'),
    'SEO endpoints & /domain/ route mounted in server-production.ts'
  );

  if (CHECK_LOCAL) {
    console.log('\n── 3. Local Server Check ──');
    for (const url of ['http://127.0.0.1:3000/health', 'http://127.0.0.1:10000/health']) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(3000) });
        check(r.ok, `local health ${url}`, `status=${r.status}`);
      } catch (e: any) {
        check(false, `local health ${url}`, e?.message || 'unreachable');
      }
    }
  }

  if (CHECK_REMOTE) {
    console.log('\n── 4. Remote Deployment Check ──');
    const remoteBaseUrl = (process.env.WEBPULSE_BACKEND_URL || 'https://webpulse.saturumah.net').replace(/\/$/, '');
    try {
      const r = await fetch(`${remoteBaseUrl}/api/gallery?limit=1`, { signal: AbortSignal.timeout(10000) });
      check(r.ok, 'remote /api/gallery', `status=${r.status}`);
    } catch (e: any) {
      check(false, 'remote /api/gallery', e?.message || 'unreachable');
    }
  }

  console.log('\n── Summary ──');
  console.log(`Passed: ${passed} | Failed: ${failed}`);
  process.exitCode = failed > 0 ? 1 : 0;
}

run().catch((err) => {
  console.error('[smoke-test] fatal:', err?.message || err);
  process.exitCode = 1;
});
