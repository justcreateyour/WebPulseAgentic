import React, { useEffect, useRef, useState } from 'react';
import type { SeoNoteItem } from '../utils/seo';

interface DomainFieldNotesProps {
  domain: string;
  apiBase?: string;
  onNotesChange?: (notes: SeoNoteItem[]) => void;
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string | undefined;
      reset?: (widgetId?: string) => void;
    };
  }
}

const TURNSTILE_SITE_KEY = ((import.meta as any).env?.VITE_TURNSTILE_SITE_KEY || '').trim();
const MIN_HUMAN_ELAPSED_MS = 1500;

export const DomainFieldNotes: React.FC<DomainFieldNotesProps> = ({
  domain,
  apiBase = '',
  onNotesChange,
}) => {
  const cleanDomain = domain.trim().toLowerCase();
  const [notes, setNotes] = useState<SeoNoteItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [author, setAuthor] = useState<string>('');
  const [body, setBody] = useState<string>('');
  const [referenceUrl, setReferenceUrl] = useState<string>('');
  const [honeypot, setHoneypot] = useState<string>('');
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const mountedAtRef = useRef<number>(Date.now());
  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    mountedAtRef.current = Date.now();
  }, [cleanDomain]);

  useEffect(() => {
    let active = true;
    if (!cleanDomain) {
      setNotes([]);
      onNotesChange?.([]);
      return;
    }

    setLoading(true);
    setError(null);
    fetch(`${apiBase}/api/notes?domain=${encodeURIComponent(cleanDomain)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok || !data?.ok) {
          setError(data?.error || 'Unable to load field notes.');
          return;
        }
        const list = Array.isArray(data.notes) ? data.notes : [];
        setNotes(list);
        onNotesChange?.(list);
      })
      .catch(() => {
        if (active) setError('Network error while loading field notes.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [cleanDomain, apiBase]);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !cleanDomain) return;
    let cancelled = false;

    const mountWidget = () => {
      if (cancelled || !turnstileContainerRef.current || !window.turnstile?.render) return;
      turnstileContainerRef.current.innerHTML = '';
      turnstileWidgetIdRef.current = window.turnstile.render(turnstileContainerRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: (token: string) => {
          if (!cancelled) setTurnstileToken(token);
        },
        'expired-callback': () => {
          if (!cancelled) setTurnstileToken('');
        },
        'error-callback': () => {
          if (!cancelled) setTurnstileToken('');
        },
      });
    };

    const existingScript = document.querySelector('script[data-cf-turnstile="1"]') as HTMLScriptElement | null;
    if (window.turnstile?.render) {
      mountWidget();
    } else if (existingScript) {
      existingScript.addEventListener('load', mountWidget, { once: true });
    } else {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.setAttribute('data-cf-turnstile', '1');
      script.addEventListener('load', mountWidget, { once: true });
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
      if (existingScript) {
        existingScript.removeEventListener('load', mountWidget);
      }
    };
  }, [cleanDomain]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cleanDomain || submitting) return;

    const elapsedMs = Date.now() - mountedAtRef.current;
    if (elapsedMs < MIN_HUMAN_ELAPSED_MS) {
      setError('Please wait a moment before submitting your note.');
      return;
    }

    if (TURNSTILE_SITE_KEY && !turnstileToken) {
      setError('Please complete the Cloudflare verification check.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await fetch(`${apiBase}/api/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: cleanDomain,
          author,
          body,
          reference_url: referenceUrl,
          _website: honeypot,
          form_elapsed_ms: elapsedMs,
          ...(turnstileToken ? { turnstile_token: turnstileToken } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Could not post field note.');
        return;
      }
      if (data.note) {
        const next = [data.note as SeoNoteItem, ...notes];
        setNotes(next);
        onNotesChange?.(next);
      }
      setBody('');
      setReferenceUrl('');
      setTurnstileToken('');
      mountedAtRef.current = Date.now();
      if (window.turnstile?.reset) {
        try {
          window.turnstile.reset(turnstileWidgetIdRef.current);
        } catch {}
      }
      setSuccessMsg('Field note published.');
    } catch {
      setError('Network error while publishing field note.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!cleanDomain) return null;

  return (
    <section
      id="field-notes"
      aria-labelledby="field-notes-heading"
      className="wp-card"
      style={{ marginTop: '1.5rem', padding: '1.25rem' }}
    >
      <div style={{ marginBottom: '1rem' }}>
        <h2 id="field-notes-heading" style={{ fontSize: '1.1rem', margin: 0 }}>
          Field Notes &amp; Community Dispatches ({notes.length})
        </h2>
        <p className="muted" style={{ fontSize: '0.88rem', marginTop: '0.35rem' }}>
          Contextual observations, archival notes, and lifecycle history for <strong>{cleanDomain}</strong>.
        </p>
      </div>

      {loading ? (
        <p className="muted" style={{ fontSize: '0.88rem' }}>Loading field notes...</p>
      ) : notes.length === 0 ? (
        <p className="muted" style={{ fontSize: '0.88rem' }}>
          No field notes recorded yet for {cleanDomain}. Add the first observation below.
        </p>
      ) : (
        <div style={{ display: 'grid', gap: '0.75rem', marginBottom: '1.25rem' }}>
          {notes.map((note) => (
            <article
              key={note.id}
              id={`note-${note.id}`}
              style={{
                padding: '0.85rem 1rem',
                border: '1px solid rgba(148, 163, 184, 0.25)',
                borderRadius: '0.5rem',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  gap: '0.5rem',
                  fontSize: '0.8rem',
                  marginBottom: '0.4rem',
                }}
              >
                <strong>{note.author || 'Anonymous Researcher'}</strong>
                <time dateTime={note.created_at} className="muted">
                  {new Date(note.created_at).toLocaleString()}
                </time>
              </div>
              <p style={{ margin: 0, fontSize: '0.92rem', lineHeight: 1.55, whiteSpace: 'pre-line' }}>
                {note.body}
              </p>
              {note.reference_url && (
                <p style={{ margin: '0.45rem 0 0', fontSize: '0.8rem' }}>
                  Reference:{' '}
                  <a
                    href={note.reference_url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                  >
                    {note.reference_url}
                  </a>
                </p>
              )}
            </article>
          ))}
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '0.75rem' }}>
        <input
          type="text"
          name="_website"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          style={{ position: 'absolute', left: '-9999px', width: '1px', height: '1px', opacity: 0 }}
        />

        <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.85rem' }}>
            <span>Author / Handle (Optional)</span>
            <input
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              maxLength={60}
              placeholder="Anonymous Researcher"
              className="wp-input"
            />
          </label>

          <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.85rem' }}>
            <span>Reference / Archive URL (Optional)</span>
            <input
              type="url"
              value={referenceUrl}
              onChange={(e) => setReferenceUrl(e.target.value)}
              maxLength={300}
              placeholder="https://web.archive.org/... or https://..."
              className="wp-input"
            />
          </label>
        </div>

        <label style={{ display: 'grid', gap: '0.3rem', fontSize: '0.85rem' }}>
          <span>Field Note</span>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            minLength={10}
            maxLength={1000}
            required
            placeholder="Share historical context, shutdown/relaunched details, or observable evidence..."
            className="wp-input"
            style={{ resize: 'vertical' }}
          />
        </label>

        {TURNSTILE_SITE_KEY && <div ref={turnstileContainerRef} />}

        {error && (
          <p role="alert" style={{ color: '#f87171', fontSize: '0.85rem', margin: 0 }}>
            {error}
          </p>
        )}
        {successMsg && (
          <p role="status" style={{ color: '#4ade80', fontSize: '0.85rem', margin: 0 }}>
            {successMsg}
          </p>
        )}

        <div>
          <button type="submit" disabled={submitting} className="wp-btn wp-btn-primary">
            {submitting ? 'Publishing...' : 'Post Field Note'}
          </button>
        </div>
      </form>
    </section>
  );
};
