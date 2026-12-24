import './instrument.ts';
/**
 * ┌────────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                      │
 * │  ────────────────────────────────────────────────────────────────────  │
 * │  File      : server-production.ts                                      │
 * │  Purpose   : Optional standalone Express runner for Vercel-style API routes │
 * │  Author    : Jack — Jack[at]SatuRumah[dot]Net                          │
 * │  GitHub    : https://github.com/setuju                                 │
 * │  Website   : https://saturumah.net                                     │
 * │  Created   : 2026-10-26                                                │
 * │  License   : MIT                                                       │
 * └────────────────────────────────────────────────────────────────────────┘
 *
 * @author    Jack <Jack[at]SatuRumah[dot]Net>
 * @created   2026-10-26
 * @package   webpulse
 * @license   MIT
 */

// Optional standalone Express wrapper — primary production deployment is Vercel Fullstack (vercel.json).
// Local production preview: `npm start` (`tsx server-production.ts`).
import express from 'express';
import reconHandler from './api/recon.ts';
import conjureHandler from './api/conjure.ts';
import wikiHandler from './api/wiki.ts';
import whoisHandler from './api/whois.ts';
import echoesHandler from './api/echoes.ts';
import galleryHandler from './api/gallery.ts';
import analyticsHandler from './api/analytics.ts';
import livingNarrativeHandler from './api/living-narrative.ts';
import verifyFlagHandler from './api/verify-flag.ts';
import adminVerifyHandler from './api/admin/verify.ts';
import { ensureV2Indexes } from './lib/mongodb.ts';
import { getDbSeoPage, listDbSeoPages, injectSeoIntoHtml, buildSitemapXml, buildRobotsTxt } from './lib/seo-pages.ts';
import fsSync from 'node:fs';
import { initTigerData } from './lib/tigerdata.ts';

const app = express();
app.disable('x-powered-by');

// Security headers & lightweight per-IP API rate limiting
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');

  if (req.path.startsWith('/api/')) {
    const ip = String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    const isHeavy = req.path === '/api/recon' || req.path === '/api/conjure';
    const maxReq = isHeavy ? 25 : 90;
    const windowMs = 60_000;
    const now = Date.now();
    const key = `${isHeavy ? 'heavy' : 'api'}:${ip}`;
    let bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > maxReq) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.set('Retry-After', String(retryAfter));
      res.status(429);
      return res.json({ error: 'rate_limited', retryAfter });
    }
  }
  next();
});

// CORS — allow WebPulse domain + configurable CORS_ALLOWED_ORIGINS + localhost
const defaultCorsOrigins = [
  'https://webpulse.saturumah.net',
  'https://web-pulse-gamma.vercel.app',
  'http://localhost:3000',
  'http://localhost:5173',
];
const envCorsOrigins = [
  ...(process.env.SITE_URL ? [process.env.SITE_URL] : []),
  ...String(process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
].map((o) => o.replace(/\/+$/, ''));
const allowedCorsOrigins = Array.from(new Set([...defaultCorsOrigins, ...envCorsOrigins]));

app.use((req, res, next) => {
  const origin = ((req.headers.origin as string) || '').replace(/\/+$/, '');
  if (!origin || allowedCorsOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    if (origin) res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, baggage, sentry-trace, x-requested-with, authorization, x-admin-token, x-sentry-auth');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});

// Conjure: raw stream (handler reads body manually via for-await)
app.post('/api/conjure', (req, res) => {
  Promise.resolve(conjureHandler(req, res)).catch((err: any) => {
    console.error('[conjure err]', err?.message || err);
    if (!res.headersSent) res.status(500).json({ error: 'internal_error' });
  });
});

// JSON body parser for remaining routes
app.use(express.json({ limit: '2mb' }));

const adapt = (handler: any) => async (req: express.Request, res: express.Response) => {
  try { await handler(req, res); }
  catch (err: any) {
    console.error('[handler err]', err?.message || err);
    if (!res.headersSent) res.status(500).json({ error: 'internal_error' });
  }
};

app.post('/api/recon', adapt(reconHandler));
app.get('/api/wiki', adapt(wikiHandler));
app.get('/api/whois', adapt(whoisHandler));
app.post('/api/echoes', adapt(echoesHandler));
app.get('/api/gallery', adapt(galleryHandler));
app.get('/api/analytics/trends', adapt(analyticsHandler));
app.post('/api/living-narrative', adapt(livingNarrativeHandler));
app.post('/api/verify-flag', adapt(verifyFlagHandler));
app.all('/api/admin/verify', adapt(adminVerifyHandler));

app.get('/', (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>WebPulse API · SatuRumah</title>
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --text: #0f172a;
      --muted: #475569;
      --border: #e2e8f0;
      --accent: #2563eb;
    }
    body {
      background-color: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      margin: 0;
      padding: 20px;
      box-sizing: border-box;
    }
    .container {
      max-width: 600px;
      width: 100%;
      background-color: var(--surface);
      padding: 40px;
      border: 1px solid var(--border);
      border-radius: 12px;
      box-shadow: 0 10px 25px rgba(15, 23, 42, 0.06);
    }
    h1 {
      color: var(--text);
      font-size: 24px;
      margin-top: 0;
      margin-bottom: 6px;
      text-align: center;
    }
    h2 {
      font-size: 14px;
      color: var(--muted);
      font-weight: 500;
      text-align: center;
      margin-bottom: 24px;
    }
    p {
      line-height: 1.6;
      font-size: 14px;
      color: var(--muted);
    }
    .highlight {
      color: var(--accent);
      font-weight: 600;
    }
    .btn {
      display: block;
      width: fit-content;
      margin: 28px auto 0;
      padding: 10px 20px;
      background-color: var(--accent);
      color: #ffffff;
      text-decoration: none;
      border-radius: 8px;
      font-weight: 600;
      font-size: 14px;
    }
    .btn:hover {
      background-color: #1d4ed8;
    }
    .status {
      margin-top: 28px;
      text-align: center;
      font-size: 12px;
      color: #059669;
      border-top: 1px solid var(--border);
      padding-top: 18px;
    }
    .dot {
      display: inline-block;
      width: 8px;
      height: 8px;
      background-color: #10b981;
      border-radius: 50%;
      margin-right: 6px;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>WebPulse API</h1>
    <h2>Domain Lifecycle &amp; Forensic Verification Service</h2>
    <p>Welcome to the API server for <strong>WebPulse</strong>, a public domain reconnaissance and lifecycle verification platform built under the <span class="highlight">SatuRumah</span> ecosystem.</p>
    <p>You are viewing the backend API endpoint. To inspect domains, browse the public directory, or review analytics, open the web application:</p>
    <a href="https://webpulse.saturumah.net" class="btn" target="_blank" rel="noreferrer">Open WebPulse →</a>
    <div class="status">
      <span class="dot"></span> Backend API is online and healthy
    </div>
  </div>
</body>
</html>`);
});

app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'webpulse-backend' }));

app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send(buildRobotsTxt());
});

app.get('/sitemap.xml', async (req, res) => {
  try {
    const rawLimit = Number(req.query?.limit ?? 200);
    const pages = await listDbSeoPages(rawLimit);
    res.type('application/xml').send(buildSitemapXml(pages));
  } catch (err: any) {
    res.status(500).type('application/xml').send(buildSitemapXml([]));
  }
});

app.get('/api/seo/pages', async (req, res) => {
  try {
    const rawLimit = Number(req.query?.limit ?? 50);
    const pages = await listDbSeoPages(rawLimit);
    res.json({ ok: true, count: pages.length, pages });
  } catch (err: any) {
    console.error('[seo-pages err]', err?.message || err);
    res.status(500).json({ ok: false, error: 'seo_pages_failed' });
  }
});

// ── SPA catch-all ──
// Vercel rewrites non-/api/* to index.html, and this fallback serves the SPA shell
// when running standalone Express for /gallery, /domain/:id, /admin/verify, /privacy, /terms, /contact.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, 'dist');
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (req.path.startsWith('/api/') || req.path === '/health') return next();
  const filePath = path.join(distDir, req.path === '/' ? 'index.html' : req.path);
  res.sendFile(filePath, (err) => {
    if (err) res.sendFile(path.join(distDir, 'index.html'));
  });
});

const port = Number(process.env.PORT) || 10000;
ensureV2Indexes().catch((e) => console.error('[startup] ensureV2Indexes:', e));
initTigerData().catch((e) => console.error('[startup] initTigerData:', e));
app.listen(port, '0.0.0.0', () => console.log(`[webpulse] listening on 0.0.0.0:${port}`));
