/**
 * ┌──────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                    │
 * │  ──────────────────────────────────────────────────────────────────  │
 * │  File      : src/sentry/diegetic.ts                                  │
 * │  Purpose   : Standardized diagnostic messages & Sentry telemetry     │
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

import type * as SentryType from '@sentry/node';

export const DIEGETIC_MESSAGES = {
  CANNOT_DETERMINE: 'Status inconclusive: network and archival signals are conflicting or obstructed.',
  STILL_BREATHING: 'This domain is currently active and responding to live requests.',
  RATE_LIMIT_ETHER: 'Rate limit reached. Please wait a moment before running another inspection.',
  MODEL_FALLBACK_TRIGGERED: 'Primary analysis model unavailable; fallback synthesis was used.',
  SEANCE_SEVERED: 'Inspection interrupted before analysis completed.',
  GHOST_MUTE: 'Audio summary unavailable; text report remains complete.',
  GHOST_UNRECORDED: 'No WHOIS/RDAP registration record was returned for this domain.',
  GHOST_FORGOTTEN: 'No historical snapshot was found in the Wayback Machine archive.',
  GHOST_SILENT: 'Connection reached the host, but the service refused or dropped the request.',
  BACKBOARD_FADED: 'Context memory service was unavailable for this request.',
  THE_ORACLE_IS_SILENT: 'All external AI providers timed out; deterministic evidence summary generated.',
} as const;

export const DIEGETIC = {
  ECONNREFUSED: DIEGETIC_MESSAGES.GHOST_SILENT,
  ETIMEDOUT: 'Connection timed out while waiting for a response from the origin server.',
  ENOTFOUND: 'Domain name could not be resolved via DNS.',
  EHOSTUNREACH: 'Network route to the target host is unreachable.',
  WHOIS_EMPTY: DIEGETIC_MESSAGES.GHOST_UNRECORDED,
  WAYBACK_404: DIEGETIC_MESSAGES.GHOST_FORGOTTEN,
  GEMMA_429: 'Upstream analysis provider is rate-limited. Retrying via fallback.',
  GEMMA_500: 'Upstream analysis provider returned an internal error.',
  ELEVEN_QUOTA: DIEGETIC_MESSAGES.GHOST_MUTE,
  DEFAULT: 'An unexpected network or upstream diagnostic error occurred.',
} as const;

export function diegeticFor(code?: string): string {
  if (!code) return DIEGETIC.DEFAULT;
  const key = code.toUpperCase().replace(/[^A-Z_]/g, '') as keyof typeof DIEGETIC;
  return DIEGETIC[key] || DIEGETIC.DEFAULT;
}

export function logDiagnosticTelemetry(
  Sentry: typeof SentryType | null,
  message: string,
  ctx: {
    system: string;
    errorCode: string;
    domain?: string;
    details?: unknown;
    level?: 'warning' | 'error' | 'info';
  }
) {
  if (!Sentry) return;
  Sentry.captureMessage(message, {
    level: ctx.level ?? 'warning',
    tags: { kind: 'diagnostic', system: ctx.system, code: ctx.errorCode },
    extra: { domain: ctx.domain, details: ctx.details },
  });
}

// Backward-compatible alias during phased backend migration
export const logParanormalTelemetry = logDiagnosticTelemetry;
