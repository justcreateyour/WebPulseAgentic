/**
 * ┌───────────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                         │
 * │  ───────────────────────────────────────────────────────────────────────  │
 * │  File      : lib/persist.ts                                               │
 * │  Purpose   : Persist ghost profiles + narratives + audio to MongoDB GridF │
 * │  Author    : Jack — Jack[at]SatuRumah[dot]Net                             │
 * │  GitHub    : https://github.com/setuju                                    │
 * │  Website   : https://saturumah.net                                        │
 * │  Created   : 2026-10-26                                                   │
 * │  License   : MIT                                                          │
 * └───────────────────────────────────────────────────────────────────────────┘
 *
 * @author    Jack <Jack[at]SatuRumah[dot]Net>
 * @created   2026-10-26
 * @package   webpulse
 * @license   MIT
 */

import { getDb, getGridFSBucket } from './mongodb.ts';
import { Readable } from 'stream';

export async function saveGhostRecord(record: any): Promise<boolean> {
  try {
    const db = await getDb();
    if (!db) return false;
    await db.collection('ghost_profiles').insertOne(record);
    console.log(`[persist] ghost saved: ${record.domain}`);
    return true;
  } catch (err: any) {
    console.error('[persist] save failed:', err?.message);
    return false;
  }
}

export async function saveGhostAudio(domain: string, audioBase64: string, timestamp: number): Promise<boolean> {
  try {
    const bucket = await getGridFSBucket();
    if (!bucket) return false;
    const matches = audioBase64.match(/^data:audio\/mp3;base64,(.+)$/);
    if (!matches) return false;
    const buffer = Buffer.from(matches[1], 'base64');
    const filename = `${domain}_${timestamp}.mp3`;
    const uploadStream = bucket.openUploadStream(filename, { metadata: { domain, timestamp, mimeType: 'audio/mpeg' } });
    Readable.from(buffer).pipe(uploadStream);
    await new Promise<void>((resolve, reject) => {
      uploadStream.on('finish', () => resolve());
      uploadStream.on('error', reject);
    });
    console.log(`[persist] audio saved: ${filename}`);
    return true;
  } catch (err: any) {
    console.error('[persist] audio save failed:', err?.message);
    return false;
  }
}

// ═══════════════════════════════════════════════════════════════
// v2: schema + manual validator (primary) + optional Zod fallback
// ═══════════════════════════════════════════════════════════════

export type ServiceTypeV2 = 'alive' | 'artifact' | 'pivoted' | 'revived' | 'parked' | 'unknown';
export type LifeStatusV2 = 'alive' | 'deceased' | 'unknown';
export type RecordStatusV2 = 'complete' | 'suspect' | 'partial';

export interface GhostRecordV2 {
  _id: string;
  schema_version: 2;
  classifier_version: string;
  status: RecordStatusV2;
  verdict: {
    life_status: LifeStatusV2;
    service_type: ServiceTypeV2;
    confidence: 'high' | 'medium' | 'low';
    reason: string;
    decided_by: string[];
  };
  evidence: {
    raw_footprint?: any;
    wayback: {
      source: string;
      has_snapshot: boolean;
      closest_ts?: string;
      snapshot_url?: string;
    };
    profile: any;
  };
  artifacts: {
    narrative: string;
    narrative_model: string;
    audio_gridfs_id?: string;
    living_narrative?: string;   // Phase 4a: lazy-generated for alive domains
  };
  produced_at: Date;
  verified_at: Date;
  revalidate_after: Date;
  history: Array<{ classifier_version: string; service_type: ServiceTypeV2; superseded_at: Date }>;
  snapshots?: Array<{ fingerprint: string; saved_at: Date; footprint: any }>;
  admin_verification?: {
    verified: boolean;
    verified_at: Date;
    verified_by: string;
    note?: string;
    flag_id?: string;
  };
}


import { createHash } from 'node:crypto';

export function computeFingerprint(footprint: any): string {
  const stable = {
    dnsResolved: !!footprint?.dns?.resolved,
    whoisRegistrar: footprint?.whois?.registrar || '',
    whoisStatus: footprint?.whois?.status || '',
    waybackHasSnapshot: !!footprint?.wayback?.hasSnapshot,
    waybackClosestTs: footprint?.wayback?.closestTimestamp || ''
  };
  return createHash('sha256').update(JSON.stringify(stable)).digest('hex').slice(0, 16);
}

const DOMAIN_RE_V2 = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export function validateGhostRecordV2(raw: unknown): { ok: true; data: GhostRecordV2 } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const r = raw as any;
  if (!r || typeof r !== 'object') return { ok: false, errors: ['not an object'] };

  if (typeof r._id !== 'string' || !DOMAIN_RE_V2.test(r._id)) errors.push('_id: invalid domain');
  if (r.schema_version !== 2) errors.push('schema_version: must be 2');
  if (typeof r.classifier_version !== 'string' || !r.classifier_version) errors.push('classifier_version: missing');
  if (!['complete', 'suspect', 'partial'].includes(r.status)) errors.push('status: invalid');
  if (!r.verdict || typeof r.verdict !== 'object') errors.push('verdict: missing');
  else {
    if (!['alive', 'deceased', 'unknown'].includes(r.verdict.life_status)) errors.push('verdict.life_status: invalid');
    if (!['alive', 'artifact', 'pivoted', 'revived', 'parked', 'unknown'].includes(r.verdict.service_type)) errors.push('verdict.service_type: invalid');
    if (!['high', 'medium', 'low'].includes(r.verdict.confidence)) errors.push('verdict.confidence: invalid');
    if (typeof r.verdict.reason !== 'string' || !r.verdict.reason) errors.push('verdict.reason: missing');
    if (!Array.isArray(r.verdict.decided_by)) errors.push('verdict.decided_by: missing');
  }
  if (!r.evidence?.wayback) errors.push('evidence.wayback: missing');
  if (!r.evidence?.profile) errors.push('evidence.profile: missing');
  if (!r.artifacts || typeof r.artifacts.narrative !== 'string') errors.push('artifacts.narrative: missing');
  if (typeof r.artifacts?.narrative_model !== 'string') errors.push('artifacts.narrative_model: missing');
  if (r.artifacts?.living_narrative !== undefined && typeof r.artifacts.living_narrative !== 'string') {
    errors.push('artifacts.living_narrative: must be string if present');
  }
  if (!(r.produced_at instanceof Date)) errors.push('produced_at: not a Date');
  if (!(r.verified_at instanceof Date)) errors.push('verified_at: not a Date');
  if (!(r.revalidate_after instanceof Date)) errors.push('revalidate_after: not a Date');
  if (!Array.isArray(r.history)) errors.push('history: missing');

  if (errors.length) return { ok: false, errors };
  return { ok: true, data: r as GhostRecordV2 };
}

let _zodTried = false;
let _zodSchema: any = null;

async function getZodSchema(): Promise<any> {
  if (_zodTried) return _zodSchema;
  _zodTried = true;
  try {
    const zodMod: any = await import('zod').catch(() => null);
    const z = zodMod?.z || zodMod?.default?.z;
    if (!z) { console.log('[persist:v2] Zod not installed — manual validator only'); return null; }
    _zodSchema = z.object({
      _id: z.string().min(1),
      schema_version: z.literal(2),
      classifier_version: z.string().min(1),
      status: z.enum(['complete', 'suspect', 'partial']),
      verdict: z.object({
        life_status: z.enum(['alive', 'deceased', 'unknown']),
        service_type: z.enum(['alive', 'artifact', 'pivoted', 'revived', 'parked', 'unknown']),
        confidence: z.enum(['high', 'medium', 'low']),
        reason: z.string().min(1),
        decided_by: z.array(z.string()),
      }),
      evidence: z.any(), // Gunakan z.any() agar Zod tidak membuang field apapun (seperti raw_footprint)
      artifacts: z.object({
        narrative: z.string(),
        narrative_model: z.string(),
        audio_gridfs_id: z.string().optional(),
        living_narrative: z.string().optional(),
      }),
      produced_at: z.date(),
      verified_at: z.date(),
      revalidate_after: z.date(),
      history: z.array(z.any()),
      admin_verification: z
        .object({
          verified: z.boolean(),
          verified_at: z.date(),
          verified_by: z.string(),
          note: z.string().optional(),
          flag_id: z.string().optional(),
        })
        .optional(),
    });
    console.log('[persist:v2] Zod detected — defense-in-depth active');
  } catch {
    console.log('[persist:v2] Zod not installed — manual only');
  }
  return _zodSchema;
}

export async function saveGhostRecordV2(
  raw: unknown,
  opts?: { incrementSearch?: boolean }
): Promise<{ ok: boolean; errors?: string[] }> {
  const manual = validateGhostRecordV2(raw);
  if (!manual.ok) {
    console.error('[persist:v2] manual reject:', manual.errors);
    return { ok: false, errors: manual.errors };
  }
  const schema = await getZodSchema();
  if (schema) {
    const zod = schema.safeParse(raw);
    if (!zod.success) {
      const errs = zod.error.issues.slice(0, 10).map((i: any) => (i.path.join('.') || '(root)') + ': ' + i.message);
      console.error('[persist:v2] Zod reject:', errs);
      return { ok: false, errors: errs };
    }
  }
  try {
    const db = await getDb();
    if (!db) return { ok: false, errors: ['no db'] };
    const coll = db.collection<any>('ghost_profiles_v2');
    const existing = await coll.findOne({ _id: manual.data._id });
    const history = existing
      ? [...(existing.history || []), {
          classifier_version: existing.classifier_version,
          service_type: existing.verdict?.service_type || 'unknown',
          superseded_at: new Date(),
        }]
      : [];

    // Phase 4b: Snapshot versioning
    const newFp = computeFingerprint(manual.data.evidence.raw_footprint);
    let snapshots = existing?.snapshots || [];
    // Seed legacy records that don't have snapshots yet
    if (snapshots.length === 0 && existing && existing.evidence?.raw_footprint) {
      const oldFp = computeFingerprint(existing.evidence.raw_footprint);
      snapshots.push({ fingerprint: oldFp, saved_at: existing.produced_at, footprint: existing.evidence.raw_footprint });
    }
    if (!snapshots.find((sn: any) => sn.fingerprint === newFp)) {
      snapshots.push({ fingerprint: newFp, saved_at: new Date(), footprint: manual.data.evidence.raw_footprint });
    }

    const { _id: domainId, ...setFields } = manual.data;
    const preservedAdminVerification = manual.data.admin_verification ?? existing?.admin_verification;
    const prevSearchCount = typeof existing?.search_count === 'number' && existing.search_count > 0 ? existing.search_count : 0;
    const nextSearchCount = opts?.incrementSearch === false ? (prevSearchCount || 1) : prevSearchCount + 1;

    await coll.updateOne(
      { _id: domainId },
      {
        $set: {
          ...setFields,
          ...(preservedAdminVerification ? { admin_verification: preservedAdminVerification } : {}),
          history,
          snapshots,
          last_searched_at: new Date(),
          search_count: nextSearchCount,
        },
      },
      { upsert: true },
    );
    console.log('[persist:v2] upsert ok: ' + domainId + ' (' + manual.data.verdict.service_type + ', ' + manual.data.status + ')');
    return { ok: true };
  } catch (err: any) {
    console.error('[persist:v2] save failed:', err?.message);
    return { ok: false, errors: [String(err?.message || err)] };
  }
}

export async function touchGhostSearch(domain: string): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    const normalized = String(domain || '').trim().toLowerCase().replace(/^www\./, '');
    if (!normalized) return;
    await db.collection<any>('ghost_profiles_v2').updateOne(
      { _id: normalized },
      { $inc: { search_count: 1 }, $set: { last_searched_at: new Date() } },
    );
  } catch (err: any) {
    console.error('[persist:v2] touchGhostSearch failed:', err?.message || err);
  }
}

export async function findGhost(domain: string): Promise<any | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const normalized = String(domain || '').trim().toLowerCase().replace(/^www\./, '');
    if (!normalized) return null;
    const v2 = await db.collection<GhostRecordV2>('ghost_profiles_v2').findOne({ _id: normalized });
    if (v2) return v2;
    return await db.collection('ghost_profiles').findOne({ domain: normalized });
  } catch (err: any) {
    console.error('[persist] findGhost failed:', err?.message || err);
    return null;
  }
}
