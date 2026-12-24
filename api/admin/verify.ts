/**
 * ┌───────────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                         │
 * │  ───────────────────────────────────────────────────────────────────────  │
 * │  File      : api/admin/verify.ts                                          │
 * │  Purpose   : Admin Verify API — auth, pending queue, live evidence,       │
 * │              and verified registry approval/rejection                     │
 * │  Author    : Jack — Jack[at]SatuRumah[dot]Net                             │
 * │  GitHub    : https://github.com/setuju                                    │
 * │  Website   : https://saturumah.net                                        │
 * │  Created   : 2026-11-26                                                   │
 * │  License   : MIT                                                          │
 * └───────────────────────────────────────────────────────────────────────────┘
 *
 * @package webpulse
 */

import {
  authenticateAdminLogin,
  extractAdminAuthFromReq,
  listVerificationFlags,
  normalizeVerificationDomain,
  resolveVerificationFlag,
  type VerificationClaim,
  type VerificationFlagStatus,
} from '../../lib/verification.ts';
import { findGhost } from '../../lib/persist.ts';
import { runRealityCheck } from '../../lib/reality-check.ts';
import { resolveWikipedia, fetchWikipediaClosureDetails } from '../../lib/wikipedia.ts';

export const maxDuration = 30;

const loginRateBuckets = new Map<string, { count: number; resetAt: number }>();
const LOGIN_WINDOW_MS = 15 * 60_000;
const MAX_LOGIN_ATTEMPTS = 12;

function checkLoginRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = loginRateBuckets.get(ip);
  if (!entry || now > entry.resetAt) {
    loginRateBuckets.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_LOGIN_ATTEMPTS) return false;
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
    if (total > 131_072) return null;
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}

async function gatherAdminEvidence(domain: string) {
  const [dbRecord, realityCheck, wikiRes] = await Promise.all([
    findGhost(domain).catch(() => null),
    runRealityCheck(domain, { timeoutMs: 3500, maxBytes: 65_536 }).catch(() => null),
    resolveWikipedia(domain, { timeoutMs: 3500 }).catch(() => ({ ok: false as const, reason: 'not_found' as const })),
  ]);

  let wikiClosure = null;
  if (wikiRes.ok) {
    wikiClosure = await fetchWikipediaClosureDetails(wikiRes.title, wikiRes.extract, { timeoutMs: 2200 }).catch(
      () => null
    );
  }

  return {
    domain,
    dbRecord: dbRecord
      ? {
          status: dbRecord.status,
          verdict: dbRecord.verdict || null,
          adminVerification: dbRecord.admin_verification || null,
          verifiedAt: dbRecord.verified_at || null,
          rawFootprint: dbRecord.evidence?.raw_footprint || null,
        }
      : null,
    realityCheck,
    wikipedia: wikiRes.ok
      ? {
          title: wikiRes.title,
          description: wikiRes.description,
          url: wikiRes.url,
          extract: wikiRes.extract,
          closure: wikiClosure,
        }
      : null,
  };
}

export default async function handler(req: any, res: any) {
  const method = String(req?.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    return res.status(204).end();
  }
  const ip = String(
    req.headers?.['cf-connecting-ip'] ||
      req.headers?.['x-forwarded-for'] ||
      req.ip ||
      'unknown'
  )
    .split(',')[0]
    .trim();

  if (method === 'POST') {
    const body = await readJsonBody(req);
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ ok: false, error: 'invalid_json' });
    }

    // Login action does not require an existing bearer token
    if (body.action === 'login') {
      if (!checkLoginRateLimit(ip)) {
        return res.status(429).json({ ok: false, error: 'Too many login attempts. Try again later.' });
      }
      const login = authenticateAdminLogin({
        token: typeof body.token === 'string' ? body.token : undefined,
        username: typeof body.username === 'string' ? body.username : undefined,
        password: typeof body.password === 'string' ? body.password : undefined,
      });
      if (!login.ok) {
        return res.status(login.status).json({ ok: false, error: login.error });
      }
      return res.status(200).json({
        ok: true,
        token: login.token,
        expiresAt: login.expiresAt,
        subject: login.subject,
      });
    }

    const auth = extractAdminAuthFromReq(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ ok: false, error: auth.error });
    }

    const action = body.action === 'reject' ? 'reject' : body.action === 'approve' ? 'approve' : null;
    if (!action) {
      return res.status(400).json({ ok: false, error: 'action must be approve or reject' });
    }

    const result = await resolveVerificationFlag({
      flagId: typeof body.flagId === 'string' ? body.flagId : undefined,
      domain: typeof body.domain === 'string' ? body.domain : undefined,
      action,
      finalStatus: body.finalStatus as Exclude<VerificationClaim, 'needs_review'> | undefined,
      reason: typeof body.reason === 'string' ? body.reason : undefined,
      adminNote: typeof body.adminNote === 'string' ? body.adminNote : undefined,
      verifiedBy: auth.subject,
      evidenceSnapshot: body.evidenceSnapshot,
    });

    if (!result.ok) {
      return res.status(400).json({ ok: false, error: result.error });
    }
    return res.status(200).json(result);
  }

  if (method === 'GET') {
    const auth = extractAdminAuthFromReq(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ ok: false, error: auth.error });
    }

    let queryStatus = 'pending';
    let inspectDomain = '';
    try {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      queryStatus = String(req.query?.status || urlObj.searchParams.get('status') || 'pending').toLowerCase();
      inspectDomain = String(req.query?.inspect || urlObj.searchParams.get('inspect') || '').trim();
    } catch {}

    const validFilter: VerificationFlagStatus | 'all' =
      queryStatus === 'approved' || queryStatus === 'rejected' || queryStatus === 'all'
        ? queryStatus
        : 'pending';

    if (inspectDomain) {
      const normalized = normalizeVerificationDomain(inspectDomain);
      if (!normalized) {
        return res.status(400).json({ ok: false, error: 'Invalid inspect domain.' });
      }
      const evidence = await gatherAdminEvidence(normalized);
      return res.status(200).json({ ok: true, evidence });
    }

    const list = await listVerificationFlags(validFilter, 120);
    return res.status(200).json({
      ok: true,
      subject: auth.subject,
      storage: list.storage,
      counts: list.counts,
      flags: list.flags,
    });
  }

  return res.status(405).json({ ok: false, error: 'method_not_allowed' });
}
