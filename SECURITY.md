<!--
┌────────────────────────────────────────────────────────────────────────┐
│  ⌂  SATURUMAH.NET · FILE CONTRACT                                      │
│  ────────────────────────────────────────────────────────────────────  │
│  File      : SECURITY.md                                               │
│  Purpose   : Vulnerability reporting + security best practices         │
│  Author    : Jack — Jack[at]SatuRumah[dot]Net                          │
│  GitHub    : https://github.com/setuju                                 │
│  Website   : https://saturumah.net                                     │
│  Created   : 2026-10-26                                                │
│  License   : All Rights Reserved (Proprietary)                         │
└────────────────────────────────────────────────────────────────────────┘
-->

# Security Policy

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 1.x     | :white_check_mark: |

## Reporting a Vulnerability

**Do not open a public issue for security vulnerabilities.**

Please report vulnerabilities privately by emailing **security@webpulse.saturumah.net** or via GitHub Security Advisories.

Include:

- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Any suggested fix (optional but appreciated)

We aim to respond within **48 hours** and provide a timeline for the fix.

## What's In Scope

- **API endpoints** (`/api/*`) — authentication, rate limiting, input validation, SSRF protection
- **Environment handling** — secrets leakage, injection
- **Dependencies** — known CVEs in `package.json`
- **Content injection** — potential XSS in domain input, HTML parsing, or search references
- **Rate limiting bypass** — per-IP limiter behavior

## Security Best Practices

- **No secrets in code** — all keys via `.env`, never committed
- **Timeout & size limits on all upstream fetches** — no unbounded `fetch()` calls
- **Input sanitization & anti-SSRF** — domain inputs are normalized and private/loopback/internal targets are blocked
- **CORS allowlist** — only `webpulse.saturumah.net` and `localhost` origins are allowed
- **Admin authentication** — protected verification endpoints require environment-configured admin credentials

Thank you for helping keep WebPulse safe.
