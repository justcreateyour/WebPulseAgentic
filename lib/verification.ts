/**
 * ┌───────────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                         │
 * │  ───────────────────────────────────────────────────────────────────────  │
 * │  File      : lib/verification.ts                                          │
 * │  Purpose   : User Verification Flags, Admin Auth & Registry Verification  │
 * │  Author    : Jack — Jack[at]SatuRumah[dot]Net                             │
 * │  GitHub    : https://github.com/setuju                                    │
 * │  Website   : https://saturumah.net                                        │
 * │  Created   : 2026-11-26                                                   │
 * │  License   : MIT                                                          │
 * └───────────────────────────────────────────────────────────────────────────┘
 *
 * @package webpulse
 */

import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { getDb } from './mongodb.ts';
import { saveGhostRecordV2, findGhost, type ServiceTypeV2, type LifeStatusV2 } from './persist.ts';
import { logRegistryAudit } from './tigerdata.ts';

export type VerificationClaim =
  | 'retired_closed'
  | 'active'
  | 'parked'
  | 'pivoted'
  | 'relaunched'
  | 'needs_review';

export type VerificationFlagStatus = 'pending' | 'approved' | 'rejected';

export interface UserVerificationFlag {
  flagId: string;
  domain: string;
  claimedStatus: VerificationClaim;
  evidenceUrl?: string;
  notes: string;
  reporterLabel?: string;
  currentDetectedStatus?: string;
  status: VerificationFlagStatus;
  submittedAt: Date;
  ipHash?: string;
  reviewedAt?: Date;
  reviewedBy?: string;
  adminDecision?: {
    lifeStatus: LifeStatusV2;
    serviceType: ServiceTypeV2;
    reason: string;
    note?: string;
  };
}

export const DOMAIN_VALID_RE =
  /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function normalizeVerificationDomain(raw: string): string | null {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');
  if (!clean || !DOMAIN_VALID_RE.test(clean)) return null;
  if (
    clean === 'localhost' ||
    clean.endsWith('.localhost') ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal') ||
    clean.endsWith('.arpa')
  ) {
    return null;
  }
  return clean;
}

export function sanitizeHttpUrl(raw: string | undefined): string | undefined {
  if (!raw || !String(raw).trim()) return undefined;
  const trimmed = String(raw).trim().slice(0, 500);
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {}
  return undefined;
}

export function hashIpForAudit(ip: string): string {
  return createHash('sha256').update(`webpulse:${ip}`).digest('hex').slice(0, 16);
}

// ─── In-memory fallback store when MongoDB isn't configured ────────
const memoryFlags: UserVerificationFlag[] = [];

export async function createVerificationFlag(input: {
  domain: string;
  claimedStatus: VerificationClaim;
  evidenceUrl?: string;
  notes: string;
  reporterLabel?: string;
  currentDetectedStatus?: string;
  ip?: string;
}): Promise<{ ok: true; flag: UserVerificationFlag; storage: 'mongodb' | 'memory' } | { ok: false; error: string }> {
  const domain = normalizeVerificationDomain(input.domain);
  if (!domain) return { ok: false, error: 'Invalid public domain format.' };

  const validClaims: VerificationClaim[] = [
    'retired_closed',
    'active',
    'parked',
    'pivoted',
    'relaunched',
    'needs_review',
  ];
  if (!validClaims.includes(input.claimedStatus)) {
    return { ok: false, error: 'Invalid verification claim type.' };
  }

  const notes = String(input.notes || '').trim().slice(0, 800);
  if (notes.length < 5) {
    return { ok: false, error: 'Please provide at least 5 characters of supporting notes or evidence.' };
  }

  const evidenceUrl = sanitizeHttpUrl(input.evidenceUrl);
  if (input.evidenceUrl && String(input.evidenceUrl).trim() && !evidenceUrl) {
    return { ok: false, error: 'Evidence URL must start with http:// or https://.' };
  }

  const flag: UserVerificationFlag = {
    flagId: randomUUID(),
    domain,
    claimedStatus: input.claimedStatus,
    evidenceUrl,
    notes,
    reporterLabel: String(input.reporterLabel || '').trim().slice(0, 80) || 'Public Reporter',
    currentDetectedStatus: String(input.currentDetectedStatus || '').trim().slice(0, 80) || undefined,
    status: 'pending',
    submittedAt: new Date(),
    ipHash: input.ip ? hashIpForAudit(input.ip) : undefined,
  };

  try {
    const db = await getDb();
    if (db) {
      await db.collection<UserVerificationFlag>('verification_flags').insertOne(flag as any);
      return { ok: true, flag, storage: 'mongodb' };
    }
  } catch (err: any) {
    console.error('[verification] MongoDB insert failed, falling back to memory:', err?.message || err);
  }

  memoryFlags.unshift(flag);
  if (memoryFlags.length > 200) memoryFlags.pop();
  return { ok: true, flag, storage: 'memory' };
}

export async function listVerificationFlags(
  filterStatus: VerificationFlagStatus | 'all' = 'pending',
  limit = 100
): Promise<{ flags: UserVerificationFlag[]; counts: Record<VerificationFlagStatus | 'all', number>; storage: 'mongodb' | 'memory' }> {
  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 250);
  try {
    const db = await getDb();

    if (db) {
      const coll = db.collection<UserVerificationFlag>('verification_flags');
      const query = filterStatus === 'all' ? {} : { status: filterStatus };
      const [flags, pendingCount, approvedCount, rejectedCount] = await Promise.all([
        coll.find(query).sort({ submittedAt: -1 }).limit(safeLimit).toArray(),
        coll.countDocuments({ status: 'pending' }),
        coll.countDocuments({ status: 'approved' }),
        coll.countDocuments({ status: 'rejected' }),
      ]);
      return {
        flags,
        counts: {
          pending: pendingCount,
          approved: approvedCount,
          rejected: rejectedCount,
          all: pendingCount + approvedCount + rejectedCount,
        },
        storage: 'mongodb',
      };
    }
  } catch (err: any) {
    console.error('[verification] MongoDB list failed, falling back to memory:', err?.message || err);
  }

  const filtered =
    filterStatus === 'all' ? memoryFlags : memoryFlags.filter((f) => f.status === filterStatus);
  const counts = {
    pending: memoryFlags.filter((f) => f.status === 'pending').length,
    approved: memoryFlags.filter((f) => f.status === 'approved').length,
    rejected: memoryFlags.filter((f) => f.status === 'rejected').length,
    all: memoryFlags.length,
  };
  return { flags: filtered.slice(0, safeLimit), counts, storage: 'memory' };
}

export function mapClaimToVerdict(
  claim: Exclude<VerificationClaim, 'needs_review'>
): { lifeStatus: LifeStatusV2; serviceType: ServiceTypeV2 } {
  switch (claim) {
    case 'active':
      return { lifeStatus: 'alive', serviceType: 'alive' };
    case 'parked':
      return { lifeStatus: 'deceased', serviceType: 'parked' };
    case 'pivoted':
      return { lifeStatus: 'deceased', serviceType: 'pivoted' };
    case 'relaunched':
      return { lifeStatus: 'deceased', serviceType: 'revived' };
    case 'retired_closed':
    default:
      return { lifeStatus: 'deceased', serviceType: 'artifact' };
  }
}

export async function resolveVerificationFlag(input: {
  flagId?: string;
  domain?: string;
  action: 'approve' | 'reject';
  finalStatus?: Exclude<VerificationClaim, 'needs_review'>;
  reason?: string;
  adminNote?: string;
  verifiedBy?: string;
  evidenceSnapshot?: any;
}): Promise<{ ok: true; domain?: string; storage: 'mongodb' | 'memory' } | { ok: false; error: string }> {
  const db = await getDb();
  const now = new Date();
  const verifiedBy = String(input.verifiedBy || 'admin').slice(0, 80);

  if (input.action === 'reject') {
    if (!input.flagId) return { ok: false, error: 'flagId is required to reject a flag.' };
    if (db) {
      try {
        const res = await db.collection<UserVerificationFlag>('verification_flags').updateOne(
          { flagId: input.flagId },
          {
            $set: {
              status: 'rejected',
              reviewedAt: now,
              reviewedBy: verifiedBy,
              ...(input.adminNote ? { 'adminDecision.note': String(input.adminNote).slice(0, 500) } : {}),
            },
          }
        );
        if (res.matchedCount === 0) return { ok: false, error: 'Verification flag not found.' };
        return { ok: true, storage: 'mongodb' };
      } catch (err: any) {
        console.error('[verification] reject update failed:', err?.message || err);
        return { ok: false, error: 'Database error while rejecting verification flag.' };
      }
    }

    const mem = memoryFlags.find((f) => f.flagId === input.flagId);
    if (!mem) return { ok: false, error: 'Verification flag not found.' };
    mem.status = 'rejected';
    mem.reviewedAt = now;
    mem.reviewedBy = verifiedBy;
    return { ok: true, domain: mem.domain, storage: 'memory' };
  }

  // action === 'approve'
  let targetDomain = input.domain ? normalizeVerificationDomain(input.domain) : null;
  if (!targetDomain && input.flagId) {
    if (db) {
      try {
        const found = await db.collection<UserVerificationFlag>('verification_flags').findOne({ flagId: input.flagId });
        targetDomain = found ? normalizeVerificationDomain(found.domain) : null;
      } catch (err: any) {
        console.error('[verification] lookup failed:', err?.message || err);
      }
    } else {
      const found = memoryFlags.find((f) => f.flagId === input.flagId);
      targetDomain = found ? normalizeVerificationDomain(found.domain) : null;
    }
  }
  if (!targetDomain) return { ok: false, error: 'Valid domain is required to approve verification.' };

  const finalStatus = input.finalStatus || 'retired_closed';
  const mapped = mapClaimToVerdict(finalStatus);
  const reason =
    String(input.reason || '').trim().slice(0, 400) ||
    `Admin verified as ${finalStatus.replace('_', ' ')}${input.adminNote ? `: ${String(input.adminNote).slice(0, 200)}` : ''}.`;

  if (db) {
    const existing = await findGhost(targetDomain);
    const existingRaw = existing?.evidence?.raw_footprint || input.evidenceSnapshot || {
      domain: targetDomain,
      target: targetDomain,
      dns: { resolved: false, addresses: [], error: null },
      ping: { alive: false, latencyMs: null, errorCode: null },
      whois: { status: 'unknown' },
      wayback: { hasSnapshot: false },
    };

    const existingNarrative =
      existing?.artifacts?.narrative ||
      `${targetDomain} was reviewed and verified by WebPulse Admin (${reason}).`;

    const saved = await saveGhostRecordV2({
      _id: targetDomain,
      schema_version: 2,
      classifier_version: '2026-11-26.admin-verify-v1',
      status: 'complete',
      verdict: {
        life_status: mapped.lifeStatus,
        service_type: mapped.serviceType,
        confidence: 'high',
        reason,
        decided_by: ['admin_verify'],
      },
      evidence: {
        raw_footprint: {
          ...existingRaw,
          domain: targetDomain,
          lifeStatus: mapped.lifeStatus,
          serviceType: mapped.serviceType,
          serviceReason: reason,
          adminVerified: true,
        },
        wayback: existing?.evidence?.wayback || {
          source: 'cdx',
          has_snapshot: Boolean(existingRaw?.wayback?.hasSnapshot),
          closest_ts: existingRaw?.wayback?.closestTimestamp,
          snapshot_url: existingRaw?.wayback?.snapshotUrl,
        },
        profile: existing?.evidence?.profile || {
          original_purpose: `${targetDomain} verified service record`,
          last_seen_year: new Date().getFullYear(),
          cause_of_death: mapped.lifeStatus === 'alive' ? 'ACTIVE' : 'VERIFIED_CLOSURE',
          emotional_state: 'VERIFIED',
          one_sensory_detail: reason,
        },
      },
      artifacts: {
        narrative: existingNarrative,
        narrative_model: existing?.artifacts?.narrative_model || 'admin-verify',
        ...(mapped.lifeStatus === 'alive' ? { living_narrative: existingNarrative } : {}),
      },
      produced_at: existing?.produced_at instanceof Date ? existing.produced_at : now,
      verified_at: now,
      revalidate_after: new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000),
      history: existing?.history || [],
      admin_verification: {
        verified: true,
        verified_at: now,
        verified_by: verifiedBy,
        note: input.adminNote ? String(input.adminNote).slice(0, 500) : undefined,
        flag_id: input.flagId,
      },
    });

    if (!saved.ok) {
      return { ok: false, error: `Failed to save verified record: ${saved.errors?.join(', ') || 'unknown'}` };
    }

    if (input.flagId) {
      try {
        await db.collection<UserVerificationFlag>('verification_flags').updateOne(
          { flagId: input.flagId },
          {
            $set: {
              status: 'approved',
              reviewedAt: now,
              reviewedBy: verifiedBy,
              adminDecision: {
                lifeStatus: mapped.lifeStatus,
                serviceType: mapped.serviceType,
                reason,
                note: input.adminNote ? String(input.adminNote).slice(0, 500) : undefined,
              },
            },
          }
        );
      } catch (err: any) {
        console.error('[verification] approve flag update failed:', err?.message || err);
        return { ok: false, error: 'Verified record saved, but updating flag queue failed.' };
      }
    }

    logRegistryAudit({
      domain: targetDomain,
      registry_name: 'admin_verify',
      action: `approve:${mapped.serviceType}`,
      reason,
    }).catch(() => {});

    return { ok: true, domain: targetDomain, storage: 'mongodb' };
  }

  // In-memory fallback
  if (input.flagId) {
    const mem = memoryFlags.find((f) => f.flagId === input.flagId);
    if (mem) {
      mem.status = 'approved';
      mem.reviewedAt = now;
      mem.reviewedBy = verifiedBy;
      mem.adminDecision = {
        lifeStatus: mapped.lifeStatus,
        serviceType: mapped.serviceType,
        reason,
        note: input.adminNote,
      };
    }
  }
  return { ok: true, domain: targetDomain, storage: 'memory' };
}

// ─── Admin Authentication (Env-based) ──────────────────────────────
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function getSigningSecret(): string | null {
  const s = process.env.ADMIN_TOKEN_SECRET || process.env.ADMIN_VERIFY_TOKEN || process.env.ADMIN_PASSWORD;
  return s && s.trim().length > 0 ? s.trim() : null;
}

export function isAdminAuthConfigured(): boolean {
  return Boolean(
    (process.env.ADMIN_VERIFY_TOKEN && process.env.ADMIN_VERIFY_TOKEN.trim()) ||
      (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim())
  );
}

export function issueAdminSessionToken(subject: string, ttlSeconds = 12 * 3600): { token: string; expiresAt: number } | null {
  const secret = getSigningSecret();
  if (!secret) return null;
  const expiresAt = Date.now() + ttlSeconds * 1000;
  const payload = Buffer.from(JSON.stringify({ sub: subject, exp: expiresAt }), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(payload).digest('base64url');
  return { token: `wp1.${payload}.${sig}`, expiresAt };
}

export function verifyAdminSessionToken(token: string): { ok: true; subject: string } | { ok: false } {
  const trimmed = String(token || '').trim();
  if (!trimmed) return { ok: false };

  const directToken = process.env.ADMIN_VERIFY_TOKEN?.trim();
  if (directToken && safeEqual(trimmed, directToken)) {
    return { ok: true, subject: 'admin-token' };
  }

  const secret = getSigningSecret();
  if (!secret) return { ok: false };
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== 'wp1') return { ok: false };
  const [, payload, sig] = parts;
  const expectedSig = createHmac('sha256', secret).update(payload).digest('base64url');
  if (!safeEqual(sig, expectedSig)) return { ok: false };

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!decoded || typeof decoded.exp !== 'number' || decoded.exp < Date.now()) {
      return { ok: false };
    }
    return { ok: true, subject: String(decoded.sub || 'admin') };
  } catch {
    return { ok: false };
  }
}

export function authenticateAdminLogin(input: {
  token?: string;
  username?: string;
  password?: string;
}): { ok: true; token: string; expiresAt: number; subject: string } | { ok: false; status: number; error: string } {
  if (!isAdminAuthConfigured()) {
    return { ok: false, status: 503, error: 'Admin authentication is not configured on the server.' };
  }

  const envToken = process.env.ADMIN_VERIFY_TOKEN?.trim();
  if (input.token && envToken && safeEqual(String(input.token).trim(), envToken)) {
    const session = issueAdminSessionToken('admin-token');
    if (!session) return { ok: false, status: 503, error: 'Signing secret unavailable.' };
    return { ok: true, ...session, subject: 'admin-token' };
  }

  const envPass = process.env.ADMIN_PASSWORD?.trim();
  const envUser = (process.env.ADMIN_USERNAME || 'admin').trim();
  if (envPass && input.password) {
    const userProvided = String(input.username || 'admin').trim();
    if (safeEqual(userProvided, envUser) && safeEqual(String(input.password), envPass)) {
      const session = issueAdminSessionToken(userProvided);
      if (!session) return { ok: false, status: 503, error: 'Signing secret unavailable.' };
      return { ok: true, ...session, subject: userProvided };
    }
  }

  return { ok: false, status: 401, error: 'Invalid admin credentials.' };
}

export function extractAdminAuthFromReq(req: any): { ok: true; subject: string } | { ok: false; status: number; error: string } {
  if (!isAdminAuthConfigured()) {
    return { ok: false, status: 503, error: 'admin_auth_not_configured' };
  }
  const authHeader = String(req?.headers?.authorization || '');
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const headerToken = String(req?.headers?.['x-admin-token'] || '');
  const candidate = bearer || headerToken;
  if (!candidate) {
    return { ok: false, status: 401, error: 'admin_auth_required' };
  }
  const verified = verifyAdminSessionToken(candidate);
  if (!verified.ok) {
    return { ok: false, status: 403, error: 'invalid_or_expired_admin_token' };
  }
  return { ok: true, subject: verified.subject };
}
