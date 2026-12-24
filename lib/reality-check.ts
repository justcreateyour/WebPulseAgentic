/**
 * ┌───────────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                         │
 * │  ───────────────────────────────────────────────────────────────────────  │
 * │  File      : lib/reality-check.ts                                         │
 * │  Purpose   : Live HTTP index Reality Check gate (tombstone + WAF detect)  │
 * │  Author    : Jack — Jack[at]SatuRumah[dot]Net                             │
 * │  GitHub    : https://github.com/setuju                                    │
 * │  Website   : https://saturumah.net                                        │
 * │  Created   : 2026-11-26                                                   │
 * │  License   : MIT                                                          │
 * └───────────────────────────────────────────────────────────────────────────┘
 *
 * Lightweight, memory-bounded (64KB cap) live HTTP gate used as the final
 * verification step before any domain can be classified as `alive`.
 *
 * @package webpulse
 */

export type RealityCheckOutcome =
  | 'live_verified'
  | 'tombstone_closed'
  | 'waf_blocked'
  | 'unreachable'
  | 'inconclusive';

export interface RealityCheckResult {
  outcome: RealityCheckOutcome;
  httpStatus: number | null;
  finalUrl?: string;
  title?: string;
  bodySnippet?: string;
  bodyTextLength: number;
  matchedSignals: string[];
  bytesRead: number;
  durationMs: number;
  error?: string;
}

const DEFAULT_TIMEOUT_MS = 3500;
const DEFAULT_MAX_BYTES = 65_536; // 64 KB cap for serverless memory safety

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const WAF_BODY_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: 'waf:cloudflare_just_a_moment', re: /\bjust a moment\.\.\./i },
  { label: 'waf:cloudflare_attention', re: /\battention required!\s*\|\s*cloudflare\b/i },
  { label: 'waf:cloudflare_challenge', re: /\/cdn-cgi\/challenge-platform|cf-browser-verification|cf_chl_opt/i },
  { label: 'waf:checking_browser', re: /\bchecking your browser before accessing\b/i },
  { label: 'waf:enable_cookies', re: /\benable javascript and cookies to continue\b/i },
  { label: 'waf:verify_human', re: /\bverify you are human\b|\bplease complete the security check\b/i },
  { label: 'waf:ddos_guard', re: /\bddos-guard\b/i },
  { label: 'waf:incapsula', re: /\bincapsula incident id\b|\b_incapsula_resource\b/i },
  { label: 'waf:sucuri', re: /\bsucuri website firewall\b/i },
  { label: 'waf:akamai_denied', re: /\baccess denied\b[\s\S]{0,80}\breference #\d+/i },
];

const CLOSURE_PATTERNS: Array<{ label: string; re: RegExp }> = [
  {
    label: 'closure:has_closed',
    re: /\b(?:has|have)\s+(?:permanently\s+)?(?:closed|shut\s*down|ceased\s+operations?|discontinued|retired|gone\s+offline)\b/i,
  },
  {
    label: 'closure:service_closed',
    re: /\b(?:this\s+)?(?:service|site|website|platform|app|network|project|community)\s+(?:is\s+now\s+|has\s+been\s+|was\s+)?(?:permanently\s+)?(?:closed|shut\s*down|discontinued|retired|defunct|terminated|sunset(?:ted)?|offline)\b/i,
  },
  {
    label: 'closure:ceased_operations',
    re: /\b(?:ceased\s+operations?|permanently\s+closed|officially\s+closed|closed\s+down\s+permanently|end\s+of\s+life|end\s+of\s+service)\b/i,
  },
  {
    label: 'closure:no_longer_available',
    re: /\b(?:is\s+)?no\s+longer\s+(?:available|operating|in\s+service|active|maintained|online)\b/i,
  },
  {
    label: 'closure:farewell',
    re: /\b(?:thank\s+you\s+for\s+(?:the\s+)?memories|thanks\s+for\s+(?:using|visiting|all\s+the\s+years|being\s+part\s+of)|rest\s+in\s+peace)\b/i,
  },
  {
    label: 'closure:lifespan_years',
    re: /\b(?:19\d{2}|20\d{2})\s*[-–—]\s*(?:20\d{2})\b[\s\S]{0,80}\b(?:closed|shut\s*down|discontinued|farewell|rip|goodbye|thank\s+you)\b/i,
  },
  {
    label: 'closure:title_closed',
    re: /\b(?:site\s+closed|service\s+closed|permanently\s+closed|we\s+have\s+closed|goodbye)\b/i,
  },
];

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

export function extractHtmlTitle(html: string): string {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!m?.[1]) return '';
  return decodeHtmlEntities(m[1]).replace(/\s+/g, ' ').trim();
}

export function extractHtmlH1(html: string): string {
  const m = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (!m?.[1]) return '';
  return decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function htmlToCleanText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

export function analyzeRealityCheckPayload(input: {
  httpStatus: number;
  headers?: Record<string, string>;
  html: string;
  finalUrl?: string;
  bytesRead?: number;
  durationMs?: number;
}): RealityCheckResult {
  const { httpStatus, html, finalUrl, bytesRead = html.length, durationMs = 0 } = input;
  const headers: Record<string, string> = {};
  if (input.headers) {
    for (const [k, v] of Object.entries(input.headers)) {
      headers[k.toLowerCase()] = String(v || '');
    }
  }

  const title = extractHtmlTitle(html);
  const h1 = extractHtmlH1(html);
  const bodyText = htmlToCleanText(html);
  const bodySnippet = bodyText.slice(0, 260);
  const matchedSignals: string[] = [];

  // 1. WAF / Cloudflare / Bot Challenge detection
  const cfMitigated = (headers['cf-mitigated'] || '').toLowerCase();
  const serverHeader = (headers['server'] || '').toLowerCase();
  const wafAction = (headers['x-amzn-waf-action'] || '').toLowerCase();

  if (cfMitigated.includes('challenge')) {
    matchedSignals.push('header:cf-mitigated-challenge');
  }
  if (wafAction === 'captcha' || wafAction === 'challenge' || wafAction === 'block') {
    matchedSignals.push(`header:aws-waf-${wafAction}`);
  }
  for (const pat of WAF_BODY_PATTERNS) {
    if (pat.re.test(html) || pat.re.test(title)) {
      matchedSignals.push(pat.label);
    }
  }

  if (
    matchedSignals.some((s) => s.startsWith('waf:') || s.startsWith('header:cf-mitigated') || s.startsWith('header:aws-waf')) ||
    ((httpStatus === 403 || httpStatus === 429 || httpStatus === 503) && serverHeader.includes('cloudflare'))
  ) {
    if (matchedSignals.length === 0) {
      matchedSignals.push(`http:${httpStatus}_cloudflare_block`);
    }
    return {
      outcome: 'waf_blocked',
      httpStatus,
      finalUrl,
      title,
      bodySnippet,
      bodyTextLength: bodyText.length,
      matchedSignals,
      bytesRead,
      durationMs,
    };
  }

  // Generic HTTP 401/403/429 access blocks should NOT be forced into "alive"
  if (httpStatus === 401 || httpStatus === 403 || httpStatus === 429) {
    matchedSignals.push(`http:${httpStatus}_access_restricted`);
    return {
      outcome: 'waf_blocked',
      httpStatus,
      finalUrl,
      title,
      bodySnippet,
      bodyTextLength: bodyText.length,
      matchedSignals,
      bytesRead,
      durationMs,
    };
  }

  // 2. Tombstone / service closure detection on <title>, <h1>, and <body>
  const headingText = `${title} ${h1}`.trim();
  const headMatches: string[] = [];
  const leadBodyText = bodyText.slice(0, 1200);
  const bodyMatches: string[] = [];

  for (const pat of CLOSURE_PATTERNS) {
    if (headingText && pat.re.test(headingText)) {
      headMatches.push(`head:${pat.label}`);
    } else if (leadBodyText && pat.re.test(leadBodyText)) {
      bodyMatches.push(`body:${pat.label}`);
    }
  }

  const isConcisePage = bodyText.length <= 3000;
  if (headMatches.length > 0 || (bodyMatches.length > 0 && isConcisePage)) {
    matchedSignals.push(...headMatches, ...bodyMatches);
    return {
      outcome: 'tombstone_closed',
      httpStatus,
      finalUrl,
      title,
      bodySnippet,
      bodyTextLength: bodyText.length,
      matchedSignals,
      bytesRead,
      durationMs,
    };
  }

  // Long page with a closure phrase in the lead text (could be news/blog or a verbose farewell)
  if (bodyMatches.length > 0) {
    matchedSignals.push(...bodyMatches, 'note:long_page_closure_phrase');
  }

  // 3. Hard error HTTP statuses (404/410/5xx) on root index
  if (httpStatus === 404 || httpStatus === 410 || httpStatus >= 500) {
    matchedSignals.push(`http:${httpStatus}`);
    return {
      outcome: 'inconclusive',
      httpStatus,
      finalUrl,
      title,
      bodySnippet,
      bodyTextLength: bodyText.length,
      matchedSignals,
      bytesRead,
      durationMs,
    };
  }

  // 4. Empty or suspiciously thin HTTP 200 without title/body
  if (httpStatus >= 200 && httpStatus < 400 && bodyText.length === 0 && !title) {
    matchedSignals.push('http:empty_2xx_response');
    return {
      outcome: 'inconclusive',
      httpStatus,
      finalUrl,
      title,
      bodySnippet,
      bodyTextLength: 0,
      matchedSignals,
      bytesRead,
      durationMs,
    };
  }

  return {
    outcome: 'live_verified',
    httpStatus,
    finalUrl,
    title,
    bodySnippet,
    bodyTextLength: bodyText.length,
    matchedSignals,
    bytesRead,
    durationMs,
  };
}

async function readBoundedText(res: Response, maxBytes: number): Promise<{ text: string; bytesRead: number }> {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const raw = await res.text();
    const sliced = raw.slice(0, maxBytes);
    return { text: sliced, bytesRead: Buffer.byteLength(sliced, 'utf8') };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (totalBytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - totalBytes;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        totalBytes += remaining;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      totalBytes += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const c of chunks) {
    combined.set(c, offset);
    offset += c.byteLength;
  }

  return {
    text: new TextDecoder('utf-8', { fatal: false }).decode(combined),
    bytesRead: totalBytes,
  };
}

export async function runRealityCheck(
  domain: string,
  opts: { timeoutMs?: number; maxBytes?: number } = {}
): Promise<RealityCheckResult> {
  if (String(process.env.REALITY_CHECK_ENABLED || 'true').toLowerCase() === 'false') {
    return {
      outcome: 'inconclusive',
      httpStatus: null,
      bodyTextLength: 0,
      matchedSignals: ['config:reality_check_disabled'],
      bytesRead: 0,
      durationMs: 0,
    };
  }
  const envTimeout = Number(process.env.REALITY_CHECK_TIMEOUT_MS);
  const envMaxBytes = Number(process.env.REALITY_CHECK_MAX_BYTES);
  const timeoutMs =
    opts.timeoutMs ??
    (Number.isFinite(envTimeout) && envTimeout >= 500 ? Math.min(envTimeout, 15_000) : DEFAULT_TIMEOUT_MS);
  const maxBytes =
    opts.maxBytes ??
    (Number.isFinite(envMaxBytes) && envMaxBytes >= 4096 ? Math.min(envMaxBytes, 524_288) : DEFAULT_MAX_BYTES);
  const start = Date.now();
  const protocols = ['https', 'http'] as const;
  let lastError = 'Unreachable';

  for (const proto of protocols) {
    const elapsed = Date.now() - start;
    const remainingMs = Math.max(800, timeoutMs - elapsed);
    try {
      const res = await fetch(`${proto}://${domain}/`, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(remainingMs),
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const headersObj: Record<string, string> = {};
      res.headers.forEach((value, key) => {
        headersObj[key] = value;
      });

      const isTextOrHtml =
        !contentType ||
        contentType.includes('text/') ||
        contentType.includes('html') ||
        contentType.includes('xml') ||
        contentType.includes('json');

      if (!isTextOrHtml) {
        await res.body?.cancel().catch(() => {});
        return {
          outcome: res.ok ? 'live_verified' : 'inconclusive',
          httpStatus: res.status,
          finalUrl: res.url,
          bodyTextLength: 0,
          matchedSignals: [`content-type:${contentType.split(';')[0]}`],
          bytesRead: 0,
          durationMs: Date.now() - start,
        };
      }

      const { text: html, bytesRead } = await readBoundedText(res, maxBytes);
      return analyzeRealityCheckPayload({
        httpStatus: res.status,
        headers: headersObj,
        html,
        finalUrl: res.url,
        bytesRead,
        durationMs: Date.now() - start,
      });
    } catch (err: any) {
      lastError = err?.name === 'TimeoutError' ? 'TIMEOUT' : err?.message || 'FETCH_ERROR';
    }
  }

  return {
    outcome: 'unreachable',
    httpStatus: null,
    bodyTextLength: 0,
    matchedSignals: ['network:unreachable'],
    bytesRead: 0,
    durationMs: Date.now() - start,
    error: lastError,
  };
}
