/**
 * instrument.ts — single Sentry init for backend (Node.js) runtime.
 * Loaded as the first import of server.ts and server-production.ts.
 * Guarded by Sentry.isInitialized() so repeated loads (HMR, tsx
 * reload) do not double-init.
 *
 * Do NOT call Sentry.init() from api/*.ts — this file owns that.
 */
import 'dotenv/config';
import * as Sentry from '@sentry/node';

if (process.env.SENTRY_DSN && !Sentry.isInitialized()) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.VERCEL_ENV || 'production',
    // Reduced from 1.0: 10% traces is enough for pattern detection
    // and saves ~90% of the 10k/month performance-unit free quota.
    tracesSampleRate: 0.1,
    // Noise from expected degradation + Sentry-internal transport.
    // - Consecutive HTTP: Sentry SDK backpressure (not our bug)
    // - WebSocket closed without opened: browser churn, already
    //   filtered client-side; suppress here for defense-in-depth
    ignoreErrors: [
      /Consecutive HTTP/,
      /WebSocket closed without opened/,
    ],
    // Keep ALL error/fatal levels — never drop real bugs.
    // Sample expected warnings (kind:paranormal from
    // logParanormalTelemetry: GenAI fallback, Ollama timeout,
    // backboard fade, gate refusal) at 1/10 so the trend stays
    // visible without flooding the free tier.
    beforeSend(event) {
      const level = event.level;
      if (level === 'error' || level === 'fatal') return event;
      const tags = event.tags || {};
      if (tags.kind === 'paranormal' && level === 'warning') {
        if (Math.random() > 0.1) return null;
      }
      return event;
    },
  });
}
