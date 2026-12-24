/**
 * ┌───────────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                         │
 * │  ──────────────────────────────────────────────────────────────────────── │
 * │  File      : api/recon.ts                                                 │
 * │  Purpose   : DNS + WHOIS + Wayback + Wikipedia reconnaissance with Refuse │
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

export const maxDuration = 30;

import type { IncomingMessage, ServerResponse } from 'node:http';
import * as dns from 'node:dns/promises';
import * as net from 'node:net';
import * as Sentry from '@sentry/node';
import { findGhost, saveGhostRecordV2, touchGhostSearch } from '../lib/persist.ts';
import { logGateDecision } from '../lib/tigerdata.ts';
import { resolveWikipedia, extractPivotHint, fetchWikipediaClosureDetails } from '../lib/wikipedia.ts';
import type { WikiPivotHint, WikiClosureSignal } from '../lib/wikipedia.ts';
import { runRealityCheck } from '../lib/reality-check.ts';
import type { RealityCheckResult } from '../lib/reality-check.ts';
import {
  DIEGETIC_MESSAGES,
  diegeticFor,
  logParanormalTelemetry,
} from '../src/sentry/diegetic.ts';

const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 20;

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const record = rateLimitMap.get(ip);
  if (!record || now > record.resetAt) {
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (record.count >= MAX_REQUESTS_PER_WINDOW) return false;
  record.count += 1;
  return true;
}

// ── FAIL-SAFE WRAPPER: race a promise against a timeout ──
function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

// ── DNS resolution with hard timeout ──
async function resolveDns(domain: string): Promise<{ resolved: boolean; addresses: string[]; error: string | null }> {
  try {
    const result = await withTimeout(
      dns.resolve4(domain).catch(() => dns.resolve6(domain)),
      3500,
      [] as string[],
    );
    if (Array.isArray(result) && result.length > 0) {
      return { resolved: true, addresses: result, error: null };
    }
    return { resolved: false, addresses: [], error: 'NO_A_RECORD' };
  } catch (e: any) {
    return { resolved: false, addresses: [], error: e?.code || 'DNS_FAIL' };
  }
}

// ── Ping with timeout ──
async function probePing(domain: string, timeoutMs = 3000): Promise<{ alive: boolean; latencyMs: number | null; errorCode: string | null }> {
  const start = Date.now();
  try {
    const socket = new net.Socket();
    return await new Promise((resolve) => {
      const timer = setTimeout(() => {
        socket.destroy();
        resolve({ alive: false, latencyMs: null, errorCode: 'TIMEOUT' });
      }, timeoutMs);
      socket.connect(443, domain, () => {
        clearTimeout(timer);
        const latency = Date.now() - start;
        socket.destroy();
        resolve({ alive: true, latencyMs: latency, errorCode: null });
      });
      socket.on('error', (err: any) => {
        clearTimeout(timer);
        socket.destroy();
        resolve({ alive: false, latencyMs: null, errorCode: err?.code || 'CONN_REFUSED' });
      });
    });
  } catch {
    return { alive: false, latencyMs: null, errorCode: 'PROBE_FAIL' };
  }
}

// ── WHOIS / RDAP with multi-registry + provider fallback ──
async function parseRdapPayload(res: Response): Promise<{
  registrar?: string;
  creationDate?: string;
  expirationDate?: string;
}> {
  const data: any = await res.json();
  const events: any[] = Array.isArray(data?.events) ? data.events : [];
  const findEvent = (action: string) => {
    const raw = events.find((e) => e?.eventAction === action)?.eventDate;
    return typeof raw === "string" && raw.length >= 4 ? raw.slice(0, 10) : undefined;
  };
  const entities: any[] = Array.isArray(data?.entities) ? data.entities : [];
  const regEntity = entities.find((e) => Array.isArray(e?.roles) && e.roles.includes("registrar"));
  const vcard: any[] = Array.isArray(regEntity?.vcardArray?.[1]) ? regEntity.vcardArray[1] : [];
  const fnEntry = vcard.find((v) => Array.isArray(v) && v[0] === "fn");
  const registrar = typeof fnEntry?.[3] === "string" && fnEntry[3].trim() ? fnEntry[3].trim() : undefined;
  return {
    registrar,
    creationDate: findEvent("registration"),
    expirationDate: findEvent("expiration"),
  };
}

async function fetchWhois(domain: string, timeoutMs = 4000): Promise<{
  status: string;
  registrar?: string;
  creationDate?: string;
  expirationDate?: string;
  rawSnippet?: string;
}> {
  const lower = domain.trim().toLowerCase();
  const endpoints: Array<{ label: string; url: string }> = [
    { label: "rdap.org", url: `https://rdap.org/domain/${encodeURIComponent(lower)}` },
  ];
  if (lower.endsWith(".id")) {
    endpoints.push({ label: "rdap.id", url: `https://rdap.pandi.id/rdap/domain/${encodeURIComponent(lower)}` });
  } else if (lower.endsWith(".com") || lower.endsWith(".net")) {
    endpoints.push({ label: "verisign-rdap", url: `https://rdap.verisign.com/com/v1/domain/${encodeURIComponent(lower)}` });
  }

  let saw404 = false;
  let lastError = "RDAP timeout/network";

  for (const ep of endpoints) {
    try {
      const res = await fetch(ep.url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: "application/rdap+json, application/json" },
      });
      if (res.ok) {
        const parsed = await parseRdapPayload(res);
        return {
          status: "active",
          ...parsed,
          rawSnippet: ep.label,
        };
      }
      if (res.status === 404) {
        saw404 = true;
      } else {
        lastError = `${ep.label} HTTP ${res.status}`;
      }
    } catch (err: any) {
      lastError = err?.name === "TimeoutError" ? `${ep.label} timeout` : `${ep.label} network`;
    }
  }

  const ip2whoisKey = process.env.IP2WHOIS_API_KEY;
  if (ip2whoisKey) {
    try {
      const res = await fetch(
        `https://api.ip2whois.com/v2?key=${encodeURIComponent(ip2whoisKey)}&domain=${encodeURIComponent(lower)}`,
        { signal: AbortSignal.timeout(timeoutMs) }
      );
      if (res.ok) {
        const data: any = await res.json();
        if (data && !data.error) {
          return {
            status: "active",
            registrar: data.registrar?.name || undefined,
            creationDate: typeof data.create_date === "string" ? data.create_date.slice(0, 10) : undefined,
            expirationDate: typeof data.expire_date === "string" ? data.expire_date.slice(0, 10) : undefined,
            rawSnippet: "ip2whois",
          };
        }
      }
    } catch {}
  }

  if (saw404) return { status: "not_found", rawSnippet: "RDAP 404" };
  return { status: "error", rawSnippet: lastError };
}

// ── Wayback CDX with timeout ──
// ── Wayback CDX with timeout + Availability fallback + error differentiation ──
type WaybackResult = {
  distinctVersions?: number;
  hasSnapshot: boolean;
  closestTimestamp?: string;
  error?: 'NETWORK' | 'NOT_ARCHIVED' | null;
};

async function fetchWayback(domain: string, timeoutMs = 3000): Promise<WaybackResult> {
  let cdxError: 'NETWORK' | 'NOT_ARCHIVED' | null = null;

  try {
    const res = await fetch(
      `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(domain)}&output=json&filter=statuscode:200&collapse=digest&limit=1000`,
      { signal: AbortSignal.timeout(timeoutMs) },
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 1 && Array.isArray(data[1])) {
        const closest = data[data.length - 1][1];
          return { hasSnapshot: true, closestTimestamp: String(closest), distinctVersions: data.length - 1, error: null };
      }
      cdxError = 'NOT_ARCHIVED';
    } else {
      cdxError = 'NETWORK';
    }
  } catch {
    cdxError = 'NETWORK';
  }

  try {
    const res = await fetch(
      `https://archive.org/wayback/available?url=${encodeURIComponent(domain)}`,
      { signal: AbortSignal.timeout(2500) },
    );
    if (res.ok) {
      const data = await res.json();
      const snap = data?.archived_snapshots?.closest;
      if (snap && snap.available && snap.timestamp) {
        return { hasSnapshot: true, closestTimestamp: String(snap.timestamp), error: null };
      }
      return { hasSnapshot: false, error: 'NOT_ARCHIVED' };
    }
  } catch {
    // Availability also failed
  }

  return { hasSnapshot: false, error: cdxError ?? 'NETWORK' };
}

// ── Wikipedia death year + explicit closure check (with timeout) ──
async function fetchLastAliveSnapshot(
  domain: string,
  timeoutMs = 4000
): Promise<{ extract: string; title: string; ts?: string; closure?: WikiClosureSignal | null } | undefined> {
  try {
    const wiki = await resolveWikipedia(domain, { timeoutMs: Math.min(timeoutMs, 3200) });
    if (!wiki.ok) return undefined;
    const extract = wiki.extract;
    const closure = await fetchWikipediaClosureDetails(wiki.title, extract, { timeoutMs: 2200 }).catch(() => null);

    const headers = { 'User-Agent': 'WebPulseRecon/1.0' };
    const patterns = [
      /(?:shut down|closed|ceased operations|discontinued).*?(19\d{2}|20\d{2})/i,
      /(?:closed|shut down|ceased|discontinued|went offline|terminated|ended|defunct)[\s\S]{0,60}?\b(19\d\d|20\d\d)\b/i,
      /\b(19\d\d|20\d\d)\b[\s\S]{0,60}?(?:closed|shut down|ceased|discontinued)/i,
    ];
    let deathYear: number | undefined = closure?.year;
    if (!deathYear) {
      for (const pat of patterns) {
        const m = extract.match(pat);
        if (m) { deathYear = parseInt(m[1], 10); break; }
      }
    }
    if (!deathYear) {
      const eraMatch = extract.match(/\b(19\d\d|20\d\d)\s*[\u2013-]\s*(19\d\d|20\d\d)\b/);
      if (eraMatch) deathYear = parseInt(eraMatch[2], 10);
    }
    if (!deathYear) return { extract, title: wiki.title, closure };

    try {
      const cdxRes = await fetch(
        'https://web.archive.org/cdx/search/cdx?url=' + encodeURIComponent(domain) + '&output=json&to=' + deathYear + '1231&filter=statuscode:200&limit=-1',
        { signal: AbortSignal.timeout(Math.min(timeoutMs, 2500)), headers }
      );
      if (cdxRes.ok) {
        const cdxData = await cdxRes.json();
        if (Array.isArray(cdxData) && cdxData.length > 1 && Array.isArray(cdxData[1]) && cdxData[1][1]) {
          return { ts: String(cdxData[1][1]), title: wiki.title, extract, closure };
        }
      }
    } catch {}
    return { extract, title: wiki.title, closure };
  } catch {}
  return undefined;
}

// ── MAIN HANDLER ──

// ── Accurate Life/Death Detection ──
// ── Parking page detection (v4 — DNS NS fingerprint + fetch regex hybrid) ──
// Feature flag: PARKING_DETECTION=false disables. PARKING_DEBUG=true logs.
// Strategy: DNS nameserver check FIRST (deterministic, no HTTP), then fetch+regex.
// Sources: domainlab.app, lonkero_scanner BaselineDetector, crw-mcp looks_like_parked_domain.

const PARKING_NAMESERVERS = [
  'parkingcrew.net',     // ParkingCrew / Team Internet AG
  'sedoparking.com',     // Sedo
  'sedo.com',            // Sedo
  'afternic.com',        // Afternic (GoDaddy)
  'cashparking.com',     // GoDaddy CashParking
  'bodis.com',           // Bodis
  'dan.com',             // Dan.com
  'namebrightdns.com',   // NameBright
  'dns-parking.com',      // Hostinger parking NS (5.1M domains)
  'edoms.biz',           // Spaceship parking (contact-us-at, domain-may-be-for-sale-at)
  'parkingpage.namecheap.com', // Namecheap parking alias
  'namebright.com',      // NameBright
  'above.com',           // Above.com (Trellian)
  'abovedomains.com',    // Above.com/Trellian current NS (letitbit, boomp3)
  'trellian.net',        // Trellian group alternate NS
  'trellian.com',        // Trellian
  'parklogic.com',       // ParkLogic
  'domainsponsor.com',   // DomainSponsor
  'skenzo.com',          // Skenzo
  'rookmedia.net',       // Rook Media
  'ztomy.com',           // ZTomy
  'hugedomains.com',     // HugeDomains
  'smartname.com',       // SmartName
  'premiumdoms.io',      // PremiumDoms for-sale NS
  'atom.com',            // Atom marketplace NS
  'atomregistrar.com',    // Atom registrar lander NS
  'spaceship.net',        // Spaceship launch/lander NS
  'parity.domains',      // Parity lander NS
];

async function detectParkingNameservers(domain: string, debug = false): Promise<boolean> {
  try {
    const ns = await dns.resolveNs(domain);
    if (debug) console.log(`[parking] ${domain} → NS=${ns.join(',')}`);
    for (const server of ns) {
      const lower = server.toLowerCase();
      for (const pat of PARKING_NAMESERVERS) {
        if (lower === pat || lower.endsWith('.' + pat)) {
          if (debug) console.log(`[parking] ${domain} → NS MATCH: ${server} ↔ ${pat}`);
          return true;
        }
      }
    }
    return false;
  } catch (e: any) {
    if (debug) console.log(`[parking] ${domain} → NS lookup failed: ${e?.message || e}`);
    return false;
  }
}

const PARKING_PATTERNS = [
  // "this domain (name) may/might/is be (is) for sale/available"
  /\bthis domain(?: name)?\b[\s\S]{0,40}?\b(?:is|may be|might be|is now|has been)\b[\s\S]{0,25}?\b(?:for sale|available|for purchase|up for auction)\b/i,
  // "buy this domain"
  /\bbuy this domain(?: name)?\b/i,
  // "registered but parked" / "this domain is parked"
  /\bregistered but parked\b/i,
  /\b(?:this domain(?: name)?|the domain|domain)\b[\s\S]{0,25}?\b(?:is|has been|is now|currently)?\s*parked\b/i,
  // "make an offer on this/the domain" / "inquire about this/the domain"
  /\bmake an offer on (?:this|the) domain\b/i,
  /\binquire about (?:this|the) domain\b/i,
  // "ready for development"
  /\bready for development\b/i,
  // "parked free" / "parked courtesy" / "domain parking"
  /\bparked (?:free|courtesy|by|domain)\b/i,
  /\bdomain parking\b/i,
  // "this domain is available"
  /\bthis domain(?: name)? is available\b/i,
  // Explicit domain-for-sale, expired & marketplace lander patterns
  /\bdomain name for sale\b/i,
  /\b(?:[a-z0-9-]+(?:\.[a-z0-9-]+)+)\s+(?:is|are)\s+for\s+sale\b/i,
  /\bpremium domain\b[\s\S]{0,60}?\b(?:for sale|available for purchase|listed for sale|escrow|lease-to-own)\b/i,
  /\bdomain registration has expired\b/i,
  // Provider-specific markers
  /\b(?:sedoparking|above\.com|afternic|hugedomains|dan\.com|bodis|parkingcrew|namebright|trellian|parklogic|domainsponsor|skenzo|ztomy|domainlanders\.com|atom\.com|spaceship\.com)\b/i,
];

async function detectParkingPage(domain: string, timeoutMs = 5000): Promise<boolean> {
  if (process.env.PARKING_DETECTION === 'false') return false;
  const DEBUG = process.env.PARKING_DEBUG === 'true';

  // ── FAST PATH: DNS nameserver fingerprint (no HTTP, deterministic) ──
  const nsParked = await detectParkingNameservers(domain, DEBUG);
  // Treat NS match as hint verified against live HTTP content below

  // ── SLOW PATH: fetch live page + regex (covers providers with generic NS) ──
  try {
    const res = await fetch(`https://${domain}`, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    if (DEBUG) console.log(`[parking] ${domain} → HTTP ${res.status}, finalUrl=${res.url}`);
      let finalHost = '';
      try { finalHost = new URL(res.url).hostname.toLowerCase(); } catch {}
      const landerHosts = ['domainlanders.com', 'atom.com', 'sedoparking.com', 'afternic.com', 'hugedomains.com', 'dan.com', 'bodis.com', 'parkingcrew.net'];
      const redirectedToLander = !!finalHost && landerHosts.some((h) => finalHost === h || finalHost.endsWith('.' + h));
      if (redirectedToLander) {
        if (DEBUG) console.log(`[parking] ${domain} → redirected to lander host ${finalHost}`);
        return true;
      }
      if (!res.ok) return false;

    // ── GoDaddy Domain Parking Service: Server header starts with "DPS/" ──
    const serverHeader = res.headers.get('server') || '';
    if (/^DPS\//i.test(serverHeader)) {
      if (DEBUG) console.log(`[parking] ${domain} → SERVER header DPS: ${serverHeader}`);
      return true;
    }

    const html = await res.text();

    // Check title + meta description separately — parking pages often put phrase there
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const metaMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
    const headText = [titleMatch?.[1] || '', metaMatch?.[1] || ''].join(' ');
    for (const pat of PARKING_PATTERNS) {
      if (pat.test(headText)) {
        if (DEBUG) console.log(`[parking] ${domain} → HEAD MATCH: ${pat}`);
        return true;
      }
    }

    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (DEBUG) console.log(`[parking] ${domain} → textLen=${text.length}, preview=${text.slice(0, 120)}`);

    for (const pat of PARKING_PATTERNS) {
      if (pat.test(text)) {
        if (DEBUG) console.log(`[parking] ${domain} → BODY MATCH: ${pat}`);
        return true;
      }
    }

    if (DEBUG) console.log(`[parking] ${domain} → no match, treating as alive`);
    if (nsParked && text.length < 250) {
        if (DEBUG) console.log(`[parking] ${domain} -> NS matched + thin page (${text.length} chars), treating as parked`);
        return true;
      }
      if (DEBUG) console.log(`[parking] ${domain} -> no content parking match (nsParked=${nsParked}), treating as alive`);
      return false;
  } catch (e: any) {
    if (DEBUG) console.log(`[parking] ${domain} → fetch ERROR: ${e?.message || e}`);
    return nsParked;
  }
}



async function probeHttp(domain: string, timeoutMs = 4500): Promise<{ alive: boolean; isParked: boolean; redirected: boolean }> {
  const protocols = ['https', 'http'] as const;
  for (const proto of protocols) {
    try {
      const res = await fetch(`${proto}://${domain}/`, {
        method: 'GET',
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'follow'
      });
      const server = (res.headers.get('server') || '').toLowerCase();
      const xSiteId = res.headers.get('x-siteid');
      const setCookie = (res.headers.get('set-cookie') || '').toLowerCase();
      const isParked = server.includes('dps/') || !!xSiteId || setCookie.includes('dps_site_id') || server.includes('parking/');
      const activeResponse = res.ok || (res.status >= 200 && res.status < 500);
      if (activeResponse || isParked) {
        return { alive: activeResponse && !isParked, isParked, redirected: res.redirected || proto === 'http' };
      }
    } catch {
      // Try next protocol fallback
    }
  }
  return { alive: false, isParked: false, redirected: false };
}

async function determineLifeStatus(
  domain: string,
  lastAliveTimestamp: string | undefined,
  wayback: { hasSnapshot: boolean; closestTimestamp?: string; distinctVersions?: number; error?: 'NETWORK' | 'NOT_ARCHIVED' | null },
  dnsResolved: boolean = false,
  httpAlive: boolean = false,
  httpParked: boolean = false,
  httpRedirected: boolean = false,
  wikiPivotHint: WikiPivotHint | null = null,
  wikiClosure: WikiClosureSignal | null = null,
): Promise<{
  status: 'alive' | 'deceased' | 'unknown';
  serviceType: ServiceType;
  reason: string;
  realityCheck?: RealityCheckResult | null;
}> {
  // Helper: Final Reality Check gate before declaring any domain "alive"
  const verifyCandidateAlive = async (baseReason: string): Promise<{
    status: 'alive' | 'deceased' | 'unknown';
    serviceType: ServiceType;
    reason: string;
    realityCheck: RealityCheckResult;
  }> => {
    const rc = await runRealityCheck(domain, { timeoutMs: 3500, maxBytes: 65_536 });
    if (rc.outcome === 'tombstone_closed') {
      return {
        status: 'deceased',
        serviceType: 'artifact',
        reason: `Reality Check detected closure notice on HTTP ${rc.httpStatus ?? 200}: "${rc.title || rc.bodySnippet?.slice(0, 100) || rc.matchedSignals.join(', ')}".`,
        realityCheck: rc,
      };
    }
    if (rc.outcome === 'waf_blocked') {
      return {
        status: 'unknown',
        serviceType: 'unknown',
        reason: `Live verification blocked by WAF/bot challenge (HTTP ${rc.httpStatus ?? 'blocked'}; ${rc.matchedSignals.join(', ')}). Refusing to guess.`,
        realityCheck: rc,
      };
    }
    if (rc.outcome === 'unreachable' || rc.outcome === 'inconclusive') {
      return {
        status: 'unknown',
        serviceType: 'unknown',
        reason: `Reality Check could not verify live service (${rc.outcome}${rc.httpStatus ? ` HTTP ${rc.httpStatus}` : ''}${rc.error ? `: ${rc.error}` : ''}).`,
        realityCheck: rc,
      };
    }
    return { status: 'alive', serviceType: 'alive', reason: baseReason, realityCheck: rc };
  };

  // 1. Parking check (Highest priority)
  const isParked = httpParked || (dnsResolved && (await detectParkingPage(domain)));
  if (isParked) {
    return { status: 'deceased', serviceType: 'parked', reason: 'Live domain is a parking page. The original service is dead.' };
  }

  // 1.5. Wiki pivot/revival hint promotion (when wiki confirms closure/transition)
  if ((lastAliveTimestamp || wikiClosure?.closed) && wikiPivotHint) {
    return {
      status: 'deceased',
      serviceType: (wikiPivotHint.type === 'revived' ? 'revived' : 'pivoted') as ServiceType,
      reason: `Wikipedia indicates ${wikiPivotHint.type}: "${wikiPivotHint.evidence}". Original service shut down.`,
    };
  }

  // 2. Wikipedia confirmed closure — weighted above bare HTTP 200
  if (lastAliveTimestamp || wikiClosure?.closed) {
    const closureEvidence = wikiClosure?.evidence ? ` (${wikiClosure.evidence})` : '';
    if (dnsResolved || httpAlive) {
      const rc = await runRealityCheck(domain, { timeoutMs: 3500, maxBytes: 65_536 });
      if (rc.outcome === 'tombstone_closed') {
        return {
          status: 'deceased',
          serviceType: 'artifact',
          reason: `Wikipedia${closureEvidence} and live Reality Check (${rc.matchedSignals.join(', ')}) confirm the service closed.`,
          realityCheck: rc,
        };
      }
      if (rc.outcome === 'waf_blocked') {
        return {
          status: 'unknown',
          serviceType: 'unknown',
          reason: `Wikipedia indicates closure${closureEvidence}, but live fetch hit WAF/challenge (HTTP ${rc.httpStatus ?? 'blocked'}). Refusing to guess.`,
          realityCheck: rc,
        };
      }
      if (rc.outcome === 'live_verified' && rc.bodyTextLength >= 400 && !wayback.hasSnapshot) {
        return {
          status: 'unknown',
          serviceType: 'unknown',
          reason: `Conflicting signals: Wikipedia reports closure${closureEvidence}, while live host returns active content (HTTP ${rc.httpStatus}) with no Wayback record.`,
          realityCheck: rc,
        };
      }
      if (rc.outcome === 'live_verified' && rc.bodyTextLength >= 400) {
        return {
          status: 'unknown',
          serviceType: 'unknown',
          reason: `Conflicting signals: Wikipedia reports closure${closureEvidence}, while live host serves active content (HTTP ${rc.httpStatus}).`,
          realityCheck: rc,
        };
      }
      return {
        status: 'deceased',
        serviceType: 'artifact',
        reason: `Wikipedia confirms service closure${closureEvidence}, outweighing minimal/inactive HTTP response.`,
        realityCheck: rc,
      };
    }
    return { status: 'deceased', serviceType: 'artifact', reason: `Wikipedia confirms the service shut down${closureEvidence}.` };
  }

  // 3. No Wayback snapshot
  if (!wayback.hasSnapshot || !wayback.closestTimestamp) {
    if (wayback.error === 'NETWORK') {
      return { status: 'unknown', serviceType: 'unknown', reason: 'Wayback unreachable (network error). Refusing to guess.' };
    }
    if (dnsResolved) {
      if (httpAlive) {
        return await verifyCandidateAlive('Domain resolves and passed live Reality Check (no Wayback snapshot yet).');
      }
      return { status: 'unknown', serviceType: 'unknown', reason: 'Domain resolves but has no Wayback history and no verified active HTTP content.' };
    }
    return { status: 'deceased', serviceType: 'artifact', reason: 'No archived snapshot found and domain does not resolve.' };
  }

  // 4. Check snapshot age
  const year = parseInt(wayback.closestTimestamp.slice(0, 4), 10);
  const currentYear = new Date().getFullYear();
  const versionsStr = wayback.distinctVersions !== undefined ? ` (${wayback.distinctVersions} content changes)` : '';

  if (year >= currentYear - 2) {
    return await verifyCandidateAlive('Recent archival activity + verified live index response' + versionsStr + '.');
  }

  // 5. Old snapshot + live domain → Reality Check Gate
  if (httpAlive) {
    const baseMsg = httpRedirected
      ? `Live domain passed Reality Check with redirect (archive snapshot ${year}).`
      : `Live domain passed Reality Check (archive snapshot ${year}).`;
    return await verifyCandidateAlive(baseMsg);
  }

  if ((dnsResolved || httpAlive) && !httpParked && !wikiPivotHint && !lastAliveTimestamp) {
    return {
      status: 'unknown',
      serviceType: 'unknown',
      reason: 'Domain resolves with no verified closure, parking, or live index confirmation; returning inconclusive.',
    };
  }

  return { status: 'unknown', serviceType: 'unknown', reason: 'Archived snapshot found, but live site is unreachable. Cannot verify status.' };
}

// ── Failsafe: Known dead domains (bypass Wikipedia timeout) ──
// NOTE (Phase 0.1): A domain may appear in BOTH KNOWN_DEAD_DOMAINS and
// KNOWN_PIVOTED_SERVICES. This is intentional design, not a bug. The dead
// registry records the year the ORIGINAL service died and acts as a probe-
// skip fallback. The pivoted registry records what the domain does NOW and
// overrides the final classification. 28 domains overlap this way.
export const KNOWN_DEAD_DOMAINS: Record<string, number> = {
  'vine.co': 2017, 'geocities.com': 2009, 'friendster.com': 2015, 'myspace.com': 2011,
  'pets.com': 2000, 'clubpenguin.com': 2017, 'megaupload.com': 2012,
  'grooveshark.com': 2015, 'sixdegrees.com': 2001, 'boo.com': 2000,
  'pseudo.com': 2000, 'kozmo.com': 2001, 'altavista.com': 2013, 'mp3.com': 2003, 'audiogalaxy.com': 2002, 'xoom.com': 2000, 'suck.com': 2001,
  'webvan.com': 2001, 'etoys.com': 2001, 'flooz.com': 2001, 'govworks.com': 2001, 'kibu.com': 2000, 'broadcast.com': 2002, 'excite.com': 2002, 'cdnow.com': 2003, 'compuserve.com': 2009, 'prodigy.com': 2001, 'netscape.com': 2008, 'ask.com': 2026, 'askjeeves.com': 2026, 'orkut.com': 2014, 'plus.google.com': 2019, 'aim.com': 2017, 'icq.com': 2024, 'bebo.com': 2022, 'multiply.com': 2013, 'path.com': 2018, 'stumbleupon.com': 2018, 'friendfeed.com': 2015, 'posterous.com': 2013, 'meerkat.com': 2016, 'bolt.com': 2008, 'napster.com': 2001, 'limewire.com': 2010,
  'mvp.com': 2000, 'go.com': 2001, 'garden.com': 2001, 'living.com': 2000, 'furniture.com': 2001, 'omegle.com': 2023, 'periscope.com': 2021, 'meebo.com': 2012, 'friendsreunited.com': 2016, 'pownce.com': 2008, 'jaiku.com': 2012, 'dodgeball.com': 2009, 'brightkite.com': 2011, 'yikyak.com': 2017, 'lala.com': 2010, 'imeem.com': 2009, 'playlist.com': 2010, 'muxtape.com': 2008, 'rapidshare.com': 2015, 'hotfile.com': 2013, 'nupedia.com': 2003, 'jennicam.com': 2004, 'bloglines.com': 2010, 'technorati.com': 2014, 'delicious.com': 2017, 'furl.net': 2009, 'app.net': 2017, 'hotbot.com': 2016, 'kuro5hin.org': 2018,
  'goto.com': 2003,
};

// ── Whitelist untuk domain yang terbukti hidup (Cloudflare block, dll) ──
const KNOWN_ALIVE_DOMAINS = new Set<string>([
  'dev.to',
]);

// ── v2: Service classification (Phase 1a — infrastructure only) ──
// Registry entries require verification. See ARCHITECTURE-v2.md.
// Phase 1a: only verified pivoted entries. Revived registry empty until Phase 1b.
export type ServiceType = 'alive' | 'artifact' | 'pivoted' | 'revived' | 'parked' | 'unknown';

export const KNOWN_PIVOTED_SERVICES: Record<string, { originalService: string; pivotYear: number; newService: string; reason: string }> = {
  'myspace.com': {
    originalService: 'social network',
    pivotYear: 2011,
    newService: 'music portal + news',
    reason: 'Original social network dead 2011, domain now hosts a music portal.',
  },
  'delicious.com': {
    originalService: 'social bookmarking',
    pivotYear: 2017,
    newService: 'AI meal planning & grocery lists',
    reason: 'Bookmarking service shut down by Pinboard in 2017; domain now hosts an unrelated AI kitchen app.',
  },

  // P-B Phase 2 (Audit 10 Ambiguous)
  'go.com': { originalService: 'search engine', pivotYear: 2001, newService: 'Disney portal', reason: 'Original Go Network dead 2001; domain now hosts the Walt Disney Company portal.' },
  'goto.com': { originalService: 'search engine', pivotYear: 2003, newService: 'LogMeIn GoTo tools', reason: 'Original GoTo search dead 2003; domain now hosts LogMeIn remote work tools.' },
  'furniture.com': { originalService: 'e-commerce furniture', pivotYear: 2001, newService: 'active furniture retailer', reason: 'Original dot-com bust 2001; domain now hosts a live furniture retailer.' },
  'garden.com': { originalService: 'e-commerce gardening', pivotYear: 2001, newService: 'active gardening blog/store', reason: 'Original dot-com bust 2001; domain now hosts an active gardening site.' },
  'app.net': { originalService: 'social network', pivotYear: 2017, newService: 'OVC landing pages', reason: 'Original social network dead 2017; domain now hosts OVC reseller landing pages.' },
  'stumbleupon.com': { originalService: 'content discovery', pivotYear: 2018, newService: 'static placeholder', reason: 'Original StumbleUpon shut down 2018; domain now hosts a static placeholder.' },
  'govworks.com': { originalService: 'government portal', pivotYear: 2000, newService: 'passport and visa services', reason: 'Original dot-com bust 2000; domain now hosts a passport/visa service.' },
  'altavista.com': {
    originalService: 'search engine',
    pivotYear: 2013,
    newService: 'Yahoo Search portal',
    reason: 'Original search engine dead 2013; domain redirects to search.yahoo.com.',
  },
  'xoom.com': {
    originalService: 'online bank & remittance',
    pivotYear: 2000,
    newService: 'PayPal money transfer service',
    reason: 'Original dot-com bank dead 2000; domain now Xoom, a PayPal money transfer service.',
  },
  'netscape.com': {
    originalService: 'web browser & portal',
    pivotYear: 2008,
    newService: 'AOL.com redirect',
    reason: 'Original browser/portal dead 2008; domain redirects to aol.com.',
  },
  'aim.com': {
    originalService: 'AOL Instant Messenger',
    pivotYear: 2017,
    newService: 'AOL.com redirect',
    reason: 'AIM shut down 2017; domain redirects to aol.com.',
  },
  'compuserve.com': {
    originalService: 'dial-up online service',
    pivotYear: 2009,
    newService: 'AOL sub-brand home',
    reason: 'Original dial-up service ended 2009; domain now serves AOL-owned CompuServe home.',
  },
  'prodigy.com': {
    originalService: 'dial-up ISP',
    pivotYear: 2001,
    newService: 'Prodigy Math Game',
    reason: 'Original Prodigy ISP dead 2001; domain now hosts Prodigy Education math game.',
  },
  'bolt.com': {
    originalService: 'teen social network',
    pivotYear: 2008,
    newService: 'Bolt.eu ride-share app',
    reason: 'Original teen social network dead 2008; domain now hosts Bolt.eu mobility app.',
  },
  'kibu.com': {
    originalService: 'teen community site',
    pivotYear: 2000,
    newService: 'Kibu IDD compliance platform',
    reason: 'Original teen site dead 2000; domain now hosts Kibu IDD documentation platform.',
  },
  'multiply.com': {
    originalService: 'social commerce network',
    pivotYear: 2013,
    newService: 'System1 adtech',
    reason: 'Original social network dead 2013; domain redirects to system1.com.',
  },
  'napster.com': {
    originalService: 'P2P music sharing',
    pivotYear: 2001,
    newService: 'Napster AI agents',
    reason: 'Original P2P service dead 2001; domain now hosts Napster AI agents product.',
  },
  'limewire.com': {
    originalService: 'P2P file sharing',
    pivotYear: 2010,
    newService: 'LimeWire crypto file upload',
    reason: 'Original P2P service dead 2010; domain now hosts LimeWire crypto file-sharing.',
  },
  'living.com': {
    originalService: 'dot-com home furnishings',
    pivotYear: 2000,
    newService: 'discovery+ streaming',
    reason: 'Original home-goods dot-com dead 2000; domain redirects to discoveryplus.com.',
  },
  'periscope.com': {
    originalService: 'Twitter live video',
    pivotYear: 2021,
    newService: 'Betty creative agency',
    reason: 'Periscope shut down 2021; domain redirects to bettyagency.com.',
  },
  'playlist.com': {
    originalService: 'music streaming',
    pivotYear: 2010,
    newService: 'Playlist (Mindbody/ClassPass)',
    reason: 'Original music site dead 2010; domain now hosts Playlist experiences-economy platform.',
  },
  'plus.google.com': {
    originalService: 'Google+ social network',
    pivotYear: 2019,
    newService: 'Google Workspace blog',
    reason: 'Google+ shut down 2019; subdomain redirects to workspaceupdates.googleblog.com.',
  },
  'path.com': {
    originalService: 'social network',
    pivotYear: 2018,
    newService: 'LinkedIn redirect',
    reason: 'Original Path social network dead 2018; domain redirects to linkedin.com.',
  },
  'icq.com': {
    originalService: 'ICQ instant messaging',
    pivotYear: 2024,
    newService: 'VK Messenger desktop',
    reason: 'ICQ messenger shut down 2024; domain redirects to VK Messenger desktop.',
  },
  'hotbot.com': {
    originalService: 'search engine',
    pivotYear: 2016,
    newService: 'HotBot AI chat',
    reason: 'Original HotBot search dead 2016; domain now hosts HotBot AI chat assistant.',
  },
  'technorati.com': {
    originalService: 'blog search engine',
    pivotYear: 2014,
    newService: 'General news portal',
    reason: 'Original blog search dead 2014; domain now hosts general news/entertainment portal.',
  },
};

// Phase 1a: empty. Populate in Phase 1b AFTER fact-check with sources.
export const KNOWN_REVIVED_SERVICES: Record<string, { relaunchYear: number; relaunchNote: string; reason: string }> = {
  'friendster.com': {
    relaunchYear: 2026,
    relaunchNote: 'Relaunched as iOS-only privacy-focused social app by Friendster Labs (Mike Carson).',
    reason: 'Original social network dead 2015; same-name service relaunched in 2026 under new ownership.',
  },
  'yikyak.com': {
    relaunchYear: 2021,
    relaunchNote: 'Relaunched 2021, joined Sidechat 2023.',
    reason: 'Original anonymous social app dead 2017; relaunched in 2021 under new ownership.',
  },

  // P-B Phase 2 (Audit 10 Ambiguous)
  'sixdegrees.com': { relaunchYear: 2023, relaunchNote: 'Relaunched as a modern social network.', reason: 'Original social network dead 2001; domain hosts a relaunched version.' },
  'orkut.com': { relaunchYear: 2024, relaunchNote: 'Relaunched as privacy-focused social network.', reason: 'Original Orkut dead 2014; domain hosts a relaunched social network.' },
  'pseudo.com': { relaunchYear: 2025, relaunchNote: 'Relaunched as Pseudo Online Network.', reason: 'Original Pseudo dead 2000; domain hosts a relaunched video network.' },
};


export default async function handler(req: any, res: any) {
  const startTime = Date.now();
  try {
    // ── Rate limit ──
    const ip = (req.headers?.['x-forwarded-for'] as string)?.split(',')[0]?.trim() || 'unknown';
    if (!checkRateLimit(ip)) {
      return res.status(429).json({ error: 'rate_limited' });
    }

    // ── Parse domain ──
    let domain = '';
    if (req.body && typeof req.body.domain === 'string') domain = req.body.domain;
    else if (req.query && typeof req.query.domain === 'string') domain = req.query.domain;
    else {
      try { domain = new URL(req.url || '/', 'http://localhost').searchParams.get('domain') || ''; }
      catch { domain = ''; }
    }
    if (!domain) return res.status(400).json({ error: 'missing_domain' });

    const rawDomain = domain.replace(/^www\./, '').trim().toLowerCase();
    if (!rawDomain) return res.status(400).json({ error: 'empty_domain' });
    if (rawDomain.length > 253 || rawDomain.includes('/') || rawDomain.includes('\\') || rawDomain.includes('@') || rawDomain.includes(':') || rawDomain.includes('[') || rawDomain.includes(']')) {
      return res.status(400).json({ error: 'invalid_domain', reason: 'Domain format is invalid.' });
    }
    const isIpv4Literal = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(rawDomain);
    const isBlockedHost = isIpv4Literal || rawDomain === 'localhost' || rawDomain.endsWith('.localhost') || rawDomain.endsWith('.local') || rawDomain.endsWith('.internal') || rawDomain.endsWith('.arpa');
    if (isBlockedHost) {
      return res.status(400).json({ error: 'blocked_target', reason: 'IP addresses and local/internal hosts are not permitted.' });
    }
    const validHostname = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
    if (!validHostname.test(rawDomain)) {
      return res.status(400).json({ error: 'invalid_domain', reason: 'Please provide a valid public domain name.' });
    }

      // ── DB LOOKUP FOR COMPARISON & ADMIN VERIFIED OVERRIDE ──
      const cached = await findGhost(rawDomain);
      console.log(`[recon-db] DB baseline for ${rawDomain}. Found: ${!!cached}, HasFootprint: ${!!cached?.evidence?.raw_footprint}`);


    // ── Run all lookups in parallel with hard timeouts ──
    const [dnsResult, pingResult, whoisResult, waybackResult, httpResult, wikiProbe] = await Promise.all([
      withTimeout(resolveDns(rawDomain), 3500, { resolved: false, addresses: [], error: 'TIMEOUT' }),
      withTimeout(probePing(rawDomain, 3000), 3200, { alive: false, latencyMs: null, errorCode: 'TIMEOUT' }),
      withTimeout(fetchWhois(rawDomain, 4000), 4200, { status: 'error', rawSnippet: 'TIMEOUT' }),
      withTimeout(fetchWayback(rawDomain, 3000), 7000, { hasSnapshot: false, error: 'NETWORK' as const }),
      withTimeout(probeHttp(rawDomain, 3000), 3200, { alive: false, isParked: false, redirected: false }),
      withTimeout(fetchLastAliveSnapshot(rawDomain, 4500), 4700, undefined),
    ]);

    // Derive wiki probes (Step 3-MVP + Phase 3 closure)
    const lastAlive = wikiProbe?.ts;
    const wikiExtract = wikiProbe?.extract;
    const wikiPivotHint = extractPivotHint(wikiExtract);
    const wikiClosure = wikiProbe?.closure ?? null;

    // ── Build response ──
        // ── GATE REFUSE-TO-LIE ──
    // Phase 4a: alive domains return 200 with footprint — no longer a dead-end 422.
    // Rationale: Refuse-to-Lie prohibits guessing, not displaying. Showing
    // "this domain is alive" with real data is more honest than a bare 422.
    if (KNOWN_ALIVE_DOMAINS.has(rawDomain)) {
      const nowIso = new Date().toISOString();
      logGateDecision({ domain: rawDomain, outcome: 'alive', service_type: 'alive', reason: 'Known active service.', latency_ms: Date.now() - startTime }).catch(() => {});
      return res.status(200).json({
        domain: rawDomain,
        target: rawDomain,
        lifeStatus: 'alive',
        serviceType: 'alive',
        serviceReason: 'Domain is actively serving content (manually verified).',
        dns: { resolved: true, addresses: [], error: null },
        ping: { alive: true, latencyMs: null, errorCode: null, diegeticStatus: 'The signal is strong.' },
        whois: { status: 'active' },
        wayback: { hasSnapshot: false, closestTimestamp: undefined, earliestTimestamp: undefined, error: null },
        _savedAt: nowIso,
        timestamp: nowIso,
      });
    }

    const hardcodedDeathYear = KNOWN_DEAD_DOMAINS[rawDomain];
    const baseLifeCheck: {
      status: 'alive' | 'deceased' | 'unknown';
      serviceType: ServiceType;
      reason: string;
      realityCheck?: RealityCheckResult | null;
    } = hardcodedDeathYear
      ? (wikiPivotHint
          ? { status: 'deceased' as const, serviceType: (wikiPivotHint.type === 'revived' ? 'revived' : 'pivoted') as ServiceType, reason: `Known retired domain since ${hardcodedDeathYear}. Wikipedia indicates ${wikiPivotHint.type}: "${wikiPivotHint.evidence}".` }
          : { status: 'deceased' as const, serviceType: 'artifact' as ServiceType, reason: `Known retired domain since ${hardcodedDeathYear}.` })
      : await determineLifeStatus(rawDomain, lastAlive, waybackResult, dnsResult.resolved, httpResult.alive, httpResult.isParked, httpResult.redirected, wikiPivotHint, wikiClosure);

    // v2 overlay — admin-verified / pivoted / revived override base classification
    const adminVerifiedRecord =
      cached?.admin_verification?.verified === true && cached?.verdict
        ? cached
        : null;
    const pivoted = KNOWN_PIVOTED_SERVICES[rawDomain];
    const revived = KNOWN_REVIVED_SERVICES[rawDomain];
    const lifeCheck: {
      status: 'alive' | 'deceased' | 'unknown';
      serviceType: ServiceType;
      reason: string;
      realityCheck?: RealityCheckResult | null;
    } = adminVerifiedRecord
      ? {
          status: adminVerifiedRecord.verdict.life_status,
          serviceType: adminVerifiedRecord.verdict.service_type as ServiceType,
          reason: adminVerifiedRecord.verdict.reason || 'Verified by WebPulse Admin.',
          realityCheck: baseLifeCheck.realityCheck ?? null,
        }
      : pivoted
      ? { status: 'deceased' as const, serviceType: 'pivoted' as ServiceType, reason: pivoted.reason }
      : revived
      ? { status: 'deceased' as const, serviceType: 'revived' as ServiceType, reason: revived.reason }
      : baseLifeCheck;
      if (lifeCheck.status === 'unknown') {
        logParanormalTelemetry(Sentry, `Inconclusive recon for ${rawDomain}: ${lifeCheck.reason}`, {
          system: 'gate',
          errorCode: 'CANNOT_DETERMINE',
          domain: rawDomain,
          details: { reason: lifeCheck.reason, status: lifeCheck.status, realityCheck: lifeCheck.realityCheck ?? null },
        });
        logGateDecision({ domain: rawDomain, outcome: 'unknown', service_type: lifeCheck.serviceType, reason: lifeCheck.reason, latency_ms: Date.now() - startTime }).catch(() => {});
        return res.status(422).json({
          error: 'cannot_determine',
          reason: lifeCheck.reason,
          domain: rawDomain,
          status: 'inconclusive',
          lifeStatus: 'unknown',
          realityCheck: lifeCheck.realityCheck ?? null,
          wikiClosure,
        });
      }

const footprint: any = {
      serviceType: lifeCheck.serviceType,
      serviceReason: lifeCheck.reason,
      lifeStatus: lifeCheck.status,
      domain: rawDomain,
      target: dnsResult.addresses[0] || rawDomain,
      dns: dnsResult,
      ping: {
        ...pingResult,
        diegeticStatus: pingResult.alive ? 'Host reachable.' : 'Host unreachable.',
      },
      http: {
        alive: httpResult.alive,
        status: lifeCheck.realityCheck?.httpStatus ?? null,
      },
      realityCheck: lifeCheck.realityCheck ?? null,
      wikiClosure,
      adminVerified: Boolean(adminVerifiedRecord),
      whois: whoisResult,
      wayback: waybackResult,
    };
    if (wikiPivotHint) {
      footprint.wikiPivotHint = wikiPivotHint;
    }

    if (lastAlive) {
      footprint.wayback.lastAliveTimestamp = lastAlive;
      footprint.wayback.closestTimestamp = lastAlive;
      footprint.wayback.snapshotUrl = `https://web.archive.org/web/${lastAlive}/http://${rawDomain}/`;
    }

    // ── FAILSAFE UI OVERRIDE: hardcoded death year untuk domain mati ──
    if (hardcodedDeathYear && !lastAlive) {
      const ts = `${hardcodedDeathYear}1231000000`;
      footprint.wayback.hasSnapshot = true;
      footprint.wayback.lastAliveTimestamp = ts;
      footprint.wayback.closestTimestamp = ts;
      footprint.wayback.snapshotUrl = `https://web.archive.org/web/${ts}/http://${rawDomain}/`;
    }

    const hasWhoisSignal = Boolean(
      whoisResult &&
      whoisResult.status &&
      !String(whoisResult.status).toLowerCase().includes('not_found') &&
      !String(whoisResult.status).toLowerCase().includes('error') &&
      (whoisResult.registrar || whoisResult.creationDate || whoisResult.expirationDate)
    );
    const hasWikiSignal = Boolean(lastAlive || wikiPivotHint || wikiClosure?.closed);
    const hasHttpSignal = Boolean(
      lifeCheck.serviceType === 'parked' ||
      lifeCheck.serviceType === 'alive' ||
      lifeCheck.realityCheck?.outcome === 'tombstone_closed' ||
      lifeCheck.realityCheck?.outcome === 'waf_blocked'
    );
    const isUnbornDomain = Boolean(
      !dnsResult.resolved &&
      !pingResult.alive &&
      !hasWhoisSignal &&
      !waybackResult.hasSnapshot &&
      !hasWikiSignal &&
      !hasHttpSignal
    );
    if (isUnbornDomain) {
      footprint.lifeStatus = 'unborn';
      footprint.serviceType = 'unborn';
      footprint.unborn = true;
      footprint.scoldingMessage = `Why are you summoning ${rawDomain} from the abyss? No DNS, no ping, no WHOIS registration, no Wayback memory, no Wikipedia chronicle, no parking page, and no HTTP pulse—this domain was never born.`;
      footprint.serviceReason = `Unborn domain: zero DNS, ping, WHOIS, Wayback, Wikipedia, parking, or HTTP signals exist for ${rawDomain}.`;
      return res.status(200).json(footprint);
    }

      const dbVerdict = cached?.status === 'complete' && cached?.verdict ? cached.verdict : null;
      const revalidateMs = cached?.revalidate_after ? new Date(cached.revalidate_after).getTime() : 0;
      const cacheValid = Boolean(dbVerdict && cached?.evidence?.raw_footprint && revalidateMs > Date.now());
      const matchesDbVerdict = Boolean(
        dbVerdict &&
        dbVerdict.life_status === lifeCheck.status &&
        dbVerdict.service_type === lifeCheck.serviceType
      );
      const staleParkedGuard = dbVerdict?.service_type === 'parked' && lifeCheck.serviceType !== 'parked';
      const verdictChanged = Boolean(dbVerdict && (dbVerdict.life_status !== lifeCheck.status || dbVerdict.service_type !== lifeCheck.serviceType));
      const allowDatabaseFallback = Boolean(!verdictChanged && 
        cacheValid &&
        matchesDbVerdict &&
        !staleParkedGuard &&
        lifeCheck.status !== 'alive' &&
        lifeCheck.serviceType !== 'alive'
      );

      if (allowDatabaseFallback) {
        console.log(`[recon-db] Fresh result matches DB for ${rawDomain}; using DB record as fallback.`);
        footprint.dbComparison = {
          comparedWithDb: true,
          matchesDb: true,
          source: 'database_fallback',
          dbLifeStatus: dbVerdict!.life_status,
          dbServiceType: dbVerdict!.service_type,
        };
        logGateDecision({ domain: rawDomain, outcome: 'cache_hit', service_type: dbVerdict!.service_type, reason: dbVerdict!.reason || 'Matched DB record', latency_ms: Date.now() - startTime }).catch(() => {});
        return res.status(200).json({
          ...cached.evidence.raw_footprint,
          whois: whoisResult.status !== 'error' ? whoisResult : (cached.evidence.raw_footprint.whois || whoisResult),
          lifeStatus: dbVerdict!.life_status,
          serviceType: dbVerdict!.service_type,
          serviceReason: dbVerdict!.reason,
          dbComparison: footprint.dbComparison,
        });
      }

      footprint.dbComparison = dbVerdict
        ? {
            comparedWithDb: true,
            matchesDb: matchesDbVerdict,
            source: 'fresh_recon',
            dbLifeStatus: dbVerdict.life_status,
            dbServiceType: dbVerdict.service_type,
          }
        : {
            comparedWithDb: false,
            matchesDb: false,
            source: 'fresh_recon',
          };

      logGateDecision({ domain: rawDomain, outcome: lifeCheck.status === 'alive' ? 'alive' : 'deceased', service_type: lifeCheck.serviceType, reason: lifeCheck.reason, latency_ms: Date.now() - startTime }).catch(() => {});

      // Persist baseline recon verdict so Public Directory reflects verified recon results
      // (including 'revived' / Relaunched like friendster.com) even before or if conjure finishes.
      const persistBaseline = async () => {
        if (cached && cached.status === 'complete' && !verdictChanged) {
          await touchGhostSearch(rawDomain);
          return;
        }
        const now = new Date();
        const yearNum = Number.parseInt(String(footprint.wayback?.closestTimestamp || '').slice(0, 4), 10);
        await saveGhostRecordV2({
          _id: rawDomain,
          schema_version: 2,
          classifier_version: '2026-11-26.recon-v2',
          status: 'partial',
          verdict: {
            life_status: lifeCheck.status,
            service_type: lifeCheck.serviceType,
            confidence: 'high',
            reason: lifeCheck.reason,
            decided_by: adminVerifiedRecord ? ['admin_verify'] : ['recon'],
          },
          evidence: {
            raw_footprint: footprint,
            wayback: {
              source: 'cdx',
              has_snapshot: Boolean(footprint.wayback?.hasSnapshot),
              closest_ts: footprint.wayback?.closestTimestamp,
              snapshot_url: footprint.wayback?.snapshotUrl,
            },
            profile: {
              original_purpose: lifeCheck.reason,
              last_seen_year: Number.isFinite(yearNum) ? yearNum : new Date().getFullYear(),
              cause_of_death: lifeCheck.status === 'alive' ? 'ACTIVE' : 'RECON_VERIFIED',
              emotional_state: 'ARCHIVED',
              one_sensory_detail: lifeCheck.reason,
            },
          },
          artifacts: {
            narrative: '',
            narrative_model: 'recon-baseline',
          },
          produced_at: cached?.produced_at instanceof Date ? cached.produced_at : now,
          verified_at: now,
          revalidate_after: new Date(now.getTime() + (lifeCheck.status === 'alive' ? 7 : 30) * 24 * 60 * 60 * 1000),
          history: cached?.history || [],
        });
      };
      await Promise.race([
        persistBaseline().catch((e: any) => console.error('[recon] baseline persist failed:', e?.message || e)),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);

      return res.status(200).json(footprint);
  } catch (err: any) {
    // ── GLOBAL CATCH: Always return a response ──
    console.error('[recon] Unhandled error:', err);
    return res.status(200).json({
      domain: req.body?.domain || req.query?.domain || 'unknown',
      error: 'recon_internal_error',
      message: err?.message || 'Unknown error',
    });
  }
}
