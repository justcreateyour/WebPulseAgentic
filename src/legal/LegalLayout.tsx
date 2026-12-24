import React, { useEffect, useState } from 'react';

interface LegalLayoutProps {
  title: string;
  children: React.ReactNode;
}

export function LegalLayout({ title, children }: LegalLayoutProps) {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = window.localStorage.getItem('webpulse_theme');
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.title = `${title} · WebPulse`;
    try {
      window.localStorage.setItem('webpulse_theme', theme);
    } catch {}
  }, [title, theme]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'webpulse_theme' && (e.newValue === 'light' || e.newValue === 'dark')) {
        setTheme(e.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  return (
    <div className={`webpulse-root theme-${theme}`}>
      <header className="site-header">
        <div className="site-header-inner">
          <a href="/" className="nav-brand">
            <span className="brand-badge" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 12h4l3-7 5 14 3-7h5" />
              </svg>
            </span>
            <span>WebPulse</span>
          </a>
          <nav className="nav-links" aria-label="Primary">
            <a href="/" className="nav-link">Inspector</a>
            <a href="/gallery" className="nav-link">Directory</a>
            <a href="/stats" className="nav-link">Analytics</a>
            <a href="/tech" className="nav-link">Architecture</a>
            <a href="/terms" className="nav-link">Terms</a>
            <a href="/privacy" className="nav-link">Privacy</a>
            <a href="/contact" className="nav-link">Contact</a>
            <button
              type="button"
              className="theme-toggle"
              onClick={toggleTheme}
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            >
              {theme === 'light' ? 'Dark' : 'Light'}
            </button>
          </nav>
        </div>
      </header>

      <main className="page-container static-page-wrap">
        <div className="wp-card static-panel">
          {children}
        </div>
      </main>

      <footer className="site-footer" aria-label="Footer navigation">
        <div className="site-footer-inner">
          <span className="footer-brand">WebPulse · SatuRumah</span>
          <div className="footer-links">
            <a href="/">Inspector</a>
            <a href="/gallery">Directory</a>
            <a href="/stats">Analytics</a>
            <a href="/tech">Architecture</a>
            <a href="/terms">Terms</a>
            <a href="/privacy">Privacy</a>
            <a href="/contact">Contact</a>
            <a href="/sitemap">Sitemap</a>
            <a href="https://saturumah.net" target="_blank" rel="noreferrer">SatuRumah.net</a>
            <a href="https://github.com/setuju" target="_blank" rel="noreferrer">GitHub</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
