/**
 * ┌──────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                    │
 * │  ──────────────────────────────────────────────────────────────────  │
 * │  File      : lib/seo-pages.ts                                        │
 * │  Purpose   : DB-backed domain page metadata, JSON-LD & sitemap gen  │
 * │  Author    : Jack — Jack[at]SatuRumah[dot]Net                        │
 * │  GitHub    : https://github.com/setuju                               │
 * │  Website   : https://saturumah.net                                   │
 * │  License   : MIT                                                     │
 * └──────────────────────────────────────────────────────────────────────┘
 */
import { getDb } from './mongodb.ts';

export const BASE_SITE_URL = (process.env.SITE_URL || 'https://webpulse.saturumah.net').replace(/\/+$/, '');

export interface DbSeoPageRecord {
  domain: string;
  path: string;
  canonicalUrl: string;
  title: string;
  description: string;
  lifeStatus: string;
  serviceType: string;
  reason: string;
  waybackTs?: string;
  updatedAt: string;
}

const DOMAIN_SAFE_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export function normalizeSeoDomain(raw: string): string | null {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');
  if (!clean || !DOMAIN_SAFE_RE.test(clean)) return null;
  return clean;
}

function escapeHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function getDbSeoPage(domainInput: string): Promise<DbSeoPageRecord | null> {
  const domain = normalizeSeoDomain(domainInput);
  if (!domain) return null;

  try {
    const db = await getDb();
    if (!db) return null;

    const doc: any = await db.collection<any>('ghost_profiles_v2').findOne({ _id: domain });
    if (!doc) return null;

    const lifeStatus = String(doc?.verdict?.life_status || 'unknown');
    const serviceType = String(doc?.verdict?.service_type || 'unknown');
    const reason = String(doc?.verdict?.reason || '').trim();
    const narrative = String(doc?.artifacts?.narrative || '').trim();
    const waybackTs = doc?.evidence?.wayback?.closest_ts ? String(doc.evidence.wayback.closest_ts) : undefined;
    const updatedDate =
      doc?.verified_at instanceof Date
        ? doc.verified_at
        : doc?.produced_at instanceof Date
        ? doc.produced_at
        : new Date();

    const summarySource = reason || narrative || `Archival reconnaissance record for ${domain} (${lifeStatus} · ${serviceType}).`;
    const description =
      summarySource.length > 160 ? summarySource.slice(0, 157).trimEnd() + '…' : summarySource;

    return {
      domain,
      path: `/domain/${encodeURIComponent(domain)}`,
      canonicalUrl: `${BASE_SITE_URL}/domain/${encodeURIComponent(domain)}`,
      title: `${domain} (${lifeStatus} · ${serviceType}) — WebPulse Directory`,
      description,
      lifeStatus,
      serviceType,
      reason,
      waybackTs,
      updatedAt: updatedDate.toISOString(),
    };
  } catch (err: any) {
    console.error('[seo-pages] getDbSeoPage failed:', err?.message || err);
    return null;
  }
}

export async function listDbSeoPages(limit = 100): Promise<DbSeoPageRecord[]> {
  const safeLimit = Math.min(Math.max(Number.isFinite(limit) ? limit : 100, 1), 500);
  try {
    const db = await getDb();
    if (!db) return [];

    const docs: any[] = await db
      .collection<any>('ghost_profiles_v2')
      .find({ status: 'complete' })
      .sort({ produced_at: -1 })
      .limit(safeLimit)
      .project({
        _id: 1,
        'verdict.life_status': 1,
        'verdict.service_type': 1,
        'verdict.reason': 1,
        'evidence.wayback.closest_ts': 1,
        produced_at: 1,
        verified_at: 1,
      })
      .toArray();

    return docs
      .map((d: any): DbSeoPageRecord | null => {
        const domain = normalizeSeoDomain(String(d?._id || ''));
        if (!domain) return null;
        const lifeStatus = String(d?.verdict?.life_status || 'unknown');
        const serviceType = String(d?.verdict?.service_type || 'unknown');
        const reason = String(d?.verdict?.reason || '').trim();
        const waybackTs = d?.evidence?.wayback?.closest_ts ? String(d.evidence.wayback.closest_ts) : undefined;
        const rawDt = d?.verified_at instanceof Date ? d.verified_at : d?.produced_at instanceof Date ? d.produced_at : new Date();
        const dt = new Date(rawDt);
        const descBase = reason || `WebPulse directory record for ${domain} (${lifeStatus} · ${serviceType}).`;
        const description = descBase.length > 160 ? descBase.slice(0, 157).trimEnd() + '…' : descBase;

        return {
          domain,
          path: `/domain/${encodeURIComponent(domain)}`,
          canonicalUrl: `${BASE_SITE_URL}/domain/${encodeURIComponent(domain)}`,
          title: `${domain} (${lifeStatus} · ${serviceType}) — WebPulse Directory`,
          description,
          lifeStatus,
          serviceType,
          reason,
          waybackTs,
          updatedAt: dt.toISOString(),
        } satisfies DbSeoPageRecord;
      })
      .filter((item): item is DbSeoPageRecord => item !== null);
  } catch (err: any) {
    console.error('[seo-pages] listDbSeoPages failed:', err?.message || err);
    return [];
  }
}

export function injectSeoIntoHtml(htmlTemplate: string, page: DbSeoPageRecord): string {
  const safeTitle = escapeHtml(page.title);
  const safeDesc = escapeHtml(page.description);
  const safeUrl = escapeHtml(page.canonicalUrl);
  const safeDomain = escapeHtml(page.domain);

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: page.title,
    description: page.description,
    url: page.canonicalUrl,
    dateModified: page.updatedAt,
    isPartOf: {
      '@type': 'WebSite',
      name: 'WebPulse',
      url: BASE_SITE_URL,
    },
    about: {
      '@type': 'Thing',
      name: page.domain,
      identifier: page.domain,
    },
  }).replace(/</g, '\\u003c');

  let out = htmlTemplate;
  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
  out = out.replace(
    /<meta\s+name=["']description["'][^>]*>/i,
    `<meta name="description" content="${safeDesc}" />`
  );
  out = out.replace(
    /<link\s+rel=["']canonical["'][^>]*>/i,
    `<link rel="canonical" href="${safeUrl}" />`
  );
  out = out.replace(
    /<meta\s+property=["']og:title["'][^>]*>/i,
    `<meta property="og:title" content="${safeTitle}" />`
  );
  out = out.replace(
    /<meta\s+property=["']og:description["'][^>]*>/i,
    `<meta property="og:description" content="${safeDesc}" />`
  );
  out = out.replace(
    /<meta\s+property=["']og:url["'][^>]*>/i,
    `<meta property="og:url" content="${safeUrl}" />`
  );

  const injection = [
    `<meta name="webpulse:domain" content="${safeDomain}" />`,
    `<meta name="webpulse:life-status" content="${escapeHtml(page.lifeStatus)}" />`,
    `<meta name="webpulse:service-type" content="${escapeHtml(page.serviceType)}" />`,
    `<script type="application/ld+json">${jsonLd}</script>`,
  ].join('\n    ');

  out = out.replace(/<\/head>/i, `    ${injection}\n  </head>`);
  return out;
}

export function buildSitemapXml(pages: DbSeoPageRecord[]): string {
  const staticEntries = [
    { loc: `${BASE_SITE_URL}/`, lastmod: new Date().toISOString().slice(0, 10), priority: '1.0' },
    { loc: `${BASE_SITE_URL}/gallery`, lastmod: new Date().toISOString().slice(0, 10), priority: '0.8' },
  ];

  const domainEntries = pages.map((p) => ({
    loc: p.canonicalUrl,
    lastmod: p.updatedAt.slice(0, 10),
    priority: '0.6',
  }));

  const urls = [...staticEntries, ...domainEntries]
    .map(
      (u) =>
        `  <url>\n    <loc>${escapeHtml(u.loc)}</loc>\n    <lastmod>${escapeHtml(u.lastmod)}</lastmod>\n    <priority>${u.priority}</priority>\n  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function buildRobotsTxt(): string {
  return `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin/\nSitemap: ${BASE_SITE_URL}/sitemap.xml\n`;
}

export function buildFullSitemapXml(pages: DbSeoPageRecord[]): string {
  const staticPaths = [
    { loc: '/', changefreq: 'daily', priority: '1.0' },
    { loc: '/gallery', changefreq: 'daily', priority: '0.9' },
    { loc: '/gallery/alive', changefreq: 'daily', priority: '0.8' },
    { loc: '/gallery/dead', changefreq: 'daily', priority: '0.8' },
    { loc: '/gallery/artifact', changefreq: 'daily', priority: '0.8' },
    { loc: '/gallery/parked', changefreq: 'daily', priority: '0.7' },
    { loc: '/gallery/pivoted', changefreq: 'daily', priority: '0.7' },
    { loc: '/gallery/revived', changefreq: 'daily', priority: '0.7' },
    { loc: '/stats', changefreq: 'daily', priority: '0.8' },
    { loc: '/tech', changefreq: 'weekly', priority: '0.7' },
    { loc: '/sitemap', changefreq: 'weekly', priority: '0.6' },
    { loc: '/terms', changefreq: 'monthly', priority: '0.5' },
    { loc: '/privacy', changefreq: 'monthly', priority: '0.5' },
    { loc: '/contact', changefreq: 'monthly', priority: '0.5' },
  ];
  const dynamicEntries: string[] = [];
  for (const p of pages) {
    const enc = encodeURIComponent(p.domain);
    const lastmod = p.updatedAt ? `<lastmod>${escapeHtml(p.updatedAt.slice(0, 10))}</lastmod>` : '';
    dynamicEntries.push(`  <url><loc>${BASE_SITE_URL}/domain/${enc}</loc>${lastmod}<changefreq>weekly</changefreq><priority>0.6</priority></url>`);
    dynamicEntries.push(`  <url><loc>${BASE_SITE_URL}/gallery/${enc}</loc>${lastmod}<changefreq>weekly</changefreq><priority>0.6</priority></url>`);
  }
  const staticXml = staticPaths.map((s) => `  <url><loc>${BASE_SITE_URL}${s.loc}</loc><changefreq>${s.changefreq}</changefreq><priority>${s.priority}</priority></url>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...staticXml,
    ...dynamicEntries,
    '</urlset>',
    ''
  ].join('\n');
}
