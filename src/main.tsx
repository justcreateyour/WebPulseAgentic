/**
 * ┌──────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                    │
 * │  ──────────────────────────────────────────────────────────────────  │
 * │  File      : src/main.tsx                                            │
 * │  Purpose   : React entry point + Sentry SDK initialization           │
 * │  Author    : Jack — Jack[at]SatuRumah[dot]Net                        │
 * │  GitHub    : https://github.com/setuju                               │
 * │  Website   : https://saturumah.net                                   │
 * │  Created   : 2026-10-26                                              │
 * │  License   : MIT                                                     │
 * └──────────────────────────────────────────────────────────────────────┘
 *
 * @author    Jack <Jack[at]SatuRumah[dot]Net>
 * @created   2026-10-26
 * @package   webpulse
 * @license   MIT
 */

import * as Sentry from '@sentry/react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { Privacy } from './legal/Privacy.tsx';
import { Terms } from './legal/Terms.tsx';
import { Contact } from './legal/Contact.tsx';
import { SitemapPage } from './pages/SitemapPage.tsx';
import './index.css';

const SENTRY_DSN =
  import.meta.env.VITE_SENTRY_DSN ||
  'https://e01cd7033f2cb29ec780f6de0773e098@o4512340682997760.ingest.us.sentry.io/4512340701216768';

if (!Sentry.isInitialized()) {
  Sentry.init({
    dsn: SENTRY_DSN,
    environment: import.meta.env.MODE || 'production',
    release: 'webpulse@1.0.0',
    tracesSampleRate: 0.1,
    integrations: [
      Sentry.browserTracingIntegration(),
    ],
    tracePropagationTargets: ['localhost', /^\/api/, /^https:\/\/.*\/api/],
    beforeSend(event) {
      const messages = (event.exception?.values ?? []).map((v) => String(v.value ?? '')).join(' ');
      const noisyPatterns = [
        'ResizeObserver',
        'WebSocket closed',
        'WebSocket is closed',
        'ws://localhost',
        'ws://127.0.0.1',
        '[vite] connecting',
        '[vite] disconnected',
      ];
      if (noisyPatterns.some((p) => messages.includes(p))) {
        return null;
      }
      return event;
    },
  });
}

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root not found in index.html');
}

const rawPath = window.location.pathname;
const normalizedPath = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
const galleryCatDomainMatch = normalizedPath.match(/^\/gallery\/(alive|dead|artifact|unborn|parked|pivoted|revived)\/([^/?#]+)$/i);
if (galleryCatDomainMatch && galleryCatDomainMatch[1] && galleryCatDomainMatch[2]) {
  try {
    const cat = decodeURIComponent(galleryCatDomainMatch[1]).trim().toLowerCase();
    const dom = decodeURIComponent(galleryCatDomainMatch[2]).trim().toLowerCase();
    if (typeof window !== 'undefined') {
      (window as any).__WEBPULSE_INITIAL_GALLERY_CATEGORY__ = cat;
      (window as any).__WEBPULSE_INITIAL_GALLERY_DOMAIN__ = dom;
    }
  } catch {}
}
const galleryCatOnlyMatch = !galleryCatDomainMatch && normalizedPath.match(/^\/gallery\/(alive|dead|artifact|unborn|parked|pivoted|revived)$/i);
if (galleryCatOnlyMatch && galleryCatOnlyMatch[1]) {
  try {
    const cat = decodeURIComponent(galleryCatOnlyMatch[1]).trim().toLowerCase();
    if (typeof window !== 'undefined') {
      (window as any).__WEBPULSE_INITIAL_GALLERY_CATEGORY__ = cat;
    }
  } catch {}
}
const galleryDomainMatch = normalizedPath.match(/^\/gallery\/([^/?#]+)$/i);
if (galleryDomainMatch && galleryDomainMatch[1]) {
  try {
    const decodedGalleryDomain = decodeURIComponent(galleryDomainMatch[1]).trim().toLowerCase();
    if (decodedGalleryDomain && typeof window !== 'undefined') {
      (window as any).__WEBPULSE_INITIAL_GALLERY_DOMAIN__ = decodedGalleryDomain;
      document.title = `${decodedGalleryDomain} — WebPulse Directory`;
    }
  } catch {
    // Ignore malformed URI segment
  }
}
const domainMatch = normalizedPath.match(/^\/domain\/([^/?#]+)$/i);
if (domainMatch && domainMatch[1]) {
  try {
    const decodedDomain = decodeURIComponent(domainMatch[1]).trim().toLowerCase();
    if (decodedDomain && typeof window !== 'undefined') {
      (window as any).__WEBPULSE_INITIAL_DOMAIN__ = decodedDomain;
      document.title = `${decodedDomain} — WebPulse Inspector`;
    }
  } catch {
    // Ignore malformed URI segment
  }
}

const RootComponent =
  normalizedPath === '/privacy' ? Privacy :
  normalizedPath === '/terms'   ? Terms :
  normalizedPath === '/contact' ? Contact :
  normalizedPath === '/sitemap' ? SitemapPage :
  App;

createRoot(container).render(<RootComponent />);
