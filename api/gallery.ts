/**
 * ┌──────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                    │
 * │  ──────────────────────────────────────────────────────────────────  │
 * │  File      : api/gallery.ts                                          │
 * │  Purpose   : GET /api/gallery — recent ghosts for public display     │
 * │  Author    : Jack — Jack[at]SatuRumah[dot]Net                        │
 * │  GitHub    : https://github.com/setuju                               │
 * │  Website   : https://saturumah.net                                   │
 * │  License   : MIT                                                     │
 * └──────────────────────────────────────────────────────────────────────┘
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { getDb, getMongoDiagnostics, sanitizeMongoErrorMessage } from '../lib/mongodb.ts';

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

function emptyGalleryPayload(opts: {
  degraded: boolean;
  storage: 'mongodb' | 'unavailable';
  storageError?: string;
  notice?: string;
}) {
  return {
    ok: true,
    degraded: opts.degraded,
    storage: opts.storage,
    ...(opts.storageError ? { storageError: opts.storageError } : {}),
    ...(opts.notice ? { notice: opts.notice } : {}),
    count: 0,
    ghosts: [],
    aliveGhosts: [],
    deceasedGhosts: [],
    stats: {
      total: 0,
      aliveCount: 0,
      deceasedCount: 0,
      byServiceType: {},
      byTld: {},
      topSearched: [],
    },
  };
}

export default async function handler(req: any, res: any) {
  const ip = (req.headers?.['x-forwarded-for'] as string)?.split(',')[0]?.trim() || 'unknown';
  if (!checkRateLimit(ip)) {
    return res.status(429).json({ ok: false, error: 'rate_limited' });
  }

  // Accept GET (browser) and POST (rare), reject others
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }

  // Optional query params
  const rawLimit = Number(req.query?.limit ?? 20);
  const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 20, 1), 250);

  let db;
  try {
    db = await getDb();
  } catch (e: any) {
    const safeMsg = sanitizeMongoErrorMessage(e);
    console.error('[gallery] getDb threw:', safeMsg);
    return res.status(200).json(
      emptyGalleryPayload({
        degraded: true,
        storage: 'unavailable',
        storageError: 'connection_failed',
        notice: `Directory storage is temporarily unavailable (${safeMsg}).`,
      })
    );
  }
  if (!db) {
    const diag = getMongoDiagnostics();
    console.warn(`[gallery] MongoDB unavailable [${diag.code}]: ${diag.reason}`);
    return res.status(200).json(
      emptyGalleryPayload({
        degraded: true,
        storage: 'unavailable',
        storageError: diag.code,
        notice: diag.reason,
      })
    );
  }

  try {
    const allDocs = await db
        .collection<any>('ghost_profiles_v2')
        .find({
          status: { $in: ['complete', 'partial'] },
          'verdict.service_type': { $in: ['alive', 'artifact', 'pivoted', 'revived', 'parked'] },
        })
        .sort({ last_searched_at: -1, produced_at: -1 })
        .limit(Math.max(limit, 250))
        .project({
          _id: 1,
          status: 1,
          'verdict.life_status': 1,
          'verdict.service_type': 1,
          'verdict.reason': 1,
          'artifacts.narrative': 1,
          'evidence.profile.one_sensory_detail': 1,
          search_count: 1,
          last_searched_at: 1,
          produced_at: 1,
          'admin_verification.verified': 1,
        })
        .toArray();
      const docs = allDocs.slice(0, limit);

    const mapItem = (d: any) => {
        const serviceType = d?.verdict?.service_type || 'unknown';
        const lifeStatus = d?.verdict?.life_status || (serviceType === 'alive' ? 'alive' : 'deceased');
        const narrative = String(d?.artifacts?.narrative || '');
        const snippet = narrative.length > 220 ? narrative.slice(0, 220).trimEnd() + '…' : narrative;
        const searchCount = typeof d?.search_count === 'number' && d.search_count > 0 ? d.search_count : 1;
        return {
          domain: String(d._id || ''),
          lifeStatus,
          serviceType,
          reason: d?.verdict?.reason || '',
          searchCount,
          adminVerified: Boolean(d?.admin_verification?.verified),
          producedAt: d?.produced_at instanceof Date ? d.produced_at.toISOString() : (d?.produced_at ? String(d.produced_at) : null),
          lastSearchedAt: d?.last_searched_at instanceof Date ? d.last_searched_at.toISOString() : (d?.last_searched_at ? String(d.last_searched_at) : null),
          sensoryDetail: d?.evidence?.profile?.one_sensory_detail || '',
          narrativeSnippet: snippet,
        };
      };
      const ghosts = docs.map(mapItem);
      const allMapped = allDocs.map(mapItem);
      const aliveGhosts = allMapped.filter((g: any) => g.lifeStatus === 'alive' || g.serviceType === 'alive');
      const deceasedGhosts = allMapped.filter((g: any) => !(g.lifeStatus === 'alive' || g.serviceType === 'alive'));
      const byServiceType: Record<string, number> = {};
      const byTld: Record<string, number> = {};
      for (const item of allMapped) {
        byServiceType[item.serviceType] = (byServiceType[item.serviceType] || 0) + 1;
        const parts = item.domain.split('.');
        const tld = parts.length > 1 ? `.${parts[parts.length - 1]}` : 'other';
        byTld[tld] = (byTld[tld] || 0) + 1;
      }
      const topSearched = [...allMapped].sort((a: any, b: any) => (b.searchCount || 1) - (a.searchCount || 1)).slice(0, 15);
      return res.status(200).json({ ok: true, degraded: false, storage: 'mongodb', count: ghosts.length, ghosts, aliveGhosts, deceasedGhosts, stats: { total: allMapped.length, aliveCount: aliveGhosts.length, deceasedCount: deceasedGhosts.length, byServiceType, byTld, topSearched } });
  } catch (err: any) {
    const safeMsg = sanitizeMongoErrorMessage(err);
    console.error('[gallery] query failed:', safeMsg);
    return res.status(200).json(
      emptyGalleryPayload({
        degraded: true,
        storage: 'unavailable',
        storageError: 'gallery_query_failed',
        notice: `Directory query failed (${safeMsg}).`,
      })
    );
  }
}
