import crypto from 'node:crypto';
import type { ObjectId } from 'mongodb';
import { getDb } from '../lib/mongodb.js';

export interface DomainNoteDoc {
  _id?: ObjectId;
  domain: string;
  author: string;
  body: string;
  reference_url?: string;
  status: 'published' | 'hidden';
  created_at: string;
  ip_hash?: string;
}

const DOMAIN_REGEX = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;

function normalizeDomain(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0]
    .split('#')[0];
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function normalizeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString().slice(0, 300);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function hashClientIp(req: any): string {
  const fwd = req?.headers?.['x-forwarded-for'];
  const rawIp = Array.isArray(fwd)
    ? String(fwd[0] || '')
    : String(fwd || req?.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const salt = process.env.ADMIN_TOKEN_SECRET || 'webpulse-notes-salt';
  return crypto.createHash('sha256').update(`${salt}:${rawIp}`).digest('hex').slice(0, 24);
}

async function verifyTurnstileToken(token: unknown, remoteIp: string): Promise<boolean> {
  const secret = (process.env.TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) {
    // Turnstile not configured on server; allow free notes to proceed
    return true;
  }
  const cleanToken = typeof token === 'string' ? token.trim() : '';
  if (!cleanToken) return false;

  try {
    const body = new URLSearchParams({
      secret,
      response: cleanToken,
      ...(remoteIp && remoteIp !== 'unknown' ? { remoteip: remoteIp } : {}),
    });
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!resp.ok) return false;
    const data: any = await resp.json().catch(() => null);
    return Boolean(data?.success);
  } catch {
    return false;
  }
}

let indexEnsured = false;

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const db = await getDb();
  if (!db) {
    if (req.method === 'GET') {
      return res.status(200).json({ ok: true, notes: [], degraded: true });
    }
    return res.status(503).json({ ok: false, error: 'Database storage is temporarily unavailable.' });
  }

  const collection = db.collection<DomainNoteDoc>('domain_notes');
  if (!indexEnsured) {
    indexEnsured = true;
    collection.createIndex({ domain: 1, status: 1, created_at: -1 }).catch(() => {
      indexEnsured = false;
    });
  }

  if (req.method === 'GET') {
    const domain = normalizeDomain(req.query?.domain);
    if (!domain || !DOMAIN_REGEX.test(domain)) {
      return res.status(400).json({ ok: false, error: 'Valid domain query parameter is required.' });
    }

    try {
      const docs = await collection
        .find({ domain, status: 'published' }, { projection: { ip_hash: 0 } })
        .sort({ created_at: -1 })
        .limit(50)
        .toArray();

      const notes = docs.map((d) => ({
        id: String(d._id ?? ''),
        domain: d.domain,
        author: d.author || 'Anonymous Researcher',
        body: d.body,
        reference_url: d.reference_url,
        created_at: d.created_at,
      }));

      return res.status(200).json({ ok: true, domain, notes });
    } catch {
      return res.status(200).json({ ok: true, domain, notes: [], degraded: true });
    }
  }

  if (req.method === 'POST') {
    const payload = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {});

    // Honeypot trap: if hidden field is filled, treat as bot/spam
    if (typeof payload._website === 'string' && payload._website.trim().length > 0) {
      return res.status(200).json({ ok: true, ignored: true });
    }

    // Timing check when client reports elapsed ms
    if (typeof payload.form_elapsed_ms === 'number' && Number.isFinite(payload.form_elapsed_ms)) {
      if (payload.form_elapsed_ms >= 0 && payload.form_elapsed_ms < 800) {
        return res.status(429).json({
          ok: false,
          error: 'Submission was too fast. Please take a moment before submitting your note.',
        });
      }
    }

    const domain = normalizeDomain(payload.domain);
    if (!domain || !DOMAIN_REGEX.test(domain)) {
      return res.status(400).json({ ok: false, error: 'Please provide a valid domain name.' });
    }

    const body = sanitizeText(payload.body, 1000);
    if (body.length < 10) {
      return res.status(400).json({ ok: false, error: 'Field note must be at least 10 characters long.' });
    }

    const author = sanitizeText(payload.author, 60) || 'Anonymous Researcher';
    const reference_url = normalizeHttpUrl(payload.reference_url);
    if (payload.reference_url && String(payload.reference_url).trim() && !reference_url) {
      return res.status(400).json({ ok: false, error: 'Reference URL must start with http:// or https://.' });
    }

    const fwd = req?.headers?.['x-forwarded-for'];
    const rawIp = Array.isArray(fwd)
      ? String(fwd[0] || '')
      : String(fwd || req?.socket?.remoteAddress || 'unknown').split(',')[0].trim();

    const turnstileOk = await verifyTurnstileToken(payload.turnstile_token, rawIp);
    if (!turnstileOk) {
      return res.status(400).json({
        ok: false,
        error: 'Security verification failed. Please complete the Cloudflare challenge and try again.',
      });
    }

    const ipHash = hashClientIp(req);
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();

    try {
      const recentCount = await collection.countDocuments({
        domain,
        ip_hash: ipHash,
        created_at: { $gte: tenMinutesAgo },
      });

      if (recentCount >= 3) {
        return res.status(429).json({
          ok: false,
          error: 'Rate limit reached. Please wait a few minutes before posting another note on this domain.',
        });
      }

      const doc: DomainNoteDoc = {
        domain,
        author,
        body,
        ...(reference_url ? { reference_url } : {}),
        status: 'published',
        created_at: new Date().toISOString(),
        ip_hash: ipHash,
      };

      const inserted = await collection.insertOne(doc);

      return res.status(201).json({
        ok: true,
        note: {
          id: String(inserted.insertedId),
          domain: doc.domain,
          author: doc.author,
          body: doc.body,
          reference_url: doc.reference_url,
          created_at: doc.created_at,
        },
      });
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to save field note. Please try again.' });
    }
  }

  res.setHeader('Allow', 'GET, POST, OPTIONS');
  return res.status(405).json({ ok: false, error: 'Method not allowed' });
}
