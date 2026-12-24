export interface SeoNoteItem {
  id: string;
  author: string;
  body: string;
  reference_url?: string;
  created_at: string;
}

export interface PageSeoOptions {
  title: string;
  description: string;
  canonicalPath: string;
  robots?: string;
  domainContext?: {
    domain: string;
    lifecycleLabel?: string;
    summary?: string;
    notes?: SeoNoteItem[];
  };
}

const SITE_ORIGIN = 'https://webpulse.saturumah.net';

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string) {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function applyPageSeo(opts: PageSeoOptions) {
  if (typeof document === 'undefined') return;
  const cleanPath = opts.canonicalPath.startsWith('/') ? opts.canonicalPath : `/${opts.canonicalPath}`;
  const canonicalUrl = `${SITE_ORIGIN}${cleanPath}`;

  document.title = opts.title;
  upsertMeta('name', 'description', opts.description);
  upsertMeta('name', 'robots', opts.robots || 'index, follow');
  upsertCanonical(canonicalUrl);

  upsertMeta('property', 'og:site_name', 'WebPulse');
  upsertMeta('property', 'og:type', opts.domainContext ? 'article' : 'website');
  upsertMeta('property', 'og:title', opts.title);
  upsertMeta('property', 'og:description', opts.description);
  upsertMeta('property', 'og:url', canonicalUrl);

  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:title', opts.title);
  upsertMeta('name', 'twitter:description', opts.description);

  const jsonLdId = 'webpulse-dynamic-jsonld';
  let script = document.getElementById(jsonLdId) as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = jsonLdId;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }

  const publisher = {
    '@type': 'Organization',
    name: 'WebPulse',
    url: SITE_ORIGIN,
  };

  if (opts.domainContext) {
    const notes = opts.domainContext.notes ?? [];
    const schema = {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: opts.title,
      description: opts.description,
      url: canonicalUrl,
      isPartOf: {
        '@type': 'WebSite',
        name: 'WebPulse',
        url: SITE_ORIGIN,
      },
      publisher,
      about: {
        '@type': 'WebSite',
        name: opts.domainContext.domain,
        url: `https://${opts.domainContext.domain}`,
        description: opts.domainContext.summary || opts.description,
      },
      commentCount: notes.length,
      comment: notes.map((note) => ({
        '@type': 'Comment',
        '@id': `${canonicalUrl}#note-${note.id}`,
        text: note.body,
        dateCreated: note.created_at,
        author: {
          '@type': 'Person',
          name: note.author || 'Anonymous Researcher',
        },
        ...(note.reference_url ? { citation: note.reference_url } : {}),
      })),
    };
    script.textContent = JSON.stringify(schema);
  } else {
    const schema = {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: opts.title,
      description: opts.description,
      url: canonicalUrl,
      publisher,
    };
    script.textContent = JSON.stringify(schema);
  }
}
