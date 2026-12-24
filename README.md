<div align="center">

# WebPulse

**Public Domain Forensics, Lifecycle Verification Engine & Evidence Ledger**

[![License](https://img.shields.io/badge/license-All_Rights_Reserved-0f172a?style=flat-square)](./LICENSE)
[![Stack](https://img.shields.io/badge/stack-React_19_%C2%B7_TypeScript_%C2%B7_Express_%C2%B7_MongoDB_%C2%B7_TimescaleDB-2563eb?style=flat-square)](#architecture--tech-stack)
[![Live](https://img.shields.io/badge/live-webpulse.saturumah.net-059669?style=flat-square)](https://webpulse.saturumah.net)

*Verifying the real-world operational status of web domains through multi-signal network probes, archival evidence, strict Refuse-to-Lie gates, and transparent lifecycle classification.*

</div>

---

## Overview

**WebPulse** inspects public web domains across live network signals and historical archives—combining DNS resolution, RDAP/WHOIS registration state, HTTP/HTTPS liveness checks, parking nameserver/content fingerprinting, Wayback Machine CDX snapshots, and Wikipedia entity verification—to determine whether a service is genuinely active, retired/closed, parked, pivoted, relaunched, unregistered, or inconclusive.

---

## Core Engineering Principles

1. **Refuse-to-Lie Gate Architecture:** Programmatic evidence always precedes generative inference. When signals are contradictory, blocked by WAF/bot challenges, or insufficient, WebPulse refuses to fabricate status and returns an honest `422 inconclusive` state.
2. **Transparent Domain Lifecycle Classification:**
   - **Active (`alive`):** Live domains verified by network reachability and content checks, recorded with real-time footprint evidence.
   - **Retired / Closed (`deceased` / `artifact`):** Defunct domains or closed services documented with archival evidence, Wayback snapshots, and historical summaries.
   - **Parked (`parked`):** Domains resolving to domain-parking or for-sale pages rather than an active product/service.
   - **Pivoted (`pivoted`):** Domains whose original service closed and now host an unrelated offering.
   - **Relaunched (`revived`):** Formerly defunct services relaunched under new ownership.
   - **Unregistered (`unborn`):** Domains with zero DNS, WHOIS, Wayback, Wikipedia, or HTTP trace.
   - **Inconclusive (`unknown` / `422`):** Conflicting or WAF-gated states that cannot be responsibly asserted.
3. **Deterministic Registry Precedence:** Curated registries (**74 retired**, **28 pivoted**, **5 relaunched**, plus verified active allowlists and **24+ parking nameserver patterns**) override ambiguous heuristics.

---

## Architecture & Tech Stack

- **Frontend:** React 19, TypeScript, Vite, clean corporate light-first UI with high-contrast dark mode (`webpulse_theme`) — deployed on **Vercel** (`https://webpulse.saturumah.net`).
- **Backend & APIs:** Vercel Serverless Functions & Node.js/TypeScript (`api/recon.ts`, `api/conjure.ts`, `api/living-narrative.ts`, `api/gallery.ts`, `api/echoes.ts`, `api/whois.ts`, `api/analytics.ts`, `api/wiki.ts`, `api/verify-flag.ts`, `api/admin/verify.ts`) — deployed fullstack on **Vercel** (`https://webpulse.saturumah.net`, with `server.ts` for local dev).
- **Data & Telemetry:**
  - **MongoDB Atlas (`webpulse` database):** Versioned domain verdicts, forensic evidence snapshots, and summary artifacts.
  - **TimescaleDB / TigerData:** Event hypertables, gate decision logs, retention policies, and continuous aggregates (`/api/analytics/trends`).
- **AI Cascade:** Multi-tier LLM fallback (local/cloud Ollama → Gemini / Gemma → OpenRouter → deterministic fallback).
- **Observability:** Sentry instrumentation with diagnostic tagging and noise filtering.

---

## Project Structure

```text
WebPulse/
├── api/                    # Serverless & Express API handlers (recon, conjure, gallery, echoes, whois, wiki, analytics)
├── lib/                    # Persistence, MongoDB, Wikipedia, SEO & TigerData telemetry helpers
├── scripts/                # Regression tests, pre-push verification, smoke tests & domain maintenance
├── src/                    # React 19 SPA (Domain Inspector, Public Directory, Analytics, Architecture, Legal pages)
├── public/                 # Static assets, robots.txt, sitemap.xml & llms.txt
├── ARCHITECTURE.md         # System architecture & data model specification
├── CHANGELOG.md            # Release history
├── SECURITY.md             # Vulnerability reporting & security controls
└── LICENSE                 # Proprietary All-Rights-Reserved License
```

---

## Verification & Scripts

```bash
# Typecheck
npm run lint

# Unit tests
npm test

# Tier 1 static regression check
npx tsx scripts/regression-test.ts

# Smoke check
npx tsx scripts/smoke-test.ts

# Production bundle build
npm run build
```

---

## License & Copyright

**Copyright © 2026 Hardin Parhusip (Jack / setuju — SatuRumah.net). All Rights Reserved.**

See [`LICENSE`](./LICENSE) for full terms.
