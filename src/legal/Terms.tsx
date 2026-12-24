import React, { useEffect } from 'react';
import { applyPageSeo } from '../utils/seo';
import { LegalLayout } from './LegalLayout.tsx';

export function Terms() {
  useEffect(() => {
    applyPageSeo({
      title: "Terms of Service | WebPulse",
      description: "Terms of service for using WebPulse domain forensics and lifecycle verification.",
      canonicalPath: "/terms",
    });
  }, []);

  return (
    <LegalLayout title="Terms of Service">
      <h1>Terms of Service</h1>
      <p className="muted">Last updated: November 2026</p>
      <h2>1. Acceptance of Terms</h2>
      <p>By accessing WebPulse (webpulse.saturumah.net), you agree to these Terms of Service. If you do not agree, please discontinue use of the platform.</p>
      <h2>2. Use of Service</h2>
      <p>
        WebPulse is a public domain forensics and lifecycle verification tool. Results combine live technical probes, public archives, and AI-assisted summaries for informational and research purposes. Do not use the service for unauthorized scanning, abuse, or automated scraping beyond reasonable rate limits.
      </p>
      <h2>3. Disclaimer</h2>
      <p>
        The service is provided &ldquo;as is&rdquo; without warranty of any kind. Lifecycle classifications reflect point-in-time evidence and should be independently verified before making legal, financial, or procurement decisions.
      </p>
      <a href="/" className="wp-btn wp-btn-secondary" style={{ marginTop: '1.5rem' }}>
        ← Return to Domain Inspector
      </a>
    </LegalLayout>
  );
}
