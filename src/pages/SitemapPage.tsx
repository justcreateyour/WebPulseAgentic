import React, { useEffect } from 'react';
import { applyPageSeo } from '../utils/seo';
import { LegalLayout } from '../legal/LegalLayout.tsx';

const ROUTE_GROUPS = [
  {
    title: 'Primary & Inspection',
    items: [
      { path: '/', label: 'Domain Inspector', desc: 'Inspect a domain across DNS, WHOIS/RDAP, live HTTP probe, Wayback snapshots, and Wikipedia context.' },
      { path: '/gallery', label: 'Public Directory', desc: 'Browse indexed domains grouped by lifecycle status and service classification.' },
      { path: '/stats', label: 'Analytics & Distribution', desc: 'Categorized counts, lifecycle ratios, service breakdown, and top inspected domains.' },
      { path: '/tech', label: 'Architecture & Pipeline', desc: 'Verification pipeline, Refuse-to-Lie gates, storage, and telemetry stack.' },
    ],
  },
  {
    title: 'Directory Categories & Domain Paths',
    items: [
      { path: '/gallery/alive', label: 'Directory · Active', desc: 'Domains resolving and responding with active service signals.' },
      { path: '/gallery/dead', label: 'Directory · Retired / Closed', desc: 'Domains and services that have shut down or ceased operations.' },
      { path: '/gallery/artifact', label: 'Directory · Archived', desc: 'Defunct service records preserved with historical verification data.' },
      { path: '/gallery/parked', label: 'Directory · Parked', desc: 'Domains serving parking or for-sale pages rather than an active service.' },
      { path: '/gallery/pivoted', label: 'Directory · Pivoted', desc: 'Domains whose original service closed and now host a different offering.' },
      { path: '/gallery/revived', label: 'Directory · Relaunched', desc: 'Formerly closed services relaunched under new ownership.' },
      { path: '/gallery/:domain', label: 'Directory Detail (/gallery/:domain)', desc: 'View a stored directory record with one-click live re-inspection.' },
      { path: '/domain/:domain', label: 'Direct Domain Inspector (/domain/:domain)', desc: 'Deep-link URL that immediately runs live inspection for a domain.' },
    ],
  },
  {
    title: 'Policies, Directory & Machine Feeds',
    items: [
      { path: '/sitemap', label: 'Sitemap Directory (/sitemap)', desc: 'Human-readable index of WebPulse routes and directory conventions.' },
      { path: '/terms', label: 'Terms of Service', desc: 'Usage terms and verification disclaimers.' },
      { path: '/privacy', label: 'Privacy Policy', desc: 'Data processing, external sources, and telemetry notes.' },
      { path: '/contact', label: 'Contact', desc: 'Maintainer links and contact channels.' },
      { path: '/sitemap.xml', label: 'XML Sitemap (/sitemap.xml)', desc: 'Search engine XML sitemap with static, category, and dynamic domain routes.', external: true },
      { path: '/llms.txt', label: 'LLM Context Feed (/llms.txt)', desc: 'Structured Markdown summary for AI assistants and crawlers.', external: true },
    ],
  },
];

export function SitemapPage() {
  useEffect(() => {
    applyPageSeo({
      title: "Sitemap Directory | WebPulse",
      description: "Structured index of WebPulse routes, directory categories, and domain paths.",
      canonicalPath: "/sitemap",
    });
  }, []);

  return (
    <LegalLayout title="Sitemap">
      <div className="sitemap-head">
        <div>
          <h1 style={{ margin: 0 }}>Sitemap &amp; Route Index</h1>
          <p className="muted" style={{ margin: '0.35rem 0 0' }}>
            Structured directory of WebPulse pages, category views, and dynamic <code>/domain/:domain</code> &amp; <code>/gallery/:domain</code> paths.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          <a href="/sitemap.xml" className="wp-btn wp-btn-secondary">sitemap.xml ↗</a>
          <a href="/llms.txt" className="wp-btn wp-btn-secondary">llms.txt ↗</a>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem', marginTop: '1.5rem' }}>
        {ROUTE_GROUPS.map((group) => (
          <section key={group.title}>
            <h2 className="sitemap-group-title">{group.title}</h2>
            <div className="sitemap-grid">
              {group.items.map((item) => (
                <div key={item.path} className="wp-subcard">
                  <div className="card-head-row">
                    {item.path.includes(':') ? (
                      <span className="card-domain-title">{item.label}</span>
                    ) : (
                      <a href={item.path} className="card-domain-title" style={{ textDecoration: 'none' }}>
                        {item.label}
                      </a>
                    )}
                    <code className="path-chip">{item.path}</code>
                  </div>
                  <p className="muted" style={{ marginTop: '0.45rem', marginBottom: 0, fontSize: '0.88rem' }}>
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <div style={{ marginTop: '1.75rem' }}>
        <a href="/" className="wp-btn wp-btn-secondary">← Return to Domain Inspector</a>
      </div>
    </LegalLayout>
  );
}
