import './instrument.ts';
/**
 * ┌────────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                      │
 * │  ────────────────────────────────────────────────────────────────────  │
 * │  File      : server.ts                                                 │
 * │  Purpose   : Local dev server (Express + Vite middleware on port 3000) │
 * │  Author    : Jack — Jack[at]SatuRumah[dot]Net                          │
 * │  GitHub    : https://github.com/setuju                                 │
 * │  Website   : https://saturumah.net                                     │
 * │  Created   : 2026-10-26                                                │
 * │  License   : MIT                                                       │
 * └────────────────────────────────────────────────────────────────────────┘
 *
 * @author    Jack <Jack[at]SatuRumah[dot]Net>
 * @created   2026-10-26
 * @package   webpulse
 * @license   MIT
 */

import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { initTigerData } from './lib/tigerdata.ts';
import { createServer as createViteServer } from 'vite';
import reconHandler from './api/recon.ts';
import conjureHandler from './api/conjure.ts';
import echoesHandler from './api/echoes.ts';
import wikiHandler from './api/wiki.ts';
import whoisHandler from './api/whois.ts';
import galleryHandler from './api/gallery.ts';
import analyticsHandler from './api/analytics.ts';
import livingNarrativeHandler from './api/living-narrative.ts';
import verifyFlagHandler from './api/verify-flag.ts';
import adminVerifyHandler from './api/admin/verify.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json());

  // Handle malformed JSON bodies gracefully
  app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({ error: 'Malformed JSON payload.' });
    }
    next(err);
  });

  // API Routes
  app.all('/api/recon', async (req, res) => {
    try {
      await reconHandler(req, res);
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(500).json({ error: err?.message || 'Recon failed' });
      }
    }
  });

  app.all('/api/conjure', async (req, res) => {
    try {
      await conjureHandler(req, res);
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(500).json({ error: err?.message || 'Conjure failed' });
      }
    }
  });

  app.all('/api/echoes', async (req, res) => {
    try {
      await echoesHandler(req, res);
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(500).json({ error: err?.message || 'Echoes failed' });
      }
    }
  });

  // Phase 0: mirror server-production.ts routes for local dev parity
  app.get('/api/wiki', async (req, res) => {
    try { await wikiHandler(req, res); }
    catch (err: any) { if (!res.headersSent) res.status(500).json({ error: err?.message || 'Wiki failed' }); }
  });

  app.get('/api/whois', async (req, res) => {
    try { await whoisHandler(req, res); }
    catch (err: any) { if (!res.headersSent) res.status(500).json({ error: err?.message || 'Whois failed' }); }
  });

  app.get('/api/gallery', async (req, res) => {
    try { await galleryHandler(req, res); }
    catch (err: any) { if (!res.headersSent) res.status(500).json({ error: err?.message || 'Gallery failed' }); }
  });

  app.post('/api/living-narrative', async (req, res) => {
    try { await livingNarrativeHandler(req, res); }
    catch (err: any) { if (!res.headersSent) res.status(500).json({ error: err?.message }); }
  });

  app.get('/api/analytics/trends', async (req, res) => {
    try { await analyticsHandler(req, res); }
    catch (err: any) { if (!res.headersSent) res.status(500).json({ error: err?.message || 'Analytics failed' }); }
  });

  app.post('/api/verify-flag', async (req, res) => {
    try { await verifyFlagHandler(req, res); }
    catch (err: any) { if (!res.headersSent) res.status(500).json({ error: err?.message || 'Verify flag failed' }); }
  });

  app.all('/api/admin/verify', async (req, res) => {
    try { await adminVerifyHandler(req, res); }
    catch (err: any) { if (!res.headersSent) res.status(500).json({ error: err?.message || 'Admin verify failed' }); }
  });

  app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'webpulse-dev' }));

  // Vite integration: middleware mode in dev, static files in prod
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  initTigerData().catch(console.error);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WebPulse server active on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
