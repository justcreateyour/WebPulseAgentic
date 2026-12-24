/**
 * ┌───────────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                         │
 * │  ───────────────────────────────────────────────────────────────────────  │
 * │  File      : lib/mongodb.ts                                               │
 * │  Purpose   : MongoDB Atlas client with serverless-safe connection caching │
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

import { MongoClient, Db, GridFSBucket } from 'mongodb';

const rawUri = process.env.MONGODB_URI?.trim();
const uri = rawUri ? rawUri.replace(/^["']|["']$/g, '').trim() : undefined;
const dbName = (process.env.MONGODB_DB_NAME || 'webpulse').replace(/^["']|["']$/g, '').trim() || 'webpulse';

export interface MongoDiagnostics {
  configured: boolean;
  connected: boolean;
  dbName: string;
  code: string;
  reason: string;
}

let lastMongoErrorCode = !uri ? 'missing_uri' : 'not_connected';
let lastMongoErrorReason = !uri
  ? 'MONGODB_URI is not configured in server environment variables.'
  : 'MongoDB connection has not been initialized yet.';

export function sanitizeMongoErrorMessage(raw: unknown): string {
  const msg = String((raw as any)?.message || raw || 'Unknown MongoDB error');
  return msg
    .replace(/mongodb(?:\+srv)?:\/\/[^@\s]+@/gi, 'mongodb://***:***@')
    .slice(0, 220);
}

function classifyMongoError(err: unknown): { code: string; reason: string } {
  const msg = sanitizeMongoErrorMessage(err);
  const lower = msg.toLowerCase();
  if (lower.includes('authentication failed') || lower.includes('bad auth') || lower.includes('scram')) {
    return { code: 'auth_failed', reason: 'MongoDB authentication failed. Verify MONGODB_URI username/password.' };
  }
  if (lower.includes('querysrv') || lower.includes('enotfound') || lower.includes('eai_again')) {
    return { code: 'dns_srv_failed', reason: `MongoDB DNS/SRV lookup failed (${msg}).` };
  }
  if (lower.includes('server selection timed out') || lower.includes('timed out') || lower.includes('etimedout')) {
    return {
      code: 'server_selection_timeout',
      reason: 'MongoDB server selection timed out. Check Atlas cluster status and IP Access List (0.0.0.0/0).',
    };
  }
  if (lower.includes('ssl') || lower.includes('tls') || lower.includes('certificate')) {
    return { code: 'tls_error', reason: `MongoDB TLS handshake error (${msg}).` };
  }
  if (lower.includes('invalid scheme') || lower.includes('expected connection string')) {
    return { code: 'invalid_uri', reason: 'Invalid MONGODB_URI format.' };
  }
  return { code: 'connection_failed', reason: `MongoDB connection failed (${msg}).` };
}

export function getMongoDiagnostics(): MongoDiagnostics {
  return {
    configured: Boolean(uri),
    connected: Boolean(cachedDb),
    dbName,
    code: cachedDb ? 'ok' : lastMongoErrorCode,
    reason: cachedDb ? 'Connected' : lastMongoErrorReason,
  };
}

if (!uri) {
  console.warn('[mongodb] MONGODB_URI not set — persistence disabled');
}

let cachedClient: MongoClient | null = null;
let clientPromise: Promise<MongoClient> | null = null;
let cachedDb: Db | null = null;
let indexesEnsuredPromise: Promise<void> | null = null;

export async function getMongoClient(): Promise<MongoClient | null> {
  if (!uri) {
    lastMongoErrorCode = 'missing_uri';
    lastMongoErrorReason = 'MONGODB_URI is not configured in server environment variables.';
    return null;
  }
  if (!/^mongodb(?:\+srv)?:\/\//i.test(uri)) {
    lastMongoErrorCode = 'invalid_uri';
    lastMongoErrorReason = 'MONGODB_URI must start with mongodb:// or mongodb+srv://.';
    console.error('[mongodb] invalid MONGODB_URI scheme');
    return null;
  }
  if (cachedClient) return cachedClient;
  if (!clientPromise) {
    const client = new MongoClient(uri, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
      socketTimeoutMS: 45000,
    });
    clientPromise = client
      .connect()
      .then((connected) => {
        cachedClient = connected;
        lastMongoErrorCode = 'ok';
        lastMongoErrorReason = 'Connected';
        return connected;
      })
      .catch((err) => {
        clientPromise = null;
        cachedClient = null;
        cachedDb = null;
        const classified = classifyMongoError(err);
        lastMongoErrorCode = classified.code;
        lastMongoErrorReason = classified.reason;
        throw err;
      });
  }
  return clientPromise;
}

export async function getDb(): Promise<Db | null> {
  try {
    if (!cachedDb) {
      const client = await getMongoClient();
      if (!client) return null;
      cachedDb = client.db(dbName);
    }
    if (!indexesEnsuredPromise) {
      indexesEnsuredPromise = ensureV2Indexes(cachedDb).catch((err) => {
        indexesEnsuredPromise = null;
        console.error('[mongodb] lazy index bootstrap failed:', sanitizeMongoErrorMessage(err));
      });
    }
    await indexesEnsuredPromise;
    return cachedDb;
  } catch (err: any) {
    const classified = classifyMongoError(err);
    lastMongoErrorCode = classified.code;
    lastMongoErrorReason = classified.reason;
    console.error(`[mongodb] connection failed [${classified.code}]: ${classified.reason}`);
    return null;
  }
}

export async function getGridFSBucket(): Promise<GridFSBucket | null> {
  const db = await getDb();
  if (!db) return null;
  return new GridFSBucket(db, { bucketName: 'ghost_audio' });
}

// ── v2 index bootstrap (idempotent & safe on fresh DB) ──
export async function ensureV2Indexes(targetDb?: Db): Promise<void> {
  const db = targetDb ?? (await getDb());
  if (!db) return;
  try {
    const coll = db.collection('ghost_profiles_v2');
    await coll.createIndex({ status: 1, revalidate_after: 1 }, { name: 'status_revalidate' });
    await coll.createIndex({ status: 1, last_searched_at: -1, produced_at: -1 }, { name: 'status_last_searched_produced' });
    await coll.createIndex({ 'verdict.service_type': 1 }, { name: 'service_type' });
    await coll.createIndex({ produced_at: -1 }, { name: 'produced_at_desc' });
    const flagsColl = db.collection('verification_flags');
    await flagsColl.createIndex({ flagId: 1 }, { name: 'flag_id_unique', unique: true });
    await flagsColl.createIndex({ status: 1, submittedAt: -1 }, { name: 'flag_status_submitted' });
    await flagsColl.createIndex({ domain: 1, submittedAt: -1 }, { name: 'flag_domain_submitted' });
    console.log('[mongodb] v2 indexes ensured');
  } catch (err: any) {
    console.error('[mongodb] v2 index creation failed:', sanitizeMongoErrorMessage(err));
  }
}
