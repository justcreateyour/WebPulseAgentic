import React, { useEffect } from 'react';
import { applyPageSeo } from '../utils/seo';
import { LegalLayout } from './LegalLayout.tsx';

export function Contact() {
  useEffect(() => {
    applyPageSeo({
      title: "Contact | WebPulse",
      description: "Contact information and maintainer details for WebPulse.",
      canonicalPath: "/contact",
    });
  }, []);

  return (
    <LegalLayout title="Contact">
      <h1>Contact</h1>
      <p>WebPulse is maintained by Jack under the SatuRumah ecosystem.</p>
      <ul className="contact-list">
        <li>Email: <a href="mailto:Jack@SatuRumah.Net">Jack[at]SatuRumah[dot]Net</a></li>
        <li>GitHub: <a href="https://github.com/setuju" target="_blank" rel="noreferrer">github.com/setuju</a></li>
        <li>Website: <a href="https://saturumah.net" target="_blank" rel="noreferrer">saturumah.net</a></li>
      </ul>
      <a href="/" className="wp-btn wp-btn-secondary" style={{ marginTop: '1.5rem' }}>
        ← Return to Domain Inspector
      </a>
    </LegalLayout>
  );
}
