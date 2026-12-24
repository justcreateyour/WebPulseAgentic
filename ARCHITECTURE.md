# WebPulse Architecture

## Overview

**WebPulse** (`https://webpulse.saturumah.net`) is a public domain forensics and service lifecycle inspection platform built with:

- **Frontend:** React 19 + TypeScript + Vite (`src/App.tsx`, `src/main.tsx`, `src/index.css`)
- **API & Server:** Vercel Fullstack serverless functions (`api/*.ts` configured via `vercel.json`), with Express (`server.ts` for local dev, `server-production.ts` as optional standalone runner)
- **Primary Storage:** MongoDB Atlas (`MONGODB_DB_NAME`, default `webpulse`) storing versioned domain records (`ghost_profiles_v2` collection) and verification queues (`verification_flags`, auto-indexed lazily on cold start)
- **Telemetry:** TimescaleDB / TigerData (`lib/tigerdata.ts`, auto-bootstrapped lazily on serverless cold start) for gate decisions, probe evidence, and event rollups
- **AI & Reference Oracles:** Wikipedia API (`lib/wikipedia.ts`), Wayback Machine CDX, RDAP/WHOIS, SerpApi, and multi-tier LLM cascade (`src/agent/index.ts`, `api/conjure.ts`)

## Core Principles

1. **Evidence-First Classification:** DNS, TCP/HTTP reachability, WHOIS/RDAP, Wayback snapshots, and Wikipedia signals are evaluated deterministically before any LLM narrative synthesis.
2. **Refuse-to-Lie Gate:** Conflicting or obstructed signals return an honest `inconclusive` (`422`) status instead of guessing.
3. **Public Transparency & Verification:** Public users inspect the full **Evidence Ledger** and can submit verification flags (`/api/verify-flag`) for admin review on `/admin/verify`.
