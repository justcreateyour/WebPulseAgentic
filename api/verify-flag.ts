/**
 * ┌───────────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                         │
 * │  ───────────────────────────────────────────────────────────────────────  │
 * │  File      : api/verify-flag.ts                                           │
 * │  Purpose   : POST /api/verify-flag — Public User Verification Flag submit │
 * │  Author    : Jack — Jack[at]SatuRumah[dot]Net                             │
 * │  GitHub    : https://github.com/setuju                                    │
 * │  Website   : https://saturumah.net                                        │
 * │  Created   : 2026-11-26                                                   │
 * │  License   : MIT                                                          │
 * └───────────────────────────────────────────────────────────────────────────┘
 *
 * @package webpulse
 */

import { createVerificationFlag, type VerificationClaim } from '../lib/verification.ts';

const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 10 * 60_000;
const MAX_FLAGS_PER_WINDOW = 10;

function checkFlagRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_FLAGS_PER_WINDOW) return false;
  entry.count += 1;
  return true;
}

async function readJsonBody(req: any): Promise<any> {
  if (req?.body && typeof req.body === 'object') return req.body;
  if (typeof req?.body === 'string') {
    try { return JSON.parse(req.body); } catch { return null; }
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 65_536) return null;
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}

export default async function handler(req: any, res: any) {
  const method = String(req?.method || 'POST').toUpperCase();
  if (method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }

  const ip = String(
    req.headers?.['cf-connecting-ip'] ||
      req.headers?.['x-forwarded-for'] ||
      req.ip ||
      'unknown'
  )
    .split(',')[0]
    .trim();

  if (!checkFlagRateLimit(ip)) {
    return res.status(429).json({
      ok: false,
      error: 'rate_limited',
      message: 'Too many verification submissions. Please wait a few minutes before submitting again.',
    });
  }

  const body = await readJsonBody(req);
  if (!body || typeof body !== 'object') {
    return res.status(400).json({ ok: false, error: 'invalid_json' });
  }

  const created = await createVerificationFlag({
    domain: String(body.domain || ''),
    claimedStatus: String(body.claimedStatus || 'needs_review') as VerificationClaim,
    evidenceUrl: typeof body.evidenceUrl === 'string' ? body.evidenceUrl : undefined,
    notes: String(body.notes || ''),
    reporterLabel: typeof body.reporterLabel === 'string' ? body.reporterLabel : undefined,
    currentDetectedStatus:
      typeof body.currentDetectedStatus === 'string' ? body.currentDetectedStatus : undefined,
    ip,
  });

  if (!created.ok) {
    return res.status(400).json({ ok: false, error: created.error });
  }

  return res.status(201).json({
    ok: true,
    storage: created.storage,
    flag: {
      flagId: created.flag.flagId,
      domain: created.flag.domain,
      claimedStatus: created.flag.claimedStatus,
      status: created.flag.status,
      submittedAt: created.flag.submittedAt.toISOString(),
    },
  });
}
