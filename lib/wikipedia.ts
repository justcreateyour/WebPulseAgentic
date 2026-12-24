/**
 * lib/wikipedia.ts — shared Wikipedia API client
 *
 * Extracted from api/recon.ts (fetchLastAliveSnapshot) + api/wiki.ts
 * Zero dependencies. Manual regex only.
 *
 * Contract:
 *   resolveWikipedia(domain) → { ok: true, ...data } | { ok: false, reason }
 *
 * Behavior preserved 1:1 from the pre-refactor code paths.
 */
const WIKI_BASE = 'https://en.wikipedia.org/w/api.php';
const DEFAULT_TIMEOUT_MS = 4500;
const USER_AGENT = 'WebPulse/1.0 (https://webpulse.saturumah.net)';

export type WikipediaLookupResult =
  | {
      ok: true;
      title: string;
      description: string;
      extract: string;
      url: string;
      thumbnail?: string;
    }
  | { ok: false; reason: 'not_found' | 'no_extract' };

const GENERIC_PREFIXES = new Set([
  'www', 'api', 'app', 'plus', 'go', 'my', 'blog', 'm', 'mobile',
  'web', 'video', 'music', 'news', 'shop', 'store', 'mail', 'admin',
]);

/**
 * Explicit aliases for domains where the fuzzy title match picks the wrong
 * article. Consulted BEFORE the exact candidates loop; bypasses
 * isTitleRelevant because the mapping is manually verified.
 *
 * Add entries here when the domain's current Wikipedia article title no
 * longer matches the domain prefix (rebrands, acquisitions) or when the
 * fuzzy match consistently picks a disambiguation page.
 */
export const WIKI_ALIASES: Record<string, string> = {
  'goto.com': 'GoTo (US company)',
  'clubpenguin.com': 'Club Penguin',
};

/**
 * Verify that a Wikipedia title is relevant to the domain.
 * Prevents wrong-article matches like goto.com -> "Yahoo Native" or
 * living.com -> "Amazon (company)" where Wikipedia redirects the
 * title to an unrelated company.
 */
export function isTitleRelevant(
  cleanDomain: string,
  prefix: string,
  title: string
): boolean {
  const t = title.toLowerCase();
  const p = prefix.toLowerCase();
  const d = cleanDomain.toLowerCase();
  if (t.includes(d)) return true;
  if (p.length <= 3) {
    const re = new RegExp('\\b' + p + '\\b', 'i');
    if (re.test(t)) return true;
  } else {
    if (t.includes(p)) return true;
  }
  if (GENERIC_PREFIXES.has(p)) return true;
  return false;
}

export function isDisambiguation(pageObj: any): boolean {
  const pp = pageObj?.pageprops;
  return !!(pp && Object.prototype.hasOwnProperty.call(pp, 'disambiguation'));
}

async function fetchJson(url: string, timeoutMs: number): Promise<any | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function resolveWikipedia(
  domain: string,
  opts: { timeoutMs?: number } = {}
): Promise<WikipediaLookupResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const cleanDomain = String(domain || '').replace(/^www\./, '').trim();
  if (!cleanDomain) return { ok: false, reason: 'not_found' };

  const prefix = cleanDomain.split('.')[0] || cleanDomain;
  const cap = prefix.charAt(0).toUpperCase() + prefix.slice(1);
    const spacedTitle = prefix.replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\b\w/g, (c) => c.toUpperCase());

  let hitTitle: string | null = null;

  // ── TIER 0: explicit alias (trusted, highest priority) ──
  const alias = WIKI_ALIASES[cleanDomain];
  if (alias) {
    const data = await fetchJson(
      WIKI_BASE + '?action=query&titles=' + encodeURIComponent(alias) +
        '&format=json&redirects=1&prop=pageprops',
      timeoutMs
    );
    const pages = data?.query?.pages || {};
    const pageObj: any = Object.values(pages)[0];
    if (pageObj && !pageObj.missing && pageObj.pageid) {
      hitTitle = pageObj.title;
    }
  }

  // ── TIER 1: exact title candidates ──
  const exactCandidates = [
    cleanDomain,
    cap + ' (service)',
    cap + ' (website)',
    cap + ' (app)',
    cap + ' (social media)',
    cap + ' (platform)',
    cap + '.com',
    cap,
  ];
  for (const cand of exactCandidates) {
    if (hitTitle) break; // TIER 0 (alias) already set it — do not overwrite
    const data = await fetchJson(
      WIKI_BASE + '?action=query&titles=' + encodeURIComponent(cand) + '&format=json&redirects=1&prop=pageprops',
      timeoutMs
    );
    const pages = data?.query?.pages || {};
    const pageObj: any = Object.values(pages)[0];
    if (!pageObj || pageObj.missing || !pageObj.pageid) continue;
    if (isDisambiguation(pageObj)) continue;
    if (!isTitleRelevant(cleanDomain, prefix, pageObj.title)) continue;
    const redirects = data?.query?.redirects;
    if (redirects && redirects.length > 0) {
      console.log('[wikipedia] redirect:', JSON.stringify(redirects));
    }
    hitTitle = pageObj.title;
    break;
  }

  // ── TIER 2: search fallback ──
  if (!hitTitle) {
    const searchCandidates = [cleanDomain, prefix + ' website', prefix + ' service', prefix + ' app', prefix];
    for (const cand of searchCandidates) {
      const data = await fetchJson(
        WIKI_BASE + '?action=query&list=search&srsearch=' + encodeURIComponent(cand) + '&format=json&srlimit=10',
        timeoutMs
      );
      const hits = data?.query?.search || [];
      for (const hit of hits) {
        const t = String(hit.title || '').toLowerCase();
        if (t.includes('disambiguation')) continue;
        const isRelevant =
          t.includes('website') || t.includes('service') || t.includes('app') ||
          t.includes('platform') || t.includes('social') || t.includes('video') ||
          t.includes('company') || t.includes('dot-com') || t.includes('internet');
        if (!isRelevant && t !== prefix.toLowerCase() && t !== cleanDomain.toLowerCase()) continue;
        const check = await fetchJson(
          WIKI_BASE + '?action=query&titles=' + encodeURIComponent(hit.title) + '&format=json&prop=pageprops',
          timeoutMs
        );
        const pages = check?.query?.pages || {};
        const pageObj: any = Object.values(pages)[0];
        if (pageObj && isDisambiguation(pageObj)) continue;
        if (!isTitleRelevant(cleanDomain, prefix, hit.title)) continue;
        hitTitle = hit.title;
        break;
      }
      if (hitTitle) break;
    }
  }

  if (!hitTitle) return { ok: false, reason: 'not_found' };

  // ── TIER 3: extract ──
  const extractData = await fetchJson(
    WIKI_BASE +
      '?action=query&prop=extracts|pageimages|description&explaintext=1&exintro=1' +
      '&titles=' + encodeURIComponent(hitTitle) +
      '&pithumbsize=600&format=json&redirects=1',
    timeoutMs
  );
  const pages = extractData?.query?.pages || {};
  const pageObj: any = Object.values(pages)[0];
  if (!pageObj || pageObj.missing) return { ok: false, reason: 'not_found' };

  const extract: string = pageObj.extract || '';
  if (!extract) return { ok: false, reason: 'no_extract' };

  const finalTitle = pageObj.title || hitTitle;
  return {
    ok: true,
    title: finalTitle,
    description: pageObj.description || 'Defunct Internet Service & Historical Archive',
    extract,
    url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(finalTitle.replace(/ /g, '_')),
    thumbnail: pageObj.thumbnail?.source,
  };
}

// ═══════════════════════════════════════════════════════════════
// Step 1a: Wikipedia Infobox Parser (additive, zero-dependency)
// ═══════════════════════════════════════════════════════════════
// Extracts: status, fate, successor, dissolved, defunct, current_status
// from {{Infobox ...}} in article wikitext.
// Zero dependencies: pure regex + brace-counting.
//
// Limitation (accepted):
// - Single-line field values only ([^\n]+). Multi-line values are rare
//   for these specific fields in real Wikipedia infoboxes.
// - `{{{parameter}}}` triple-brace content is not expected in article
//   infoboxes (only in template source), so brace-counting uses {{ }}.

export interface WikipediaInfobox {
  status?: string;
  fate?: string;
  successor?: string;
  dissolved?: string;
  defunct?: string;
  current_status?: string;
  // Aliases for {{Infobox software}} variants:
  discontinued?: string;
  succeeded_by?: string;
  outcome?: string;
  replaced_by?: string;
}

const INFOBOX_FIELDS: (keyof WikipediaInfobox)[] = [
  'status', 'current_status', 'defunct', 'dissolved', 'discontinued',
  'fate', 'outcome',
  'successor', 'succeeded_by', 'replaced_by',
];

async function fetchWikitext(
  title: string,
  timeoutMs: number,
  section0: boolean
): Promise<string | null> {
  const sectionParam = section0 ? '&section=0' : '';
  const url =
    WIKI_BASE +
    '?action=parse&page=' + encodeURIComponent(title) +
    '&prop=wikitext' + sectionParam +
    '&format=json&formatversion=2&redirects=1';
  const data = await fetchJson(url, timeoutMs);
  const wt = data?.parse?.wikitext;
  return typeof wt === 'string' ? wt : null;
}

function extractInfoboxBlock(wikitext: string): string | null {
  const m = wikitext.match(/\{\{\s*Infobox\b/i);
  if (!m || m.index === undefined) return null;
  const start = m.index;
  let depth = 0;
  let i = start;
  while (i < wikitext.length - 1) {
    const two = wikitext.slice(i, i + 2);
    if (two === '{{') { depth++; i += 2; continue; }
    if (two === '}}') {
      depth--; i += 2;
      if (depth === 0) return wikitext.slice(start, i);
      continue;
    }
    i++;
  }
  return null;
}

function extractField(body: string, field: string): string | undefined {
  // Match: | field = value (single line)
  const re = new RegExp('\\|\\s*' + field + '\\s*=[ \\t]*([^\\n]+)', 'i');
  const m = body.match(re);
  return m ? m[1].trim() : undefined;
}

function cleanWikiValue(raw: string): string | undefined {
  let s = raw;

  // 1. HTML comments
  s = s.replace(/<!--[\s\S]*?-->/g, '');

  // 2. <ref>...</ref> and <ref ... />
  s = s.replace(/<ref[^>]*\/>/gi, '');
  s = s.replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');

  // 3. <br> → space
  s = s.replace(/<br\s*\/?>/gi, ' ');

  // 4. Other HTML tags
  s = s.replace(/<\/?[a-z][^>]*>/gi, '');

  // 5. Date templates: {{start date|2016|10|27}} → 2016
  s = s.replace(
    /\{\{\s*(?:start|end)\s*(?:date|date\s*and\s*age)\s*\|\s*(\d{4})[^}]*\}\}/gi,
    '$1'
  );
  s = s.replace(
    /\{\{\s*(?:death|birth)\s*year\s*and\s*age\s*\|\s*(\d{4})[^}]*\}\}/gi,
    '$1'
  );

  // 6. Other {{...}} templates → strip (simple non-nested)
  s = s.replace(/\{\{[^{}]*\}\}/g, '');

  // 7. [[A|B]] → B, [[A]] → A
  s = s.replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, '$1');
  s = s.replace(/\[\[([^\]]+)\]\]/g, '$1');

  // 8. Collapse whitespace
  s = s.replace(/\s+/g, ' ').trim();

  return s.length > 0 ? s : undefined;
}

export async function fetchWikipediaInfobox(
  title: string,
  opts: { timeoutMs?: number } = {}
): Promise<WikipediaInfobox | null> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!title || !title.trim()) return null;

  // 1. Try section 0 (lead, where infobox usually is)
  let wt = await fetchWikitext(title, timeoutMs, true);
  let block = wt ? extractInfoboxBlock(wt) : null;

  // 2. Fallback to full page (infobox occasionally after first heading)
  if (!block) {
    wt = await fetchWikitext(title, timeoutMs, false);
    block = wt ? extractInfoboxBlock(wt) : null;
  }

  if (!block) return null;

  const result: WikipediaInfobox = {};
  for (const field of INFOBOX_FIELDS) {
    const raw = extractField(block, field);
    if (!raw) continue;
    const cleaned = cleanWikiValue(raw);
    if (cleaned) (result as any)[field] = cleaned;
  }

  return Object.keys(result).length > 0 ? result : null;
}

// ═══════════════════════════════════════════════════════════════
// Step 3-MVP: Wiki extract pivot/revival hint (additive)
// ═══════════════════════════════════════════════════════════════
// Semantic rule (from H1 coverage recon): wiki infobox is unreliable
// as classifier (6% agreement vs registry, 33 domains tested), but
// wiki *extract text* carries strong revival/pivot signals. This
// enriches the gate WITHOUT replacing the registry.
//
// NOT fired: "acquired by" / "merged into" / "succeeded by" /
// "replaced by" — service-level tx, not domain pivots.

export type WikiPivotType = 'pivoted' | 'revived';

export interface WikiPivotHint {
  type: WikiPivotType;
  pattern: string;
  evidence: string;
}

export function extractPivotHint(
  wikiExtract: string | undefined | null
): WikiPivotHint | null {
  if (!wikiExtract) return null;
  const s = wikiExtract;

  const reviveRe = /\b(?:was\s+)?(?:re-?launched|reestablished|re-established)\s+(?:as|in)\s+([^.;]{1,140})/i;
  const rm = s.match(reviveRe);
  if (rm && rm[0]) {
    return { type: 'revived', pattern: 'relaunched', evidence: rm[0].trim().slice(0, 140) };
  }

  const pivotPatterns: Array<{ name: string; re: RegExp }> = [
    { name: 'now_hosts', re: /\bnow\s+(?:hosts|serves|displays)\s+([^.;]{1,140})/i },
    { name: 'now_redirects', re: /\bnow\s+redirects?\s+to\s+([^.;]{1,140})/i },
  ];
  for (const { name, re } of pivotPatterns) {
    const m = s.match(re);
    if (m && m[0]) {
      return { type: 'pivoted', pattern: name, evidence: m[0].trim().slice(0, 140) };
    }
  }
  return null;
}

// ═══════════════════════════════════════════════════════════════
// Phase 3: Wikipedia Closure & Ceased-Operations Detection
// ═══════════════════════════════════════════════════════════════
export interface WikiClosureSignal {
  closed: boolean;
  year?: number;
  evidence: string;
  source: 'lead_extract' | 'section_text' | 'infobox';
}

const CLOSURE_PHRASE_PATTERNS: Array<{ name: string; re: RegExp }> = [
  {
    name: 'ceased_operations',
    re: /\b(?:ceased\s+operations?|cease\s+operations?)\b[^.;\n]{0,90}/i,
  },
  {
    name: 'shut_down',
    re: /\b(?:was\s+|were\s+|has\s+)?shut\s*down\b[^.;\n]{0,90}/i,
  },
  {
    name: 'permanently_closed',
    re: /\b(?:permanently\s+closed|officially\s+closed|closed\s+(?:down|its\s+doors|in\s+(?:19|20)\d{2}|on\s+\w+\s+\d{1,2},?\s*(?:19|20)\d{2}))\b[^.;\n]{0,90}/i,
  },
  {
    name: 'discontinued',
    re: /\b(?:was\s+|were\s+|has\s+been\s+)?(?:discontinued|terminated|retired|decommissioned|sunset(?:ted)?)\b[^.;\n]{0,90}/i,
  },
  {
    name: 'went_offline',
    re: /\b(?:went\s+offline|taken\s+offline|defunct\s+(?:website|service|platform|network|company))\b[^.;\n]{0,90}/i,
  },
];

const CLOSURE_SECTION_RE =
  /^=+\s*(?:closure|shut\s*down|discontinuation|demise|termination|end\s+of\s+service)\s*=+$/im;

function extractClosureYearFromSnippet(text: string): number | undefined {
  const yearAfter = text.match(/(?:closed|shut\s*down|ceased|discontinued|offline|terminated|ended|defunct|retired)[\s\S]{0,70}?\b(19\d{2}|20\d{2})\b/i);
  if (yearAfter) return parseInt(yearAfter[1], 10);
  const yearBefore = text.match(/\b(19\d{2}|20\d{2})\b[\s\S]{0,60}?(?:closed|shut\s*down|ceased|discontinued|offline|terminated|defunct)/i);
  if (yearBefore) return parseInt(yearBefore[1], 10);
  const eraMatch = text.match(/\b(19\d{2}|20\d{2})\s*[\u2013-]\s*(19\d{2}|20\d{2})\b/);
  if (eraMatch) return parseInt(eraMatch[2], 10);
  return undefined;
}

export function analyzeWikipediaClosure(
  text: string | undefined | null,
  infobox?: WikipediaInfobox | null,
  source: 'lead_extract' | 'section_text' = 'lead_extract'
): WikiClosureSignal | null {
  if (text) {
    if (CLOSURE_SECTION_RE.test(text)) {
      const m = text.match(CLOSURE_SECTION_RE);
      const idx = m?.index ?? 0;
      const windowText = text.slice(idx, idx + 450);
      return {
        closed: true,
        year: extractClosureYearFromSnippet(windowText) ?? extractClosureYearFromSnippet(text),
        evidence: (m?.[0] || 'Closure section').replace(/=+/g, '').trim(),
        source: 'section_text',
      };
    }

    for (const pat of CLOSURE_PHRASE_PATTERNS) {
      const m = text.match(pat.re);
      if (m?.[0]) {
        const idx = m.index ?? 0;
        const context = text.slice(Math.max(0, idx - 60), Math.min(text.length, idx + 180));
        return {
          closed: true,
          year: extractClosureYearFromSnippet(context) ?? extractClosureYearFromSnippet(text),
          evidence: m[0].trim().slice(0, 140),
          source,
        };
      }
    }
  }

  if (infobox) {
    const directClosedField = infobox.defunct || infobox.dissolved || infobox.discontinued;
    if (directClosedField) {
      const directYearMatch = directClosedField.match(/\b(19\d{2}|20\d{2})\b/);
      return {
        closed: true,
        year:
          extractClosureYearFromSnippet(directClosedField) ??
          (directYearMatch ? parseInt(directYearMatch[1], 10) : undefined),
        evidence: `infobox:${directClosedField}`.slice(0, 140),
        source: 'infobox',
      };
    }
    const statusText = [infobox.status, infobox.current_status, infobox.fate, infobox.outcome]
      .filter(Boolean)
      .join(' ');
    if (/\b(?:defunct|closed|discontinued|shut\s*down|terminated|inactive|offline)\b/i.test(statusText)) {
      return {
        closed: true,
        year: extractClosureYearFromSnippet(statusText),
        evidence: `infobox:${statusText}`.slice(0, 140),
        source: 'infobox',
      };
    }
  }

  return null;
}

export async function fetchWikipediaClosureDetails(
  title: string,
  leadExtract: string,
  opts: { timeoutMs?: number } = {}
): Promise<WikiClosureSignal | null> {
  // Fast path: lead extract already clearly states closure
  const leadSignal = analyzeWikipediaClosure(leadExtract, null, 'lead_extract');
  if (leadSignal) return leadSignal;

  if (!title || !title.trim()) return null;
  const timeoutMs = opts.timeoutMs ?? 2500;

  // Bounded extended check: first 5000 chars of article text + section 0 infobox
  const [extendedData, infobox] = await Promise.all([
    fetchJson(
      WIKI_BASE +
        '?action=query&prop=extracts&explaintext=1&exchars=5000' +
        '&titles=' +
        encodeURIComponent(title) +
        '&format=json&redirects=1',
      timeoutMs
    ),
    fetchWikipediaInfobox(title, { timeoutMs }).catch(() => null),
  ]);

  const pages = extendedData?.query?.pages || {};
  const pageObj: any = Object.values(pages)[0];
  const fullExtract = typeof pageObj?.extract === 'string' ? pageObj.extract : '';

  return analyzeWikipediaClosure(fullExtract || leadExtract, infobox, 'section_text');
}
