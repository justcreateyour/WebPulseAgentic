/**
 * api/living-narrative.ts
 * Phase 4c: Lazy-generated narrative for ALIVE domains.
 * Uses the Gemini free tier (gemma-4-26b-a4b-it) directly — reliable tier-3.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { GoogleGenAI } from '@google/genai';
import { getDb } from '../lib/mongodb.ts';
import type { GhostRecordV2 } from '../lib/persist.ts';

const GENAI_MODEL = 'gemma-4-26b-a4b-it';
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 60_000;
const MAX_REQ = 3; // 3/min per IP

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

export default async function handler(req: any, res: any) {
  const sendJson = (status: number, data: any) => {
    if (res.status) res.status(status).json(data);
    else { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data)); }
  };

  if (req.method !== 'POST') return sendJson(405, { error: 'Method Not Allowed' });

  const ip = (req.headers?.['x-forwarded-for'] as string)?.split(',')[0]?.trim() || 'unknown';
  if (!checkRateLimit(ip)) return sendJson(429, { error: 'The ether is turbulent. Rate limited.' });

  let body = req.body;
  if (!body && typeof req.on === 'function') {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      body = JSON.parse(Buffer.concat(chunks).toString('utf-8'));
    } catch { return sendJson(400, { error: 'Malformed JSON' }); }
  }

  const domain = String(body?.domain || '').trim().toLowerCase().replace(/^www\./, '');
  const footprint = body?.footprint;
  if (!domain || !footprint) return sendJson(400, { error: 'missing domain or footprint' });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return sendJson(503, { error: 'GEMINI_API_KEY not configured' });

  const prompt = `You are the voice of a website that is STILL ALIVE. Speak directly to the human who pinged you ("you").
Length: 130-180 words. Tone: tired but active, self-aware, slightly ironic.
You MUST mention: your live DNS status, your registrar, and one physical hardware relic (server fans, blinking LEDs, humming routers).
End with a sharp joke about how mortals are obsessed with the dead while the living are ignored.
Do NOT pretend to be a ghost. You are alive and breathing.
Footprint data: ${JSON.stringify({ dns: footprint.dns, whois: footprint.whois, ping: footprint.ping }, null, 2)}`;

  try {
    const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: 25000 } });
    const r = await ai.models.generateContent({
      model: GENAI_MODEL,
      contents: prompt,
      config: { thinkingConfig: { thinkingLevel: 'MINIMAL' as any } },
    });

    const narrative = r?.text || '';
    if (!narrative) throw new Error('Empty response');

    const db = await getDb();
    if (db) {
      await db.collection<GhostRecordV2>('ghost_profiles_v2').updateOne(
        { _id: domain },
        { $set: { 'artifacts.living_narrative': narrative } },
        { upsert: true }
      );
      console.log('[living-narrative] saved to db for ' + domain);
    }

    return sendJson(200, { ok: true, narrative, model: GENAI_MODEL });
  } catch (err: any) {
    console.error('[living-narrative] error:', err?.message);
    return sendJson(500, { error: 'narrative_generation_failed', detail: err?.message });
  }
}
