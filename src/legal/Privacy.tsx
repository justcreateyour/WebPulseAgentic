import React, { useEffect } from 'react';
import { applyPageSeo } from '../utils/seo';
import { LegalLayout } from './LegalLayout.tsx';

export function Privacy() {
  useEffect(() => {
    applyPageSeo({
      title: "Privacy Policy | WebPulse",
      description: "Privacy policy for WebPulse domain lifecycle inspection and public directory.",
      canonicalPath: "/privacy",
    });
  }, []);

  return (
    <LegalLayout title="Privacy Policy">
      <h1>Privacy Policy</h1>
      <p className="muted">Last updated: November 2026</p>
      <p>
        WebPulse (&ldquo;we&rdquo;, &ldquo;us&rdquo;, or &ldquo;our&rdquo;) operates{' '}
        <strong>webpulse.saturumah.net</strong>. This policy explains what operational data is processed when you inspect domains or browse the Public Directory.
      </p>
      <h2>Data Collection</h2>
      <p>
        No user account is required for public domain inspection. We process requested domain names to perform network, registration, and archival lookups, and collect minimal error telemetry (via Sentry) to maintain service reliability.
      </p>
      <h2>Third-Party Services</h2>
      <p>
        WebPulse queries public infrastructure and archival APIs (including DNS, RDAP/WHOIS, Wayback Machine, Wikipedia, and configured LLM providers) to assemble domain lifecycle reports. We do not sell personal data.
      </p>
      <h2>Contact Us</h2>
      <p>For privacy inquiries, contact Jack at Jack[at]SatuRumah[dot]Net.</p>
      <a href="/" className="wp-btn wp-btn-secondary" style={{ marginTop: '1.5rem' }}>
        ← Return to Domain Inspector
      </a>
    </LegalLayout>
  );
}
