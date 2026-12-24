/**
 * ┌──────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                    │
 * │  ──────────────────────────────────────────────────────────────────  │
 * │  File      : api/wiki.ts                                             │
 * │  Purpose   : Wikipedia proxy (bypasses CORS, filters disambiguation) │
 * │  Author    : Jack — Jack[at]SatuRumah[dot]Net                        │
 * │  GitHub    : https://github.com/setuju                               │
 * │  Website   : https://saturumah.net                                   │
 * │  Created   : 2026-10-26                                              │
 * │  License   : MIT                                                     │
 * └──────────────────────────────────────────────────────────────────────┘
 *
 * @author    Jack <Jack[at]SatuRumah[dot]Net>
 * @created   2026-10-26
 * @package   webpulse
 * @license   MIT
 */

import { resolveWikipedia } from '../lib/wikipedia.ts';

// Server-side Wikipedia proxy — bypasses browser CORS.
// GET /api/wiki?title=vine.co
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 60_000;
const MAX_REQ = 30;
function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const r = rateLimitMap.get(ip);
  if (!r || now > r.resetAt) { rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS }); return true; }
  if (r.count >= MAX_REQ) return false;
  r.count += 1;
  return true;
}
export default async function handler(req: any, res: any) {
  const ip = (req.headers?.['x-forwarded-for'] as string)?.split(',')[0]?.trim() || 'unknown';
  if (!checkRateLimit(ip)) return res.status(429).json({ ok: false, reason: 'rate_limited' });
  let rawTitle = '';
  if (req.query && typeof req.query.title === 'string') rawTitle = req.query.title;
  else { try { rawTitle = new URL(req.url || '/', 'http://localhost').searchParams.get('title') || ''; } catch { rawTitle = ''; } }
  if (!rawTitle) return res.status(400).json({ ok: false, reason: 'missing_title' });

  const wiki = await resolveWikipedia(rawTitle, { timeoutMs: 5000 });
  if (!wiki.ok) return res.status(200).json({ ok: false, reason: wiki.reason });
  return res.status(200).json(wiki);
}
