/**
 * ┌───────────────────────────────────────────────────────────────────────────┐
 * │  ⌂  SATURUMAH.NET · FILE CONTRACT                                         │
 * │  ───────────────────────────────────────────────────────────────────────  │
 * │  File      : src/App.tsx                                                  │
 * │  Purpose   : WebPulse SPA — Domain Inspector, Evidence Ledger, Directory, │
 * │              Analytics & Architecture views                               │
 * │  Author    : Jack — Jack[at]SatuRumah[dot]Net                             │
 * │  GitHub    : https://github.com/setuju                                    │
 * │  Website   : https://saturumah.net                                        │
 * │  Created   : 2026-10-26                                                   │
 * │  License   : MIT                                                          │
 * └───────────────────────────────────────────────────────────────────────────┘
 *
 * @author    Jack <Jack[at]SatuRumah[dot]Net>
 * @created   2026-10-26
 * @package   webpulse
 * @license   MIT
 */

import React, { useState, useRef, useEffect } from 'react';
import { DomainFieldNotes } from './components/DomainFieldNotes';
import { applyPageSeo, type SeoNoteItem } from './utils/seo';
import { DIEGETIC_MESSAGES } from './sentry/diegetic.ts';
import { parseWikiExtract, extractWikiEra } from './utils/wikiParser.ts';

// API base — empty string = relative same-origin (Vercel Fullstack). Set VITE_API_BASE only if overriding origin.
const API_BASE = ((import.meta.env.VITE_API_BASE || import.meta.env.VITE_API_URL) as string | undefined)?.replace(/\/$/, '') || '';

// ─── Types ─────────────────────────────────────────────────────────
interface ReconFootprint {
  domain: string;
  target: string;
  dns: { resolved: boolean; addresses: string[]; error: string | null };
  ping: { alive: boolean; latencyMs: number | null; errorCode: string | null; diegeticStatus: string };
  whois: {
    status: 'active' | 'expired' | 'unregistered' | 'error';
    registrar?: string;
    creationDate?: string;
    expirationDate?: string;
    rawSnippet?: string;
    diegeticNotice?: string;
    nameservers?: string[];
  };
  wayback: {
    hasSnapshot: boolean;
    closestTimestamp?: string;
    earliestTimestamp?: string;
    lastAliveTimestamp?: string;
    snapshotUrl?: string;
    status?: number;
    error?: string | null;
    diegeticNotice?: string;
  };
  memory?: {
    remembered: boolean;
    lastSeen?: string;
  };
  timestamp: string;
  _savedAt?: string;
  lifeStatus?: 'alive' | 'deceased' | 'unborn' | 'unknown';
  serviceType?: 'alive' | 'artifact' | 'pivoted' | 'revived' | 'parked' | 'unknown';
  serviceReason?: string;
  scoldingMessage?: string;
  http?: { alive?: boolean; status?: number | null };
  realityCheck?: {
    outcome?: string;
    httpStatus?: number | null;
    title?: string;
    bodySnippet?: string;
    matchedSignals?: string[];
    durationMs?: number;
  } | null;
  wikiClosure?: {
    closed?: boolean;
    year?: number;
    evidence?: string;
    source?: string;
  } | null;
  dbComparison?: { source?: string; comparedWithDb?: boolean; matchesDb?: boolean };
  adminVerified?: boolean;
  searchCount?: number;
}

interface DomainProfile {
  original_purpose: string;
  last_seen_year: number | string;
  cause_of_death: string;
  emotional_state: string;
  one_sensory_detail: string;
  founded_year?: number | string;
  is_alive?: boolean;
}

interface TierAttempt {
  tier: string;
  provider: string;
  model: string;
  status: 'success' | 'timeout' | 'failed' | 'skipped';
  durationMs: number;
  error?: string;
}

interface InspectionResult {
  profile: DomainProfile | null;
  narrative: string;
  living_narrative?: string | null;
  saved_at?: string;
  lifeStatus?: string;
  searchCount?: number;
  audio: string | null;
  audioError?: string | null;
  models?: { profile: string; narrative: string };
  tiers?: TierAttempt[];
  notices: string[];
  continuity: { remembered: boolean };
  timestamp: string;
}

interface RecentDomain {
  domain: string;
  year: string;
  state: string;
}

interface DirectoryRecord {
  domain: string;
  lifeStatus?: string;
  serviceType: 'alive' | 'artifact' | 'pivoted' | 'revived' | 'parked' | 'unknown';
  reason: string;
  searchCount?: number;
  adminVerified?: boolean;
  producedAt: string | null;
  lastSearchedAt?: string | null;
  sensoryDetail: string;
  narrativeSnippet: string;
}

type VerificationClaimType =
  | 'retired_closed'
  | 'active'
  | 'parked'
  | 'pivoted'
  | 'relaunched'
  | 'needs_review';

interface VerificationFlagItem {
  flagId: string;
  domain: string;
  claimedStatus: VerificationClaimType;
  evidenceUrl?: string;
  notes: string;
  reporterLabel?: string;
  currentDetectedStatus?: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  adminDecision?: {
    lifeStatus: string;
    serviceType: string;
    reason: string;
    note?: string;
  };
}

interface AdminEvidencePayload {
  domain: string;
  dbRecord: {
    status: string;
    verdict: { life_status: string; service_type: string; confidence: string; reason: string } | null;
    adminVerification: { verified: boolean; verified_at: string; verified_by: string; note?: string } | null;
    verifiedAt: string | null;
    rawFootprint: any;
  } | null;
  realityCheck: {
    outcome: string;
    httpStatus: number | null;
    finalUrl?: string;
    title?: string;
    bodySnippet?: string;
    matchedSignals: string[];
    durationMs: number;
    error?: string;
  } | null;
  wikipedia: {
    title: string;
    description?: string;
    url: string;
    extract: string;
    closure?: {
      closed: boolean;
      year?: number;
      evidence: string;
      source: string;
    } | null;
  } | null;
}

interface WikiReferenceData {
  title: string;
  description?: string;
  extract: string;
  paragraphs: string[];
  url: string;
  thumbnail?: string;
  era?: string | null;
}

interface SearchReferenceItem {
  title: string;
  link: string;
  snippet: string;
  source?: string;
}

const SAMPLE_DOMAINS = [
  { domain: 'geocities.com', era: '1994–2009', label: 'Web Hosting Archive' },
  { domain: 'friendster.com', era: '2002–2015', label: 'Social Network' },
  { domain: 'vine.co', era: '2012–2017', label: 'Short-Form Video' },
  { domain: 'pets.com', era: '1998–2000', label: 'Dot-Com Retail' },
  { domain: 'myspace.com', era: '2003–Present', label: 'Pivoted Platform' },
  { domain: 'clubpenguin.com', era: '2005–2017', label: 'Virtual World' },
  { domain: 'megaupload.com', era: '2005–2012', label: 'File Hosting' },
  { domain: 'grooveshark.com', era: '2006–2015', label: 'Music Streaming' },
  { domain: 'sixdegrees.com', era: '1997–2001', label: 'Early Social' },
  { domain: 'boo.com', era: '1998–2000', label: 'E-Commerce' },
  { domain: 'angelfire.com', era: '1996–Present', label: 'Legacy Hosting' },
  { domain: 'github.com', era: 'Active', label: 'Live Platform' },
];

type LifecycleTone =
  | 'active'
  | 'retired'
  | 'parked'
  | 'pivoted'
  | 'relaunched'
  | 'unregistered'
  | 'inconclusive';

function getLifecycleMeta(lifeStatus?: string, serviceType?: string): { label: string; tone: LifecycleTone } {
  const ls = (lifeStatus || '').toLowerCase();
  const st = (serviceType || '').toLowerCase();

  if (ls === 'unborn' || st === 'unborn') return { label: 'Unregistered', tone: 'unregistered' };
  if (ls === 'unknown' || st === 'unknown') return { label: 'Inconclusive', tone: 'inconclusive' };
  if (st === 'parked') return { label: 'Parked', tone: 'parked' };
  if (st === 'pivoted') return { label: 'Pivoted', tone: 'pivoted' };
  if (st === 'revived') return { label: 'Relaunched', tone: 'relaunched' };
  if (ls === 'alive' || st === 'alive') return { label: 'Active', tone: 'active' };
  if (ls === 'deceased' || st === 'artifact' || st === 'dead') return { label: 'Retired / Closed', tone: 'retired' };
  return { label: 'Inconclusive', tone: 'inconclusive' };
}

function useWikiReference(domain: string, enabled: boolean) {
  const [fragment, setFragment] = useState<WikiReferenceData | null>(null);
  const [loading, setLoading] = useState(false);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!enabled || !domain) return;
    setTried(false);
    setFragment(null);
    setLoading(true);

    const cleanDomain = domain.replace(/^www\./, '');

    (async () => {
      try {
        const res = await fetch(API_BASE + '/api/wiki?title=' + encodeURIComponent(cleanDomain));
        if (!res.ok) {
          setTried(true);
          return;
        }
        const data = await res.json();
        if (!data || !data.ok || !data.extract) {
          setTried(true);
          return;
        }

        const rawText: string = data.extract;
        const parsedParagraphs = parseWikiExtract(rawText);
        const derivedEra = extractWikiEra(rawText);
        if (!rawText || parsedParagraphs.length === 0) {
          setTried(true);
          return;
        }

        setFragment({
          title: data.title || cleanDomain,
          description: data.description || 'Historical Internet Service Record',
          extract: rawText,
          paragraphs: parsedParagraphs,
          url: data.url || ('https://en.wikipedia.org/wiki/' + encodeURIComponent(cleanDomain)),
          thumbnail: data.thumbnail,
          era: derivedEra,
        });
      } catch {
        // Ignore network errors
      } finally {
        setLoading(false);
        setTried(true);
      }
    })();
  }, [domain, enabled]);

  return { fragment, loading, tried };
}

function useSearchReferences(domain: string, enabled: boolean) {
  const [items, setItems] = useState<SearchReferenceItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled || !domain) return;
    setLoading(true);
    fetch(API_BASE + '/api/echoes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain }),
    })
      .then((res) => (res.ok ? res.json() : { echoes: [] }))
      .then((data) => setItems(data.echoes || []))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [domain, enabled]);

  return { items, loading };
}

// ─── Main App ──────────────────────────────────────────────────────
export default function App() {
  const [domainInput, setDomainInput] = useState('');
  const [isInspecting, setIsInspecting] = useState(false);
  const [stage, setStage] = useState<
    'idle' | 'recon' | 'analysis' | 'result' | 'unborn' | 'error' | 'gallery' | 'galleryDetail' | 'stats' | 'tech' | 'adminVerify'
  >('idle');
  const [streamLines, setStreamLines] = useState<string[]>([]);
  const [footprint, setFootprint] = useState<ReconFootprint | null>(null);
  const [inspectionResult, setInspectionResult] = useState<InspectionResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [showPipelineLogs, setShowPipelineLogs] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [recentDomains, setRecentDomains] = useState<RecentDomain[]>([]);
  const [directoryItems, setDirectoryItems] = useState<DirectoryRecord[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState<boolean>(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [directoryNotice, setDirectoryNotice] = useState<string | null>(null);
  const [selectedDirectoryDomain, setSelectedDirectoryDomain] = useState<string | null>(null);
  const [domainNotes, setDomainNotes] = useState<SeoNoteItem[]>([]);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = window.localStorage.getItem('webpulse_theme');
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      try {
        window.localStorage.setItem('webpulse_theme', next);
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    try {
      const stored = localStorage.getItem('webpulse_visited');
      if (stored) {
        setRecentDomains(JSON.parse(stored));
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (stage === 'recon') {
      document.title = `Probing ${footprint?.domain || domainInput} · WebPulse`;
    } else if (stage === 'analysis') {
      document.title = `Analyzing ${footprint?.domain || domainInput} · WebPulse`;
    } else if (stage === 'result') {
      document.title = `${footprint?.domain || 'Domain Report'} · WebPulse`;
    } else if (stage === 'gallery' || stage === 'galleryDetail') {
      document.title = `Public Directory · WebPulse`;
    } else if (stage === 'stats') {
      document.title = `Analytics · WebPulse`;
    } else if (stage === 'tech') {
      document.title = `Architecture · WebPulse`;
    } else if (stage === 'adminVerify') {
      document.title = `Admin Verify · WebPulse`;
    } else {
      document.title = 'WebPulse — Domain Lifecycle & Service Status Inspector';
    }
  }, [stage, footprint?.domain, domainInput]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const activeDomain = (footprint?.domain || domainInput || '').trim().toLowerCase();
    if ((stage === 'recon' || stage === 'analysis' || stage === 'result') && activeDomain) {
      const targetPath = `/domain/${encodeURIComponent(activeDomain)}`;
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ domain: activeDomain }, '', targetPath);
      }
    } else if (stage === 'idle' && window.location.pathname.startsWith('/domain/')) {
      window.history.pushState({}, '', '/');
    }
  }, [stage, footprint?.domain, domainInput]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const initialDomain = (window as any).__WEBPULSE_INITIAL_DOMAIN__;
    if (initialDomain && typeof initialDomain === 'string') {
      (window as any).__WEBPULSE_INITIAL_DOMAIN__ = null;
      setDomainInput(initialDomain);
      void handleInspect(initialDomain, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pushStream = (line: string) => setStreamLines((prev) => [...prev.slice(-6), line]);

  const handleInspect = async (targetDomain?: string, force = false) => {
    const cleanTarget = targetDomain || domainInput;
    const domain = cleanTarget
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '');
    if (!domain) return;

    const isPreset = SAMPLE_DOMAINS.some((r) => r.domain === domain);
    const shouldForce = force || isPreset;

    if (isInspecting) return;
    setIsInspecting(true);
    setStage('recon');
    setErrorMessage(null);
    setErrorCode(null);
    setFootprint(null);
    setInspectionResult(null);
    setStreamLines([]);
    setIsPlayingAudio(false);
    pushStream(`Starting network & archival inspection for ${domain}`);

    try {
      let reconData: ReconFootprint;
      const res = await fetch(API_BASE + '/api/recon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        if (res.status === 400) {
          throw new Error(errData.error || 'Invalid domain or IP address format.');
        }
        if (res.status === 429) {
          throw Object.assign(new Error(errData.error || DIEGETIC_MESSAGES.RATE_LIMIT_ETHER), {
            code: 'RATE_LIMIT_ETHER',
          });
        }
        if (res.status === 422) {
          const code =
            errData.error === 'still_breathing'
              ? 'STILL_BREATHING'
              : errData.error === 'cannot_determine'
              ? 'CANNOT_DETERMINE'
              : null;
          const detail = errData.reason || errData.error || 'Insufficient or conflicting evidence.';
          throw Object.assign(new Error(detail), { code });
        }
        throw new Error(errData.error || errData.details || `Recon failed (${res.status})`);
      }

      reconData = await res.json();
      setFootprint(reconData);

      if ((reconData as any)?.unborn || reconData?.lifeStatus === 'unborn') {
        pushStream('No DNS, WHOIS, Wayback, or HTTP records found (unregistered).');
        setStage('unborn');
        setIsInspecting(false);
        return;
      }

      pushStream(`DNS: ${reconData.dns.resolved ? 'resolved' : 'unresolved'}`);
      pushStream(`TCP/HTTP probe: ${reconData.ping.alive ? 'reachable' : reconData.ping.errorCode || 'unreachable'}`);
      pushStream(
        reconData.wayback.hasSnapshot
          ? `Wayback archive: snapshot ${reconData.wayback.closestTimestamp?.slice(0, 4) || 'found'}`
          : 'Wayback archive: no snapshot'
      );

      setStage('analysis');
      pushStream('Compiling lifecycle report & evidence summary…');

      const conjureRes = await fetch(API_BASE + '/api/conjure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ footprint: reconData, force: shouldForce }),
      });

      if (!conjureRes.ok) {
        const errData = await conjureRes.json().catch(() => ({}));
        let fullMsg = errData.error || errData.details || `Analysis failed (${conjureRes.status})`;
        if (errData?.evidence) {
          fullMsg += ` [WHOIS: ${errData.evidence.whoisStatus}, Wayback: ${errData.evidence.waybackYear}]`;
        }
        const isUncertain = errData?.error === 'cannot_determine' || errData?.error === 'still_breathing';
        throw Object.assign(new Error(fullMsg), { code: isUncertain ? 'CANNOT_DETERMINE' : null });
      }

      const reportData: InspectionResult = await conjureRes.json();
      setInspectionResult(reportData);
      setStage('result');
      setIsInspecting(false);

      try {
        const isAliveResp = reportData?.lifeStatus === 'alive' || reportData?.profile === null;
        const year = isAliveResp
          ? 'Active'
          : String(
              reconData.wayback.closestTimestamp?.slice(0, 4) ||
                reportData?.profile?.last_seen_year ||
                'N/A'
            );
        const state = isAliveResp ? 'active' : reconData.serviceType || 'retired';
        setRecentDomains((prev) => {
          const filtered = prev.filter((g) => g.domain !== domain);
          const updated = [{ domain, year, state }, ...filtered].slice(0, 6);
          localStorage.setItem('webpulse_visited', JSON.stringify(updated));
          return updated;
        });
      } catch {}
    } catch (err: any) {
      setStage('error');
      setIsInspecting(false);
      setErrorMessage(err?.message || DIEGETIC_MESSAGES.SEANCE_SEVERED);
      setErrorCode(err?.code || null);
      pushStream(`Error: ${err?.message || 'Inspection interrupted.'}`);
    }
  };

  const reset = () => {
    setStage('idle');
    setInspectionResult(null);
    setFootprint(null);
    setErrorMessage(null);
    setErrorCode(null);
    setStreamLines([]);
    setDomainInput('');
    setIsPlayingAudio(false);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const loadDirectoryRecords = async () => {
    setDirectoryLoading(true);
    setDirectoryError(null);
    setDirectoryNotice(null);
    try {
      const r = await fetch(API_BASE + '/api/gallery?limit=250');
      if (!r.ok) throw new Error(`Directory request failed (${r.status})`);
      const d: any = await r.json();
      if (!d?.ok) throw new Error(d?.error || 'directory_failed');
      if (d?.degraded) {
        setDirectoryNotice(d?.notice || 'Database storage is temporarily unavailable.');
      }
      const list = Array.isArray(d.ghosts) ? d.ghosts : [];
      setDirectoryItems(list);
      return list;
    } catch (e: any) {
      setDirectoryError(e?.message || 'Unable to load Public Directory');
      return [];
    } finally {
      setDirectoryLoading(false);
    }
  };

  const openDirectory = () => {
    setSelectedDirectoryDomain(null);
    setStage('gallery');
    void loadDirectoryRecords();
  };

  const openAnalytics = () => {
    setSelectedDirectoryDomain(null);
    setStage('stats');
    void loadDirectoryRecords();
  };

  const openArchitecture = () => {
    setStage('tech');
  };

  const openAdminVerify = () => {
    setStage('adminVerify');
  };

  const openDirectoryDetail = (domain: string) => {
    const clean = domain.trim().toLowerCase();
    if (!clean) return;
    setSelectedDirectoryDomain(clean);
    setStage('galleryDetail');
    if (typeof window !== 'undefined') {
      const target = `/gallery/${encodeURIComponent(clean)}`;
      if (window.location.pathname !== target) window.history.pushState({ galleryDomain: clean }, '', target);
    }
    if (directoryItems.length === 0) void loadDirectoryRecords();
  };


  useEffect(() => {
    const dom = (footprint?.domain || domainInput || '').trim().toLowerCase();
    if (stage === 'adminVerify') {
      applyPageSeo({
        title: 'Admin Verification Console | WebPulse',
        description: 'Review domain lifecycle flags and verification evidence in WebPulse.',
        canonicalPath: '/admin/verify',
        robots: 'noindex, nofollow',
      });
      return;
    }
    if (stage === 'gallery') {
      applyPageSeo({
        title: 'Public Directory — Indexed Domain Lifecycles | WebPulse',
        description: 'Browse indexed domains grouped by lifecycle status and service classification on WebPulse.',
        canonicalPath: window.location.pathname || '/gallery',
      });
      return;
    }
    if (stage === 'stats') {
      applyPageSeo({
        title: 'Lifecycle Analytics & Telemetry | WebPulse',
        description: 'Explore domain lifecycle distributions, status ratios, and inspection trends on WebPulse.',
        canonicalPath: '/stats',
      });
      return;
    }
    if (stage === 'tech') {
      applyPageSeo({
        title: 'Architecture & Verification Pipeline | WebPulse',
        description: 'Technical overview of WebPulse domain reconnaissance, archive checks, and lifecycle classification.',
        canonicalPath: '/tech',
      });
      return;
    }
    if (stage === 'galleryDetail' && selectedDirectoryDomain) {
      const d = selectedDirectoryDomain.trim().toLowerCase();
      applyPageSeo({
        title: `${d} — Directory Record & Field Notes | WebPulse`,
        description: `Stored lifecycle record, archival signals, and community field notes for ${d} on WebPulse.`,
        canonicalPath: `/gallery/${encodeURIComponent(d)}`,
        domainContext: {
          domain: d,
          summary: inspectionResult?.narrative || inspectionResult?.living_narrative || `Lifecycle record and field notes for ${d}`,
          notes: domainNotes,
        },
      });
      return;
    }
    if ((stage === 'result' || stage === 'recon' || stage === 'analysis') && dom) {
      const statusLabel = inspectionResult?.lifeStatus ? ` (${inspectionResult.lifeStatus})` : '';
      applyPageSeo({
        title: `${dom}${statusLabel} — Domain Inspector & Field Notes | WebPulse`,
        description: inspectionResult?.narrative || inspectionResult?.living_narrative || `Lifecycle inspection, archive history, and field notes for ${dom} on WebPulse.`,
        canonicalPath: `/domain/${encodeURIComponent(dom)}`,
        domainContext: {
          domain: dom,
          lifecycleLabel: inspectionResult?.lifeStatus,
          summary: inspectionResult?.narrative || inspectionResult?.living_narrative || undefined,
          notes: domainNotes,
        },
      });
      return;
    }
    applyPageSeo({
      title: 'WebPulse — Domain Lifecycle Intelligence & Inspector',
      description: 'Inspect domain lifecycle status, archival snapshots, Wikipedia context, and community field notes.',
      canonicalPath: '/',
    });
  }, [stage, domainInput, footprint?.domain, inspectionResult, selectedDirectoryDomain, domainNotes]);

  // Direct route initialization (/gallery, /gallery/:domain, /stats, /tech, /admin/verify) + popstate
  useEffect(() => {
    const syncRoute = () => {
      const p = window.location.pathname.replace(/\/+$/, '') || '/';
      const gMatch = p.match(/^\/gallery\/([^/?#]+)$/i);
      const initGalleryDom = (window as any).__WEBPULSE_INITIAL_GALLERY_DOMAIN__;
      if (p === '/admin/verify') {
        openAdminVerify();
      } else if (gMatch && gMatch[1]) {
        openDirectoryDetail(decodeURIComponent(gMatch[1]));
      } else if (initGalleryDom) {
        (window as any).__WEBPULSE_INITIAL_GALLERY_DOMAIN__ = null;
        openDirectoryDetail(String(initGalleryDom));
      } else if (p === '/gallery') {
        openDirectory();
      } else if (p === '/stats') {
        openAnalytics();
      } else if (p === '/tech') {
        openArchitecture();
      } else if (p === '/') {
        setStage('idle');
      }
    };
    syncRoute();
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleAudio = () => {
    if (!audioRef.current) return;
    if (isPlayingAudio) {
      audioRef.current.pause();
      setIsPlayingAudio(false);
    } else {
      audioRef.current.play().catch(() => {});
      setIsPlayingAudio(true);
    }
  };

  const navTo = (path: string, action: () => void) => (e: React.MouseEvent) => {
    e.preventDefault();
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    action();
  };

  return (
    <div className={`webpulse-root theme-${theme}`} data-stage={stage}>
      <header className="site-header">
        <div className="site-header-inner">
          <a href="/" className="nav-brand" onClick={navTo('/', reset)}>
            <span className="brand-badge" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 12h4l3-7 5 14 3-7h5" />
              </svg>
            </span>
            <span>WebPulse</span>
          </a>

          <nav className="nav-links" aria-label="Primary">
            <a
              href="/"
              className={`nav-link ${stage === 'idle' || stage === 'recon' || stage === 'analysis' || stage === 'result' ? 'active' : ''}`}
              onClick={navTo('/', reset)}
            >
              Inspector
            </a>
            <a
              href="/gallery"
              className={`nav-link ${stage === 'gallery' || stage === 'galleryDetail' ? 'active' : ''}`}
              onClick={navTo('/gallery', openDirectory)}
            >
              Directory
            </a>
            <a
              href="/stats"
              className={`nav-link ${stage === 'stats' ? 'active' : ''}`}
              onClick={navTo('/stats', openAnalytics)}
            >
              Analytics
            </a>
            <a
              href="/tech"
              className={`nav-link ${stage === 'tech' ? 'active' : ''}`}
              onClick={navTo('/tech', openArchitecture)}
            >
              Architecture
            </a>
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

      <div className="page-container">
        {stage === 'idle' ? (
          <InspectorHome
            domainInput={domainInput}
            setDomainInput={setDomainInput}
            onSubmit={() => handleInspect(domainInput, false)}
            onSample={(d) => {
              setDomainInput(d);
              void handleInspect(d, true);
            }}
            inputRef={inputRef}
            recentDomains={recentDomains}
          />
        ) : stage === 'unborn' ? (
          <main className="wp-card progress-card" style={{ textAlign: 'center' }}>
            <span className="status-badge tone-unregistered">Unregistered</span>
            <h1 className="report-domain-title" style={{ marginTop: '0.85rem' }}>
              {footprint?.domain || domainInput}
            </h1>
            <p className="narrative-prose" style={{ marginTop: '0.85rem' }}>
              {footprint?.scoldingMessage ||
                `No DNS, WHOIS/RDAP, Wayback Machine, Wikipedia, or HTTP records were detected for ${footprint?.domain || domainInput}.`}
            </p>
            <div style={{ marginTop: '1.5rem' }}>
              <button className="wp-btn wp-btn-secondary" onClick={reset}>
                ← Inspect Another Domain
              </button>
            </div>
          </main>
        ) : stage === 'recon' || stage === 'analysis' ? (
          <InspectionProgress stage={stage} domain={footprint?.domain || domainInput} lines={streamLines} />
        ) : stage === 'result' && inspectionResult && inspectionResult.lifeStatus === 'alive' ? (
          <div>
            <ActiveDomainView
            domain={footprint?.domain || ''}
            result={inspectionResult}
            footprint={footprint}
            onReset={reset}
          />
            <DomainFieldNotes domain={footprint?.domain || domainInput || ''} apiBase={API_BASE} onNotesChange={setDomainNotes} />
          </div>
        ) : stage === 'result' && inspectionResult ? (
          <div>
            <DomainReportView
            domain={footprint?.domain || ''}
            result={inspectionResult}
            footprint={footprint}
            isPlaying={isPlayingAudio}
            toggleAudio={toggleAudio}
            audioRef={audioRef}
            setIsPlayingAudio={setIsPlayingAudio}
            showPipelineLogs={showPipelineLogs}
            setShowPipelineLogs={setShowPipelineLogs}
            onReset={reset}
            recentDomains={recentDomains}
          />
            <DomainFieldNotes domain={footprint?.domain || domainInput || ''} apiBase={API_BASE} onNotesChange={setDomainNotes} />
          </div>
        ) : stage === 'gallery' ? (
          <DirectoryScreen
            items={directoryItems}
            loading={directoryLoading}
            error={directoryError}
            notice={directoryNotice}
            onClose={() => {
              if (window.location.pathname === '/gallery') window.history.replaceState({}, '', '/');
              setStage('idle');
            }}
            onSelect={(domain: string) => openDirectoryDetail(domain)}
            onOpenStats={() => {
              if (window.location.pathname !== '/stats') window.history.pushState({}, '', '/stats');
              setStage('stats');
            }}
            onRetry={openDirectory}
          />
        ) : stage === 'stats' ? (
          <AnalyticsScreen
            items={directoryItems}
            loading={directoryLoading}
            error={directoryError}
            notice={directoryNotice}
            onSelectDomain={(domain: string) => openDirectoryDetail(domain)}
            onOpenDirectory={() => {
              if (window.location.pathname !== '/gallery') window.history.pushState({}, '', '/gallery');
              openDirectory();
            }}
            onClose={() => {
              if (window.location.pathname === '/stats') window.history.replaceState({}, '', '/');
              setStage('idle');
            }}
            onRetry={openAnalytics}
          />
        ) : stage === 'galleryDetail' ? (
          <div>
            <DirectoryDetailScreen
              domain={selectedDirectoryDomain || ''}
              item={directoryItems.find((g) => g.domain === selectedDirectoryDomain) || null}
              loading={directoryLoading}
              onBackDirectory={() => {
                if (window.location.pathname !== '/gallery') window.history.pushState({}, '', '/gallery');
                openDirectory();
              }}
              onInspectLive={(dom: string) => {
                if (window.location.pathname !== `/domain/${encodeURIComponent(dom)}`) {
                  window.history.pushState({}, '', `/domain/${encodeURIComponent(dom)}`);
                }
                setDomainInput(dom);
                void handleInspect(dom, true);
              }}
              onClose={() => {
                if (window.location.pathname.startsWith('/gallery/')) window.history.replaceState({}, '', '/');
                setStage('idle');
              }}
            />
            <DomainFieldNotes
              domain={selectedDirectoryDomain || ''}
              apiBase={API_BASE}
              onNotesChange={setDomainNotes}
            />
          </div>
        ) : stage === 'tech' ? (
          <ArchitectureScreen
            onClose={() => {
              if (window.location.pathname === '/tech') window.history.replaceState({}, '', '/');
              setStage('idle');
            }}
          />
        ) : stage === 'adminVerify' ? (
          <AdminVerifyScreen
            onClose={() => {
              if (window.location.pathname === '/admin/verify') window.history.replaceState({}, '', '/');
              setStage('idle');
            }}
            onInspectDomain={(dom: string) => {
              setDomainInput(dom);
              void handleInspect(dom, true);
            }}
          />
        ) : stage === 'error' ? (
          <ErrorScreen
            domain={footprint?.domain || domainInput}
            message={errorMessage || ''}
            code={errorCode}
            onRetry={reset}
          />
        ) : null}
      </div>

      <footer className="site-footer" aria-label="Site footer">
        <div className="site-footer-inner">
          <span className="footer-brand">WebPulse · webpulse.saturumah.net</span>
          <div className="footer-links">
            <a href="/" onClick={navTo('/', reset)}>Inspector</a>
            <a href="/gallery" onClick={navTo('/gallery', openDirectory)}>Directory</a>
            <a href="/stats" onClick={navTo('/stats', openAnalytics)}>Analytics</a>
            <a href="/tech" onClick={navTo('/tech', openArchitecture)}>Architecture</a>
            <a href="/admin/verify" onClick={navTo('/admin/verify', openAdminVerify)}>Admin Verify</a>
            <a href="/terms">Terms</a>
            <a href="/privacy">Privacy</a>
            <a href="/contact">Contact</a>
            <a href="/sitemap">Sitemap</a>
            <a href="https://saturumah.net" target="_blank" rel="noreferrer">SatuRumah.net</a>
          </div>
        </div>
      </footer>
    </div>
  );
}

// ─── Inspector Home ────────────────────────────────────────────────
function InspectorHome({
  domainInput,
  setDomainInput,
  onSubmit,
  onSample,
  inputRef,
  recentDomains,
}: {
  domainInput: string;
  setDomainInput: (v: string) => void;
  onSubmit: () => void;
  onSample: (d: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  recentDomains: RecentDomain[];
}) {
  return (
    <main className="inspector-hero">
      <span className="hero-eyebrow">Public Domain Forensics &amp; Lifecycle Registry</span>
      <h1 className="hero-title">Verify the real lifecycle status of any web domain.</h1>
      <p className="hero-subtitle">
        Inspect live DNS, WHOIS/RDAP registration, server reachability, Wayback Machine snapshots, and encyclopedic records in one structured Evidence Ledger.
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        className="inspector-form"
      >
        <input
          ref={inputRef}
          type="text"
          className="inspector-input"
          placeholder="Enter domain (e.g., geocities.com, github.com)"
          aria-label="Domain name to inspect"
          value={domainInput}
          onChange={(e) => setDomainInput(e.target.value)}
          autoFocus
          spellCheck={false}
          autoComplete="off"
        />
        <button type="submit" className="wp-btn wp-btn-primary">
          Inspect Domain
        </button>
      </form>

      <section className="sample-section" aria-label="Sample domains">
        <div className="section-kicker">Sample Domains</div>
        <div className="sample-grid">
          {SAMPLE_DOMAINS.map((r) => (
            <button key={r.domain} type="button" className="sample-chip" onClick={() => onSample(r.domain)}>
              <span className="sample-domain">{r.domain}</span>
              <span className="sample-meta">{r.label} · {r.era}</span>
            </button>
          ))}
        </div>
      </section>

      {recentDomains.length > 0 && (
        <section className="sample-section" aria-label="Recent inspections">
          <div className="section-kicker">Recently Inspected</div>
          <div className="recent-chips">
            {recentDomains.map((g) => (
              <button
                key={g.domain}
                type="button"
                className="recent-chip"
                onClick={() => {
                  setDomainInput(g.domain);
                  onSample(g.domain);
                }}
              >
                {g.domain} · {g.year}
              </button>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

// ─── Inspection Progress ───────────────────────────────────────────
function InspectionProgress({ stage, domain, lines }: { stage: string; domain: string; lines: string[] }) {
  return (
    <main className="wp-card progress-card">
      <div className="progress-header">
        <div className="spinner-ring" aria-hidden="true" />
        <div>
          <div style={{ fontWeight: 600, fontSize: '1rem' }}>
            {stage === 'recon' ? 'Running Network & Archive Probes' : 'Generating Lifecycle Report'}
          </div>
          <div className="muted mono" style={{ fontSize: '0.82rem' }}>{domain}</div>
        </div>
      </div>
      <div className="log-stream" aria-live="polite">
        {lines.map((l, i) => (
          <div key={i}>• {l}</div>
        ))}
      </div>
    </main>
  );
}

// ─── Lifecycle Timeline ────────────────────────────────────────────
function LifecycleTimeline({
  bornYear,
  lastSeen,
  lifecycleLabel,
}: {
  bornYear?: string;
  lastSeen: string | number;
  lifecycleLabel: string;
}) {
  const currentYear = new Date().getFullYear();
  const displayBorn = bornYear && bornYear !== 'undefined' ? bornYear : 'Unknown';

  return (
    <section className="timeline-card" aria-label="Domain lifecycle timeline">
      <div className="timeline-step">
        <div className="timeline-step-label">First Recorded</div>
        <div className="timeline-step-value">{displayBorn}</div>
      </div>
      <div className="timeline-step">
        <div className="timeline-step-label">Last Archived Snapshot</div>
        <div className="timeline-step-value">{lastSeen || 'N/A'}</div>
      </div>
      <div className="timeline-step">
        <div className="timeline-step-label">Current Status ({currentYear})</div>
        <div className="timeline-step-value">{lifecycleLabel}</div>
      </div>
    </section>
  );
}

// ─── Wikipedia Reference Card ──────────────────────────────────────
function WikiReference({
  domain,
  fragment,
  loading,
  tried,
}: {
  domain: string;
  fragment: WikiReferenceData | null;
  loading: boolean;
  tried: boolean;
}) {
  if (!tried && !loading) return null;

  return (
    <section className="wp-card" aria-label="Wikipedia Reference">
      <div className="card-head-row" style={{ marginBottom: '0.85rem' }}>
        <h2 className="card-section-title" style={{ margin: 0 }}>Encyclopedic Reference (Wikipedia)</h2>
        <span className="path-chip">External Source</span>
      </div>

      {loading && <p className="muted">Looking up encyclopedic summary for {domain}…</p>}

      {!loading && fragment && (
        <div className="wiki-body-grid">
          {fragment.thumbnail && (
            <img src={fragment.thumbnail} alt={fragment.title} className="wiki-thumb" loading="lazy" />
          )}
          <div style={{ flex: 1, minWidth: '240px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.6rem' }}>
              <strong style={{ fontSize: '1.05rem' }}>{fragment.title}</strong>
              {fragment.era && <span className="path-chip">Era: {fragment.era}</span>}
              {fragment.description && <span className="muted" style={{ fontSize: '0.85rem' }}>{fragment.description}</span>}
            </div>
            <div className="wiki-paragraphs">
              {fragment.paragraphs.map((para, idx) => (
                <p key={idx}>{para}</p>
              ))}
            </div>
            <a href={fragment.url} target="_blank" rel="noreferrer" className="wp-btn wp-btn-secondary">
              Read full article on Wikipedia ↗
            </a>
          </div>
        </div>
      )}

      {!loading && tried && !fragment && (
        <p className="muted" style={{ margin: 0 }}>
          No matching Wikipedia article was found for {domain}.
        </p>
      )}
    </section>
  );
}

// ─── Active Domain View ────────────────────────────────────────────
interface ActiveDomainViewProps {
  domain: string;
  result: InspectionResult;
  footprint: ReconFootprint | null;
  onReset: () => void;
}

function ActiveDomainView({ domain, result, footprint, onReset }: ActiveDomainViewProps) {
  const [narrative, setNarrative] = useState<string | null>(result?.living_narrative || null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generateOverview = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(API_BASE + '/api/living-narrative', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain, footprint }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate service summary');
      setNarrative(data.narrative);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const savedAt = footprint?._savedAt || result?.saved_at || footprint?.timestamp || null;
  const savedDate = savedAt ? new Date(savedAt).toLocaleString() : 'Unknown';
  const addresses = footprint?.dns?.addresses?.join(', ') || 'None recorded';
  const whoisStatus = footprint?.whois?.status || 'unknown';
  const registrar = footprint?.whois?.registrar || 'Not recorded';
  const creationDate = footprint?.whois?.creationDate || 'Unknown';
  const expirationDate = footprint?.whois?.expirationDate || 'Unknown';
  const pingAlive = footprint?.ping?.alive;

  return (
    <main className="report-stack">
      <section className="wp-card report-header-card">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span className="status-badge tone-active">Active</span>
            {footprint?.adminVerified && (
              <span className="status-badge tone-verified">Admin Verified</span>
            )}
          </div>
          <h1 className="report-domain-title" style={{ marginTop: '0.55rem' }}>{domain}</h1>
          <div className="report-meta-row">
            <span>Live host responding</span>
            {footprint?.serviceReason && <span>· {footprint.serviceReason}</span>}
          </div>
        </div>
        <button className="wp-btn wp-btn-secondary" onClick={onReset}>
          ← New Inspection
        </button>
      </section>

      <section className="wp-card">
        <h2 className="card-section-title">Service Overview</h2>
        {narrative ? (
          <p className="narrative-prose">{narrative}</p>
        ) : (
          <div>
            <p className="muted" style={{ marginTop: 0, lineHeight: 1.65 }}>
              This domain is actively resolving DNS and responding to live requests. You can optionally generate an AI-assisted operational summary from the verified footprint below.
            </p>
            {error && (
              <p style={{ color: 'var(--status-retired-fg)', fontSize: '0.88rem' }}>{error}</p>
            )}
            <button className="wp-btn wp-btn-primary" onClick={generateOverview} disabled={loading}>
              {loading ? 'Generating Summary…' : 'Generate Service Overview'}
            </button>
          </div>
        )}
      </section>

      <section className="wp-card">
        <h2 className="card-section-title">Evidence Ledger</h2>
        <div className="ledger-table-wrap">
          <table className="ledger-table">
            <tbody>
              <tr><th>Inspected At</th><td>{savedDate}</td></tr>
              <tr><th>Lifecycle Status</th><td>Active (alive)</td></tr>
              <tr><th>Network Probe</th><td>{pingAlive ? 'Reachable' : 'No reply'}</td></tr>
              <tr><th>DNS A/AAAA Records</th><td>{addresses}</td></tr>
              <tr><th>WHOIS / RDAP Status</th><td>{whoisStatus}</td></tr>
              <tr><th>Registrar</th><td>{registrar}</td></tr>
              <tr><th>Registered Date</th><td>{creationDate}</td></tr>
              <tr><th>Expiration Date</th><td>{expirationDate}</td></tr>
              {footprint?.realityCheck && (
                <tr>
                  <th>Reality Check</th>
                  <td>
                    {footprint.realityCheck.outcome || 'unknown'}
                    {footprint.realityCheck.httpStatus ? ` (HTTP ${footprint.realityCheck.httpStatus})` : ''}
                    {footprint.realityCheck.title ? ` · "${footprint.realityCheck.title}"` : ''}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <VerificationFlagCard domain={domain} currentDetectedStatus="active" />
    </main>
  );
}

// ─── Domain Report View (Retired / Parked / Pivoted / Relaunched) ───
interface DomainReportViewProps {
  domain: string;
  result: InspectionResult;
  footprint: ReconFootprint | null;
  isPlaying: boolean;
  toggleAudio: () => void;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  setIsPlayingAudio: (v: boolean) => void;
  showPipelineLogs: boolean;
  setShowPipelineLogs: React.Dispatch<React.SetStateAction<boolean>>;
  onReset: () => void;
  recentDomains: RecentDomain[];
}

function DomainReportView({
  domain,
  result,
  footprint,
  isPlaying,
  toggleAudio,
  audioRef,
  setIsPlayingAudio,
  showPipelineLogs,
  setShowPipelineLogs,
  onReset,
  recentDomains,
}: DomainReportViewProps) {
  const iframeSrc = footprint?.wayback?.closestTimestamp
    ? `https://web.archive.org/web/${footprint.wayback.closestTimestamp}if_/http://${domain}/`
    : null;

  const [whoisData, setWhoisData] = useState<any>(null);
  useEffect(() => {
    if (!domain) {
      setWhoisData(null);
      return;
    }
    let active = true;
    const clean = domain.replace(/^www\./, '').trim();
    if (!clean) return;
    fetch(`${API_BASE}/api/whois?domain=${encodeURIComponent(clean)}`)
      .then((r) => r.json())
      .then((d) => {
        if (active && d && d.ok) setWhoisData(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [domain]);

  const bornYear =
    footprint?.whois?.creationDate?.slice(0, 4) ||
    (whoisData?.create_date ? String(whoisData.create_date).slice(0, 4) : undefined) ||
    footprint?.wayback?.earliestTimestamp?.slice(0, 4) ||
    footprint?.wayback?.closestTimestamp?.slice(0, 4) ||
    String(result.profile?.founded_year || result.profile?.last_seen_year || '');
  const lastArchived =
    footprint?.wayback?.closestTimestamp?.slice(0, 4) || String(result.profile?.last_seen_year || 'N/A');
  const hasSnapshot = Boolean(footprint?.wayback?.hasSnapshot && iframeSrc);

  const lifecycle = getLifecycleMeta(footprint?.lifeStatus || result.lifeStatus, footprint?.serviceType);
  const { fragment, loading: wikiLoading, tried: wikiTried } = useWikiReference(domain, true);
  const { items: searchRefs } = useSearchReferences(domain, true);

  return (
    <main className="report-stack">
      <section className="wp-card report-header-card">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span className={`status-badge tone-${lifecycle.tone}`}>{lifecycle.label}</span>
            {footprint?.adminVerified && (
              <span className="status-badge tone-verified">Admin Verified</span>
            )}
          </div>
          <h1 className="report-domain-title" style={{ marginTop: '0.55rem' }}>{domain}</h1>
          <div className="report-meta-row">
            <span>Active Period: {bornYear || 'Unknown'} — {lastArchived}</span>
            {footprint?.serviceReason && <span>· {footprint.serviceReason}</span>}
          </div>
        </div>
        <button className="wp-btn wp-btn-secondary" onClick={onReset}>
          ← New Inspection
        </button>
      </section>

      <LifecycleTimeline bornYear={bornYear} lastSeen={lastArchived} lifecycleLabel={lifecycle.label} />

      <div className="two-col-grid">
        <section className="wp-card">
          <h2 className="card-section-title">Historical Service Profile</h2>
          <dl className="kv-list">
            <div className="kv-row">
              <dt className="kv-key">Original Purpose</dt>
              <dd className="kv-val">{result.profile?.original_purpose || 'Not specified'}</dd>
            </div>
            {(footprint?.whois?.registrar || whoisData?.registrar) && (
              <div className="kv-row">
                <dt className="kv-key">Registrar</dt>
                <dd className="kv-val">{footprint?.whois?.registrar || whoisData?.registrar}</dd>
              </div>
            )}
            <div className="kv-row">
              <dt className="kv-key">Closure Classification</dt>
              <dd className="kv-val">
                {result.profile?.cause_of_death
                  ? result.profile.cause_of_death.toLowerCase().replace(/_/g, ' ')
                  : lifecycle.label}
              </dd>
            </div>
            {footprint?.wayback?.hasSnapshot && (
              <div className="kv-row">
                <dt className="kv-key">Wayback Archive</dt>
                <dd className="kv-val">
                  {footprint.wayback.closestTimestamp?.slice(0, 4) || 'Available'}
                  {footprint.wayback.snapshotUrl && (
                    <>
                      {' · '}
                      <a href={footprint.wayback.snapshotUrl} target="_blank" rel="noreferrer">
                        Open Snapshot ↗
                      </a>
                    </>
                  )}
                </dd>
              </div>
            )}
            {result.profile?.one_sensory_detail && (
              <div className="kv-row">
                <dt className="kv-key">Context Note</dt>
                <dd className="kv-val">{result.profile.one_sensory_detail}</dd>
              </div>
            )}
          </dl>
        </section>

        <section className="wp-card">
          <div className="card-head-row" style={{ marginBottom: '0.85rem' }}>
            <h2 className="card-section-title" style={{ margin: 0 }}>Archived Snapshot Preview</h2>
            <span className="path-chip">
              {hasSnapshot ? `Captured ${footprint?.wayback?.closestTimestamp?.slice(0, 4)}` : 'Unavailable'}
            </span>
          </div>
          {hasSnapshot ? (
            <div className="snapshot-frame-wrap">
              <iframe
                src={iframeSrc!}
                title={`Archived snapshot of ${domain}`}
                sandbox="allow-scripts allow-popups"
                loading="lazy"
                referrerPolicy="no-referrer"
                className="snapshot-iframe"
              />
            </div>
          ) : (
            <div className="snapshot-frame-wrap snapshot-empty">
              No archived HTML preview is available from the Wayback Machine for this domain.
            </div>
          )}
        </section>
      </div>

      {result.narrative && (
        <section className="wp-card">
          <div className="card-head-row" style={{ marginBottom: '0.85rem' }}>
            <h2 className="card-section-title" style={{ margin: 0 }}>Lifecycle Assessment Narrative</h2>
            <span className="path-chip">Model: {result.models?.narrative || 'Deterministic'}</span>
          </div>
          <p className="narrative-prose">{result.narrative}</p>
          {result.audio && (
            <div className="audio-bar" style={{ marginTop: '1rem' }}>
              <button type="button" className="wp-btn wp-btn-secondary" onClick={toggleAudio}>
                {isPlaying ? 'Pause Audio Summary' : 'Play Audio Summary'}
              </button>
              <audio
                ref={audioRef}
                src={result.audio}
                onEnded={() => setIsPlayingAudio(false)}
                className="hidden"
              />
            </div>
          )}
        </section>
      )}

      {(() => {
        const isAliveDomain =
          footprint?.lifeStatus === 'alive' ||
          footprint?.serviceType === 'alive' ||
          result?.profile?.is_alive === true;
        if (isAliveDomain && !wikiLoading && !fragment) return null;
        return <WikiReference domain={domain} fragment={fragment} loading={wikiLoading} tried={wikiTried} />;
      })()}

      {searchRefs.length > 0 && (
        <section className="wp-card">
          <div className="card-head-row" style={{ marginBottom: '0.85rem' }}>
            <h2 className="card-section-title" style={{ margin: 0 }}>Web Search References</h2>
            <span className="path-chip">SerpApi</span>
          </div>
          <div className="ref-list">
            {searchRefs.map((item, idx) => (
              <a key={idx} href={item.link} target="_blank" rel="noreferrer" className="ref-item">
                <span className="ref-title">{item.title}</span>
                <span className="ref-snippet">{item.snippet}</span>
              </a>
            ))}
          </div>
        </section>
      )}

      <section className="wp-card">
        <div className="card-head-row" style={{ marginBottom: '0.85rem' }}>
          <h2 className="card-section-title" style={{ margin: 0 }}>Evidence Ledger</h2>
          {result.tiers && result.tiers.length > 0 && (
            <button
              type="button"
              className="wp-btn wp-btn-secondary"
              style={{ padding: '0.35rem 0.7rem', fontSize: '0.78rem' }}
              onClick={() => setShowPipelineLogs((v) => !v)}
            >
              {showPipelineLogs ? 'Hide Model Diagnostics' : 'Show Model Diagnostics'}
            </button>
          )}
        </div>

        <div className="ledger-table-wrap">
          <table className="ledger-table">
            <tbody>
              <tr><th>Domain</th><td>{footprint?.domain || domain}</td></tr>
              <tr><th>Target Host</th><td>{footprint?.target || domain}</td></tr>
              <tr><th>Lifecycle Classification</th><td>{lifecycle.label} ({footprint?.serviceType || 'artifact'})</td></tr>
              <tr><th>DNS Resolution</th><td>{footprint?.dns?.resolved ? 'Resolved' : footprint?.dns?.error || 'Unresolved'}</td></tr>
              <tr>
                <th>DNS Addresses</th>
                <td>
                  {Array.isArray(footprint?.dns?.addresses) && footprint.dns.addresses.length > 0
                    ? footprint.dns.addresses.join(', ')
                    : 'No A/AAAA records'}
                </td>
              </tr>
              <tr>
                <th>TCP/HTTP Probe</th>
                <td>
                  {footprint?.ping?.alive ? 'Reachable' : 'No reply'}
                  {typeof footprint?.ping?.latencyMs === 'number' ? ` · ${footprint.ping.latencyMs}ms` : ''}
                  {footprint?.ping?.errorCode ? ` (${footprint.ping.errorCode})` : ''}
                </td>
              </tr>
              <tr>
                <th>WHOIS / RDAP</th>
                <td>
                  {footprint?.whois?.status && footprint.whois.status !== 'error'
                    ? footprint.whois.status
                    : whoisData?.ok
                    ? 'resolved (fallback)'
                    : footprint?.whois?.status || 'unknown'}
                  {footprint?.whois?.rawSnippet ? ` · ${footprint.whois.rawSnippet}` : ''}
                </td>
              </tr>
              <tr><th>Registrar</th><td>{footprint?.whois?.registrar || whoisData?.registrar || 'Not recorded'}</td></tr>
              <tr>
                <th>Registered / Expires</th>
                <td>
                  {(footprint?.whois?.creationDate || (whoisData?.create_date ? String(whoisData.create_date).slice(0, 10) : 'Unrecorded'))}
                  {' → '}
                  {(footprint?.whois?.expirationDate || (whoisData?.expire_date ? String(whoisData.expire_date).slice(0, 10) : 'Unrecorded'))}
                </td>
              </tr>
              {Array.isArray(footprint?.whois?.nameservers) && footprint.whois.nameservers.length > 0 && (
                <tr><th>Nameservers</th><td>{footprint.whois.nameservers.join(', ')}</td></tr>
              )}
              <tr>
                <th>Wayback Machine</th>
                <td>
                  {footprint?.wayback?.hasSnapshot
                    ? `Snapshot (${footprint.wayback.closestTimestamp || footprint.wayback.lastAliveTimestamp || footprint.wayback.earliestTimestamp || 'available'})`
                    : `None (${footprint?.wayback?.error || 'no archive hit'})`}
                </td>
              </tr>
              {footprint?.serviceReason && (
                <tr><th>Classification Reason</th><td>{footprint.serviceReason}</td></tr>
              )}
              {footprint?.realityCheck && (
                <tr>
                  <th>Reality Check</th>
                  <td>
                    {footprint.realityCheck.outcome || 'unknown'}
                    {footprint.realityCheck.httpStatus ? ` (HTTP ${footprint.realityCheck.httpStatus})` : ''}
                    {footprint.realityCheck.matchedSignals?.length
                      ? ` · ${footprint.realityCheck.matchedSignals.join(', ')}`
                      : ''}
                  </td>
                </tr>
              )}
              {footprint?.wikiClosure?.closed && (
                <tr>
                  <th>Wikipedia Closure</th>
                  <td>
                    {footprint.wikiClosure.evidence || 'Confirmed closed'}
                    {footprint.wikiClosure.year ? ` (${footprint.wikiClosure.year})` : ''}
                  </td>
                </tr>
              )}
              <tr>
                <th>Database Comparison</th>
                <td>
                  {footprint?.dbComparison?.source || 'fresh_recon'} · compared:{String(Boolean(footprint?.dbComparison?.comparedWithDb))} · match:{String(Boolean(footprint?.dbComparison?.matchesDb))}
                </td>
              </tr>
              <tr>
                <th>Inspections Recorded</th>
                <td>
                  {result?.searchCount ?? footprint?.searchCount ?? (Number((recentDomains.find((g) => g.domain === (footprint?.domain || domain)) as any)?.count) || 1)}
                </td>
              </tr>
              <tr>
                <th>Signal Summary</th>
                <td>
                  DNS: {footprint?.dns?.resolved ? 'up' : 'down'} · HTTP: {footprint?.http?.alive ? 'up' : 'no-2xx/fallback'} · Archive: {footprint?.wayback?.hasSnapshot ? 'yes' : 'none'}
                </td>
              </tr>
              <tr><th>Synthesis Model</th><td>{result.models?.narrative || 'deterministic'}</td></tr>
            </tbody>
          </table>
        </div>

        {showPipelineLogs && result.tiers && result.tiers.length > 0 && (
          <div className="ledger-table-wrap" style={{ marginTop: '1rem' }}>
            <table className="ledger-table">
              <tbody>
                {result.tiers.map((t, i) => (
                  <tr key={i}>
                    <th>Tier {t.tier} · {t.provider}</th>
                    <td>
                      {t.status} · {t.durationMs}ms {t.error ? `· ${t.error.slice(0, 60)}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {result.notices?.length > 0 && (
          <div style={{ marginTop: '0.85rem', fontSize: '0.82rem' }} className="muted">
            {result.notices.map((n: string, i: number) => (
              <div key={i}>Note: {n}</div>
            ))}
          </div>
        )}
      </section>

      <VerificationFlagCard
        domain={domain}
        currentDetectedStatus={`${lifecycle.label} (${footprint?.serviceType || 'unknown'})`}
      />
    </main>
  );
}

// ─── Public Directory ──────────────────────────────────────────────
const KNOWN_UNBORN_DOMAINS = new Set(['awaltumbuh.com', 'awaltumbu.com']);
function isUnbornDirectoryRecord(g: DirectoryRecord): boolean {
  const d = String(g?.domain || '').trim().toLowerCase();
  return KNOWN_UNBORN_DOMAINS.has(d) || g?.serviceType === ('unborn' as any) || g?.lifeStatus === 'unborn';
}

function DirectoryScreen({
  items,
  loading,
  error,
  notice,
  onClose,
  onSelect,
  onOpenStats,
  onRetry,
}: {
  items: DirectoryRecord[];
  loading: boolean;
  error: string | null;
  notice?: string | null;
  onClose: () => void;
  onSelect: (domain: string) => void;
  onOpenStats: () => void;
  onRetry: () => void;
}) {
  const initialCat =
    typeof window !== 'undefined'
      ? String((window as any).__WEBPULSE_INITIAL_GALLERY_CATEGORY__ || 'all').toLowerCase()
      : 'all';
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCat || 'all');
  const [perPage, setPerPage] = useState<number>(10);

  const cleanItems = items.filter((g) => !isUnbornDirectoryRecord(g));
  const isAliveItem = (g: DirectoryRecord) => g.lifeStatus === 'alive' || g.serviceType === 'alive';
  const classifyBucket = (g: DirectoryRecord): 'alive' | 'artifact' | 'parked' | 'pivoted' | 'revived' => {
    if (isAliveItem(g)) return 'alive';
    if (g.serviceType === 'parked') return 'parked';
    if (g.serviceType === 'pivoted') return 'pivoted';
    if (g.serviceType === 'revived') return 'revived';
    return 'artifact';
  };

  const bucketOrder: Array<'alive' | 'artifact' | 'parked' | 'pivoted' | 'revived'> = [
    'alive',
    'artifact',
    'parked',
    'pivoted',
    'revived',
  ];
  const bucketLabels: Record<string, string> = {
    alive: 'Active Domains',
    artifact: 'Retired / Closed Domains',
    parked: 'Parked Domains',
    pivoted: 'Pivoted Services',
    revived: 'Relaunched Domains',
  };

  const tabLabels: Record<string, string> = {
    all: 'All',
    alive: 'Active',
    artifact: 'Retired / Closed',
    dead: 'Retired (Legacy Slug)',
    parked: 'Parked',
    pivoted: 'Pivoted',
    revived: 'Relaunched',
  };

  const activeBuckets = bucketOrder.filter((b) => {
    if (!selectedCategory || selectedCategory === 'all') return true;
    if (selectedCategory === 'dead') return b === 'artifact';
    return b === selectedCategory;
  });

  return (
    <main>
      <div className="page-header-bar">
        <div>
          <h1 className="page-title">Public Directory</h1>
          <p className="page-subtitle">Verified and indexed domains organized by lifecycle status.</p>
        </div>
        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }} className="muted">
            <span>Per section:</span>
            <select
              className="select-control"
              value={perPage}
              onChange={(e) => setPerPage(Number(e.target.value) || 10)}
            >
              <option value={6}>6</option>
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
            </select>
          </label>
          <button type="button" className="wp-btn wp-btn-secondary" onClick={onOpenStats}>
            View Analytics
          </button>
          <button type="button" className="wp-btn wp-btn-secondary" onClick={onClose}>
            ← Inspector
          </button>
        </div>
      </div>

      <div className="filter-tabs" role="tablist" aria-label="Lifecycle filters">
        {(['all', 'alive', 'artifact', 'parked', 'pivoted', 'revived'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            className={`filter-tab ${selectedCategory === tab || (tab === 'artifact' && selectedCategory === 'dead') ? 'active' : ''}`}
            onClick={() => {
              setSelectedCategory(tab);
              if (typeof window !== 'undefined') {
                window.history.pushState({}, '', tab === 'all' ? '/gallery' : `/gallery/${tab}`);
              }
            }}
          >
            {tabLabels[tab]}
          </button>
        ))}
      </div>

      {loading && <div className="wp-card muted">Loading Public Directory…</div>}
      {notice && !loading && (
        <div className="wp-alert wp-alert-info" style={{ marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <span>{notice}</span>
          <button type="button" className="wp-btn wp-btn-secondary" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}
      {error && !loading && (
        <div className="wp-card">
          <p style={{ color: 'var(--status-retired-fg)', marginTop: 0 }}>{error}</p>
          <button type="button" className="wp-btn wp-btn-secondary" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}
      {!loading && !error && cleanItems.length === 0 && (
        <div className="wp-card muted">No domains recorded yet. Inspect a domain to populate the directory.</div>
      )}

      {!loading && !error && cleanItems.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
          {activeBuckets.map((bucket) => {
            const bucketList = cleanItems.filter((g) => classifyBucket(g) === bucket);
            const badgeMeta = getLifecycleMeta(bucket === 'alive' ? 'alive' : 'deceased', bucket);
            return (
              <section key={bucket}>
                <div className="card-head-row" style={{ marginBottom: '0.85rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.45rem' }}>
                  <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 600 }}>
                    {bucketLabels[bucket]} ({bucketList.length})
                  </h2>
                  <a href={`/gallery/${bucket}`} className="mono" style={{ fontSize: '0.8rem', textDecoration: 'none' }}>
                    /gallery/{bucket}
                  </a>
                </div>
                {bucketList.length === 0 ? (
                  <p className="muted" style={{ fontSize: '0.88rem' }}>No domains recorded in this category.</p>
                ) : (
                  <div className="directory-grid">
                    {bucketList.slice(0, perPage).map((g) => (
                      <a
                        key={g.domain}
                        href={`/gallery/${bucket}/${encodeURIComponent(g.domain)}`}
                        className="directory-card"
                        onClick={(e) => {
                          e.preventDefault();
                          window.history.pushState({}, '', `/gallery/${bucket}/${encodeURIComponent(g.domain)}`);
                          onSelect(g.domain);
                        }}
                      >
                        <div className="card-head-row">
                          <span className="card-domain-title">{g.domain}</span>
                          <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                            {g.adminVerified && <span className="status-badge tone-verified">Verified</span>}
                            <span className={`status-badge tone-${badgeMeta.tone}`}>{badgeMeta.label}</span>
                          </div>
                        </div>
                        {g.reason && <p className="card-reason">{g.reason}</p>}
                        {(g.narrativeSnippet || g.sensoryDetail) && (
                          <p className="card-snippet">{g.narrativeSnippet || g.sensoryDetail}</p>
                        )}
                        <div className="card-meta-footer">
                          <span>Checks: {g.searchCount || 1}</span>
                          <span>{(g.lastSearchedAt || g.producedAt || '').slice(0, 10)}</span>
                        </div>
                      </a>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}

// ─── Analytics Screen ──────────────────────────────────────────────
function AnalyticsScreen({
  items,
  loading,
  error,
  notice,
  onSelectDomain,
  onOpenDirectory,
  onClose,
  onRetry,
}: {
  items: DirectoryRecord[];
  loading: boolean;
  error: string | null;
  notice?: string | null;
  onSelectDomain: (domain: string) => void;
  onOpenDirectory: () => void;
  onClose: () => void;
  onRetry: () => void;
}) {
  const filteredItems = items.filter((g) => !isUnbornDirectoryRecord(g));
  const isAliveItem = (g: DirectoryRecord) => g.lifeStatus === 'alive' || g.serviceType === 'alive';
  const aliveCount = filteredItems.filter(isAliveItem).length;
  const retiredOrChangedCount = filteredItems.length - aliveCount;
  const total = Math.max(filteredItems.length, 1);
  const alivePct = Math.round((aliveCount / total) * 100);
  const retiredPct = Math.max(0, 100 - alivePct);

  const categories = ['alive', 'artifact', 'parked', 'pivoted', 'revived'] as const;
  const catGroups: Record<string, DirectoryRecord[]> = {};
  for (const c of categories) catGroups[c] = [];
  for (const g of filteredItems) {
    const key = isAliveItem(g)
      ? 'alive'
      : g.serviceType === 'parked' || g.serviceType === 'pivoted' || g.serviceType === 'revived'
      ? g.serviceType
      : 'artifact';
    catGroups[key].push(g);
  }
  const maxCatCount = Math.max(1, ...categories.map((c) => catGroups[c].length));
  const topSearched = [...filteredItems].sort((a, b) => (b.searchCount || 1) - (a.searchCount || 1)).slice(0, 12);
  const maxSearchVal = Math.max(1, ...topSearched.map((g) => g.searchCount || 1));

  const catLabels: Record<string, string> = {
    alive: 'Active',
    artifact: 'Retired / Closed',
    parked: 'Parked',
    pivoted: 'Pivoted',
    revived: 'Relaunched',
  };

  return (
    <main>
      <div className="page-header-bar">
        <div>
          <h1 className="page-title">Analytics &amp; Telemetry</h1>
          <p className="page-subtitle">Lifecycle distribution and inspection frequency across indexed domains.</p>
        </div>
        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          <button type="button" className="wp-btn wp-btn-secondary" onClick={onOpenDirectory}>
            Public Directory
          </button>
          <a href="/sitemap" className="wp-btn wp-btn-secondary">Sitemap</a>
          <button type="button" className="wp-btn wp-btn-secondary" onClick={onClose}>
            ← Inspector
          </button>
        </div>
      </div>

      {loading && <div className="wp-card muted">Aggregating domain telemetry…</div>}
      {notice && !loading && (
        <div className="wp-alert wp-alert-info" style={{ marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <span>{notice}</span>
          <button type="button" className="wp-btn wp-btn-secondary" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}
      {error && !loading && (
        <div className="wp-card">
          <p style={{ color: 'var(--status-retired-fg)', marginTop: 0 }}>{error}</p>
          <button type="button" className="wp-btn wp-btn-secondary" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}

      {!loading && !error && (
        <div className="report-stack">
          <div className="kpi-grid">
            <div className="wp-card">
              <div className="section-kicker" style={{ marginBottom: 0 }}>Indexed Domains</div>
              <div className="kpi-value">{filteredItems.length}</div>
            </div>
            <div className="wp-card">
              <div className="section-kicker" style={{ marginBottom: 0 }}>Active Services</div>
              <div className="kpi-value" style={{ color: 'var(--status-active-fg)' }}>
                {aliveCount} ({alivePct}%)
              </div>
            </div>
            <div className="wp-card">
              <div className="section-kicker" style={{ marginBottom: 0 }}>Retired / Transitioned</div>
              <div className="kpi-value" style={{ color: 'var(--status-retired-fg)' }}>
                {retiredOrChangedCount} ({retiredPct}%)
              </div>
            </div>
          </div>

          <section className="wp-card">
            <h2 className="card-section-title">Distribution by Lifecycle Category</h2>
            <div className="directory-grid">
              {categories.map((cat) => {
                const list = catGroups[cat] || [];
                const pct = list.length === 0 ? 0 : Math.max(6, Math.round((list.length / maxCatCount) * 100));
                return (
                  <div key={cat} className="wp-subcard">
                    <div className="card-head-row" style={{ marginBottom: '0.5rem' }}>
                      <a href={`/gallery/${cat}`} className="card-domain-title" style={{ textDecoration: 'none' }}>
                        {catLabels[cat]}
                      </a>
                      <span className="path-chip">{list.length}</span>
                    </div>
                    <div className="bar-track" style={{ marginBottom: '0.65rem' }}>
                      <div
                        className={`bar-fill ${cat === 'alive' ? 'active' : cat === 'artifact' ? 'retired' : ''}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                      {list.slice(0, 4).map((d) => (
                        <a
                          key={d.domain}
                          href={`/gallery/${cat}/${encodeURIComponent(d.domain)}`}
                          onClick={(e) => {
                            e.preventDefault();
                            onSelectDomain(d.domain);
                          }}
                          className="path-chip"
                          style={{ textDecoration: 'none' }}
                        >
                          {d.domain}
                        </a>
                      ))}
                      {list.length === 0 && <span className="muted" style={{ fontSize: '0.78rem' }}>None</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="wp-card">
            <h2 className="card-section-title">Most Inspected Domains</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {topSearched.map((g, idx) => {
                const sc = g.searchCount || 1;
                const pct = Math.max(8, Math.round((sc / maxSearchVal) * 100));
                const catSlug = isAliveItem(g) ? 'alive' : g.serviceType || 'artifact';
                const badge = getLifecycleMeta(g.lifeStatus, g.serviceType);
                return (
                  <a
                    key={g.domain}
                    href={`/gallery/${catSlug}/${encodeURIComponent(g.domain)}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onSelectDomain(g.domain);
                    }}
                    className="wp-subcard"
                    style={{ display: 'block', textDecoration: 'none' }}
                  >
                    <div className="card-head-row" style={{ marginBottom: '0.4rem' }}>
                      <span>
                        <strong className="mono muted" style={{ marginRight: '0.5rem' }}>#{idx + 1}</strong>
                        <span className="card-domain-title">{g.domain}</span>
                      </span>
                      <span className="mono muted" style={{ fontSize: '0.78rem' }}>
                        {badge.label} · {sc}x
                      </span>
                    </div>
                    <div className="bar-track">
                      <div
                        className={`bar-fill ${isAliveItem(g) ? 'active' : ''}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </a>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

// ─── Directory Detail Screen ───────────────────────────────────────
function DirectoryDetailScreen({
  domain,
  item,
  loading,
  onBackDirectory,
  onInspectLive,
  onClose,
}: {
  domain: string;
  item: DirectoryRecord | null;
  loading: boolean;
  onBackDirectory: () => void;
  onInspectLive: (d: string) => void;
  onClose: () => void;
}) {
  const badge = item ? getLifecycleMeta(item.lifeStatus, item.serviceType) : null;
  return (
    <main style={{ maxWidth: '760px', margin: '0 auto' }}>
      <div className="page-header-bar">
        <div>
          <h1 className="page-title mono">{domain || 'Domain Record'}</h1>
          <p className="page-subtitle">Directory snapshot (/gallery/:domain)</p>
        </div>
        <button type="button" className="wp-btn wp-btn-secondary" onClick={onClose}>
          ← Inspector
        </button>
      </div>

      {loading && <div className="wp-card muted">Loading directory record…</div>}

      {!loading && item && badge && (
        <article className="wp-card">
          <div className="card-head-row">
            <span className="card-domain-title" style={{ fontSize: '1.2rem' }}>{item.domain}</span>
            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
              {item.adminVerified && <span className="status-badge tone-verified">Admin Verified</span>}
              <span className={`status-badge tone-${badge.tone}`}>{badge.label}</span>
            </div>
          </div>
          {item.reason && <p className="card-reason" style={{ marginTop: '0.75rem' }}>{item.reason}</p>}
          {item.narrativeSnippet && (
            <p className="narrative-prose" style={{ marginTop: '0.85rem' }}>{item.narrativeSnippet}</p>
          )}
          <div className="card-meta-footer" style={{ marginTop: '1rem', borderTop: '1px solid var(--border)', paddingTop: '0.75rem' }}>
            <span>Inspections: {item.searchCount || 1}</span>
            <span>Updated: {(item.lastSearchedAt || item.producedAt || '—').slice(0, 10)}</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', marginTop: '1.25rem' }}>
            <button type="button" className="wp-btn wp-btn-primary" onClick={() => onInspectLive(item.domain)}>
              Run Live Inspection
            </button>
            <button type="button" className="wp-btn wp-btn-secondary" onClick={onBackDirectory}>
              Back to Directory
            </button>
          </div>
        </article>
      )}

      {!loading && !item && domain && (
        <div className="wp-card">
          <p className="card-reason">
            No cached directory entry found yet for <strong>{domain}</strong>.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', marginTop: '1rem' }}>
            <button type="button" className="wp-btn wp-btn-primary" onClick={() => onInspectLive(domain)}>
              Inspect {domain} Live
            </button>
            <button type="button" className="wp-btn wp-btn-secondary" onClick={onBackDirectory}>
              Back to Directory
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

// ─── Architecture Screen ───────────────────────────────────────────
function ArchitectureScreen({ onClose }: { onClose: () => void }) {
  const stack = [
    { name: 'React 19 + TypeScript + Vite', role: 'Frontend SPA', desc: 'Responsive corporate UI with typed API contracts, Public Directory pagination, and Analytics charts.' },
    { name: 'Node.js + Express', role: 'API Runtime', desc: 'Hosts server-production.ts with security headers, per-IP rate limiting, and SPA routing.' },
    { name: 'Vercel Fullstack', role: 'Edge SPA & Serverless API', desc: 'Unified edge delivery for the React SPA and serverless /api/* endpoints at webpulse.saturumah.net.' },
    { name: 'Ollama, Gemini & OpenRouter', role: 'LLM Analysis Cascade', desc: 'Multi-tier fallback pipeline with deterministic summarization when upstream AI providers are unavailable.' },
    { name: 'Wikipedia & Wayback Machine', role: 'Archival Sources', desc: 'Retrieves historical timelines, closure evidence, and archived snapshots.' },
    { name: 'MongoDB Atlas & TigerData', role: 'Persistence & Telemetry', desc: 'Stores versioned lifecycle verdicts, evidence ledgers, and TimescaleDB hypertable analytics.' },
    { name: 'Sentry & Tailwind CSS', role: 'Observability & Styling', desc: 'Captures runtime diagnostics and powers the light/dark design system.' },
  ];

  return (
    <main className="report-stack">
      <div className="page-header-bar" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">Architecture &amp; Verification Pipeline</h1>
          <p className="page-subtitle">How WebPulse validates domain lifecycle status without fabricating results.</p>
        </div>
        <button type="button" className="wp-btn wp-btn-secondary" onClick={onClose}>
          ← Inspector
        </button>
      </div>

      <section className="wp-card">
        <h2 className="card-section-title">Pipeline Guarantees</h2>
        <p className="card-reason" style={{ lineHeight: 1.7 }}>
          1. <strong>Input Validation &amp; Anti-SSRF Guard:</strong> Normalizes public domain targets, probes DNS/WHOIS/Wayback/HTTP/parking signals, and blocks private/loopback/internal hosts.
        </p>
        <p className="card-reason" style={{ lineHeight: 1.7, marginTop: '0.5rem' }}>
          2. <strong>Refuse-to-Lie Gate:</strong> Conflicting or obstructed signals halt safely as Inconclusive rather than guessing status.
        </p>
        <p className="card-reason" style={{ lineHeight: 1.7, marginTop: '0.5rem' }}>
          3. <strong>Public Directory &amp; Evidence Ledger:</strong> Indexes verified active, retired/closed, parked, pivoted, and relaunched domains with full auditability.
        </p>
      </section>

      <div className="directory-grid">
        {stack.map((item) => (
          <div key={item.name} className="wp-card">
            <div className="card-head-row">
              <span className="card-domain-title" style={{ fontFamily: 'var(--sans)' }}>{item.name}</span>
              <span className="path-chip">{item.role}</span>
            </div>
            <p className="card-reason" style={{ marginTop: '0.6rem' }}>{item.desc}</p>
          </div>
        ))}
      </div>
    </main>
  );
}

// ─── Error Screen ──────────────────────────────────────────────────
function ErrorScreen({
  domain,
  message,
  code,
  onRetry,
}: {
  domain?: string;
  message: string;
  code: string | null;
  onRetry: () => void;
}) {
  const headline =
    code && (DIEGETIC_MESSAGES as Record<string, string>)[code]
      ? (DIEGETIC_MESSAGES as Record<string, string>)[code]
      : DIEGETIC_MESSAGES.SEANCE_SEVERED;

  const cleanDomain = (domain || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');

  return (
    <main className="report-stack" style={{ maxWidth: '720px', margin: '1.5rem auto' }}>
      <section className="wp-card" style={{ textAlign: 'center' }}>
        <span className="status-badge tone-inconclusive">
          {code === 'CANNOT_DETERMINE' ? 'Inconclusive' : 'Inspection Halted'}
        </span>
        <h2 style={{ marginTop: '0.9rem', marginBottom: '0.5rem', fontSize: '1.2rem' }}>{headline}</h2>
        <p className="muted" style={{ lineHeight: 1.6 }}>{message}</p>
        <div style={{ marginTop: '1.5rem' }}>
          <button type="button" className="wp-btn wp-btn-secondary" onClick={onRetry}>
            ← Return to Domain Inspector
          </button>
        </div>
      </section>

      {cleanDomain && cleanDomain.includes('.') && (
        <VerificationFlagCard
          domain={cleanDomain}
          currentDetectedStatus={code === 'CANNOT_DETERMINE' ? 'Inconclusive (422)' : 'Inspection error'}
        />
      )}
    </main>
  );
}

// ─── User Verification Flag Form ───────────────────────────────────
const CLAIM_LABELS: Record<VerificationClaimType, string> = {
  retired_closed: 'Retired / Closed',
  active: 'Active / Live Service',
  parked: 'Parked / For Sale',
  pivoted: 'Pivoted to New Service',
  relaunched: 'Relaunched',
  needs_review: 'Needs Manual Review',
};

function VerificationFlagCard({
  domain,
  currentDetectedStatus,
}: {
  domain: string;
  currentDetectedStatus?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [claimedStatus, setClaimedStatus] = useState<VerificationClaimType>('retired_closed');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [reporterLabel, setReporterLabel] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedFlag, setSubmittedFlag] = useState<{
    flagId: string;
    domain: string;
    claimedStatus: string;
    submittedAt: string;
  } | null>(null);

  const handleSubmitFlag = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(API_BASE + '/api/verify-flag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain,
          claimedStatus,
          evidenceUrl: evidenceUrl.trim() || undefined,
          reporterLabel: reporterLabel.trim() || undefined,
          notes: notes.trim(),
          currentDetectedStatus,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.message || data?.error || `Submission failed (${res.status})`);
      }
      setSubmittedFlag(data.flag);
      setNotes('');
      setEvidenceUrl('');
    } catch (err: any) {
      setSubmitError(err?.message || 'Unable to submit verification flag.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="wp-card" aria-label="User verification flag">
      <div className="card-head-row">
        <div>
          <h2 className="card-section-title" style={{ margin: 0 }}>
            Report Status Discrepancy / Flag for Verification
          </h2>
          <p className="muted" style={{ margin: '0.25rem 0 0', fontSize: '0.84rem' }}>
            Notice an outdated or misclassified lifecycle status for <span className="mono">{domain}</span>? Submit evidence to the admin review queue.
          </p>
        </div>
        <button
          type="button"
          className="wp-btn wp-btn-secondary"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? 'Hide Flag Form' : 'Flag Status'}
        </button>
      </div>

      {submittedFlag && (
        <div className="wp-alert wp-alert-success" style={{ marginTop: '1rem' }}>
          <strong>Verification flag queued (pending admin review).</strong>
          <div className="mono" style={{ fontSize: '0.78rem', marginTop: '0.3rem' }}>
            Flag ID: {submittedFlag.flagId} · Domain: {submittedFlag.domain} · Claim: {CLAIM_LABELS[submittedFlag.claimedStatus as VerificationClaimType] || submittedFlag.claimedStatus}
          </div>
        </div>
      )}

      {expanded && (
        <form onSubmit={handleSubmitFlag} className="wp-form-grid" style={{ marginTop: '1rem' }}>
          <div className="wp-form-row-2">
            <label className="wp-field">
              <span className="wp-label">Proposed Lifecycle Status</span>
              <select
                className="wp-select"
                value={claimedStatus}
                onChange={(e) => setClaimedStatus(e.target.value as VerificationClaimType)}
              >
                <option value="retired_closed">Retired / Closed</option>
                <option value="active">Active / Live Service</option>
                <option value="parked">Parked / For Sale</option>
                <option value="pivoted">Pivoted to New Service</option>
                <option value="relaunched">Relaunched</option>
                <option value="needs_review">Needs Manual Review</option>
              </select>
            </label>

            <label className="wp-field">
              <span className="wp-label">Evidence URL (Optional)</span>
              <input
                type="url"
                className="wp-input"
                placeholder="https://en.wikipedia.org/... or official notice"
                value={evidenceUrl}
                onChange={(e) => setEvidenceUrl(e.target.value)}
              />
            </label>
          </div>

          <label className="wp-field">
            <span className="wp-label">Reporter Name / Handle (Optional)</span>
            <input
              type="text"
              className="wp-input"
              placeholder="Public Reporter"
              maxLength={80}
              value={reporterLabel}
              onChange={(e) => setReporterLabel(e.target.value)}
            />
          </label>

          <label className="wp-field">
            <span className="wp-label">Supporting Notes &amp; Evidence (Required, min 5 chars)</span>
            <textarea
              className="wp-textarea"
              rows={3}
              required
              minLength={5}
              maxLength={800}
              placeholder="Explain why the detected status is inaccurate (e.g., index page displays a shutdown notice, domain redirected to a different product, etc.)."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>

          {submitError && <div className="wp-alert wp-alert-error">{submitError}</div>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <button type="submit" className="wp-btn wp-btn-primary" disabled={submitting}>
              {submitting ? 'Submitting Flag…' : 'Submit to Review Queue'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

// ─── Admin Verify Panel (/admin/verify) ────────────────────────────
const ADMIN_TOKEN_STORAGE_KEY = 'webpulse_admin_session_token';
const ADMIN_SUBJECT_STORAGE_KEY = 'webpulse_admin_session_subject';

type FinalVerifyStatus = Exclude<VerificationClaimType, 'needs_review'>;

function toFinalVerifyStatus(claim: VerificationClaimType): FinalVerifyStatus {
  return claim === 'needs_review' ? 'retired_closed' : claim;
}

function AdminVerifyScreen({
  onClose,
  onInspectDomain,
}: {
  onClose: () => void;
  onInspectDomain: (domain: string) => void;
}) {
  const [authToken, setAuthToken] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem(ADMIN_TOKEN_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [authSubject, setAuthSubject] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem(ADMIN_SUBJECT_STORAGE_KEY) || 'admin';
    } catch {
      return 'admin';
    }
  });

  const [loginMode, setLoginMode] = useState<'token' | 'credentials'>('token');
  const [tokenInput, setTokenInput] = useState('');
  const [usernameInput, setUsernameInput] = useState('admin');
  const [passwordInput, setPasswordInput] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [flags, setFlags] = useState<VerificationFlagItem[]>([]);
  const [counts, setCounts] = useState<Record<'pending' | 'approved' | 'rejected' | 'all', number>>({
    pending: 0,
    approved: 0,
    rejected: 0,
    all: 0,
  });
  const [storageMode, setStorageMode] = useState<string>('');
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Per-flag approval drafts & inspected live evidence
  const [decisionDrafts, setDecisionDrafts] = useState<
    Record<string, { finalStatus: FinalVerifyStatus; reason: string; adminNote: string }>
  >({});
  const [evidenceByDomain, setEvidenceByDomain] = useState<Record<string, AdminEvidencePayload>>({});
  const [inspectingDomain, setInspectingDomain] = useState<string | null>(null);
  const [busyFlagId, setBusyFlagId] = useState<string | null>(null);

  // Direct manual verify panel
  const [directDomain, setDirectDomain] = useState('');
  const [directStatus, setDirectStatus] = useState<FinalVerifyStatus>('retired_closed');
  const [directReason, setDirectReason] = useState('');
  const [directNote, setDirectNote] = useState('');
  const [directBusy, setDirectBusy] = useState(false);

  const clearSession = () => {
    setAuthToken('');
    setFlags([]);
    try {
      window.sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
      window.sessionStorage.removeItem(ADMIN_SUBJECT_STORAGE_KEY);
    } catch {}
  };

  const fetchQueue = async (filter: 'pending' | 'approved' | 'rejected' | 'all' = statusFilter, tokenOverride?: string) => {
    const activeTok = tokenOverride ?? authToken;
    if (!activeTok) return;
    setQueueLoading(true);
    setQueueError(null);
    try {
      const res = await fetch(`${API_BASE}/api/admin/verify?status=${encodeURIComponent(filter)}`, {
        headers: {
          Authorization: `Bearer ${activeTok}`,
        },
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        clearSession();
        throw new Error('Admin session expired or unauthorized. Please authenticate again.');
      }
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `Failed to load queue (${res.status})`);
      }
      const nextFlags: VerificationFlagItem[] = Array.isArray(data.flags) ? data.flags : [];
      setFlags(nextFlags);
      if (data.counts) setCounts(data.counts);
      if (data.storage) setStorageMode(data.storage);
      setDecisionDrafts((prev) => {
        const next = { ...prev };
        for (const f of nextFlags) {
          if (!next[f.flagId]) {
            next[f.flagId] = {
              finalStatus: toFinalVerifyStatus(f.claimedStatus),
              reason: '',
              adminNote: '',
            };
          }
        }
        return next;
      });
    } catch (err: any) {
      setQueueError(err?.message || 'Unable to load verification queue.');
    } finally {
      setQueueLoading(false);
    }
  };

  useEffect(() => {
    if (authToken) {
      void fetchQueue(statusFilter, authToken);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authToken, statusFilter]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError(null);
    try {
      const payload =
        loginMode === 'token'
          ? { action: 'login', token: tokenInput.trim() }
          : { action: 'login', username: usernameInput.trim(), password: passwordInput };
      const res = await fetch(`${API_BASE}/api/admin/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.token) {
        throw new Error(data?.error || `Authentication failed (${res.status})`);
      }
      setAuthToken(data.token);
      setAuthSubject(data.subject || 'admin');
      try {
        window.sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, data.token);
        window.sessionStorage.setItem(ADMIN_SUBJECT_STORAGE_KEY, data.subject || 'admin');
      } catch {}
      setTokenInput('');
      setPasswordInput('');
    } catch (err: any) {
      setLoginError(err?.message || 'Login failed.');
    } finally {
      setLoginLoading(false);
    }
  };

  const inspectLiveEvidence = async (dom: string) => {
    const clean = dom.trim().toLowerCase();
    if (!clean || !authToken) return;
    setInspectingDomain(clean);
    setQueueError(null);
    try {
      const res = await fetch(`${API_BASE}/api/admin/verify?inspect=${encodeURIComponent(clean)}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        clearSession();
        throw new Error('Admin session expired.');
      }
      if (!res.ok || !data?.ok || !data?.evidence) {
        throw new Error(data?.error || `Evidence probe failed (${res.status})`);
      }
      setEvidenceByDomain((prev) => ({ ...prev, [clean]: data.evidence }));
    } catch (err: any) {
      setQueueError(err?.message || 'Failed to gather live evidence.');
    } finally {
      setInspectingDomain(null);
    }
  };

  const handleResolveFlag = async (flag: VerificationFlagItem, action: 'approve' | 'reject') => {
    if (!authToken) return;
    const draft = decisionDrafts[flag.flagId] || {
      finalStatus: toFinalVerifyStatus(flag.claimedStatus),
      reason: '',
      adminNote: '',
    };
    setBusyFlagId(flag.flagId);
    setActionMessage(null);
    setQueueError(null);
    try {
      const evidenceSnapshot = evidenceByDomain[flag.domain]?.dbRecord?.rawFootprint;
      const res = await fetch(`${API_BASE}/api/admin/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          action,
          flagId: flag.flagId,
          domain: flag.domain,
          finalStatus: draft.finalStatus,
          reason: draft.reason.trim() || undefined,
          adminNote: draft.adminNote.trim() || undefined,
          evidenceSnapshot,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        clearSession();
        throw new Error('Admin session expired.');
      }
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `Action failed (${res.status})`);
      }
      setActionMessage(
        action === 'approve'
          ? `Approved & verified ${flag.domain} as ${CLAIM_LABELS[draft.finalStatus]} (saved to ${data.storage}).`
          : `Rejected flag ${flag.flagId} for ${flag.domain}.`
      );
      await fetchQueue(statusFilter);
    } catch (err: any) {
      setQueueError(err?.message || 'Failed to resolve verification flag.');
    } finally {
      setBusyFlagId(null);
    }
  };

  const handleDirectVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = directDomain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/[/?#].*$/, '');
    if (!clean || !authToken) return;
    setDirectBusy(true);
    setActionMessage(null);
    setQueueError(null);
    try {
      const res = await fetch(`${API_BASE}/api/admin/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          action: 'approve',
          domain: clean,
          finalStatus: directStatus,
          reason: directReason.trim() || undefined,
          adminNote: directNote.trim() || undefined,
          evidenceSnapshot: evidenceByDomain[clean]?.dbRecord?.rawFootprint,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `Direct verify failed (${res.status})`);
      }
      setActionMessage(`Verified ${clean} as ${CLAIM_LABELS[directStatus]} in WebPulse registry (${data.storage}).`);
      setDirectDomain('');
      setDirectReason('');
      setDirectNote('');
    } catch (err: any) {
      setQueueError(err?.message || 'Direct verification failed.');
    } finally {
      setDirectBusy(false);
    }
  };

  return (
    <main className="report-stack">
      <div className="page-header-bar" style={{ marginBottom: 0 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
            <h1 className="page-title">Admin Verification Console</h1>
            <span className="path-chip">/admin/verify</span>
          </div>
          <p className="page-subtitle">
            Review community verification flags, inspect live Reality Check &amp; Wikipedia evidence, and publish verified verdicts.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {authToken && (
            <button type="button" className="wp-btn wp-btn-secondary" onClick={clearSession}>
              Sign Out ({authSubject})
            </button>
          )}
          <button type="button" className="wp-btn wp-btn-secondary" onClick={onClose}>
            ← Inspector
          </button>
        </div>
      </div>

      {!authToken ? (
        <section className="wp-card" style={{ maxWidth: '520px', width: '100%', margin: '1rem auto' }}>
          <h2 className="card-section-title">Admin Authentication Required</h2>
          <p className="muted" style={{ marginTop: 0, fontSize: '0.88rem' }}>
            Authenticate with your server <code>ADMIN_VERIFY_TOKEN</code> or admin username/password to review pending flags.
          </p>

          <div className="filter-tabs" style={{ marginBottom: '1rem' }}>
            <button
              type="button"
              className={`filter-tab ${loginMode === 'token' ? 'active' : ''}`}
              onClick={() => setLoginMode('token')}
            >
              Verify Token
            </button>
            <button
              type="button"
              className={`filter-tab ${loginMode === 'credentials' ? 'active' : ''}`}
              onClick={() => setLoginMode('credentials')}
            >
              Username &amp; Password
            </button>
          </div>

          <form onSubmit={handleLogin} className="wp-form-grid">
            {loginMode === 'token' ? (
              <label className="wp-field">
                <span className="wp-label">ADMIN_VERIFY_TOKEN</span>
                <input
                  type="password"
                  className="wp-input"
                  required
                  autoComplete="current-password"
                  placeholder="Enter ADMIN_VERIFY_TOKEN"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                />
              </label>
            ) : (
              <>
                <label className="wp-field">
                  <span className="wp-label">Username</span>
                  <input
                    type="text"
                    className="wp-input"
                    required
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                  />
                </label>
                <label className="wp-field">
                  <span className="wp-label">Password</span>
                  <input
                    type="password"
                    className="wp-input"
                    required
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                  />
                </label>
              </>
            )}

            {loginError && <div className="wp-alert wp-alert-error">{loginError}</div>}

            <button type="submit" className="wp-btn wp-btn-primary" disabled={loginLoading}>
              {loginLoading ? 'Verifying…' : 'Unlock Admin Console'}
            </button>
          </form>
        </section>
      ) : (
        <>
          {actionMessage && <div className="wp-alert wp-alert-success">{actionMessage}</div>}
          {queueError && <div className="wp-alert wp-alert-error">{queueError}</div>}

          <section className="wp-card">
            <div className="card-head-row" style={{ marginBottom: '0.85rem' }}>
              <h2 className="card-section-title" style={{ margin: 0 }}>Direct Registry Verification</h2>
              <span className="path-chip">Manual Override</span>
            </div>
            <form onSubmit={handleDirectVerify} className="wp-form-grid">
              <div className="wp-form-row-2">
                <label className="wp-field">
                  <span className="wp-label">Target Domain</span>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <input
                      type="text"
                      className="wp-input"
                      required
                      placeholder="example.com"
                      value={directDomain}
                      onChange={(e) => setDirectDomain(e.target.value)}
                    />
                    <button
                      type="button"
                      className="wp-btn wp-btn-secondary"
                      disabled={!directDomain.trim() || inspectingDomain !== null}
                      onClick={() => void inspectLiveEvidence(directDomain.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, ''))}
                    >
                      {inspectingDomain && directDomain.includes(inspectingDomain) ? 'Probing…' : 'Probe'}
                    </button>
                  </div>
                </label>
                <label className="wp-field">
                  <span className="wp-label">Verified Classification</span>
                  <select
                    className="wp-select"
                    value={directStatus}
                    onChange={(e) => setDirectStatus(e.target.value as FinalVerifyStatus)}
                  >
                    <option value="retired_closed">Retired / Closed (artifact)</option>
                    <option value="active">Active (alive)</option>
                    <option value="parked">Parked (parked)</option>
                    <option value="pivoted">Pivoted (pivoted)</option>
                    <option value="relaunched">Relaunched (revived)</option>
                  </select>
                </label>
              </div>
              <div className="wp-form-row-2">
                <label className="wp-field">
                  <span className="wp-label">Public Reason (Optional)</span>
                  <input
                    type="text"
                    className="wp-input"
                    placeholder="e.g., Official closure notice verified on index page"
                    value={directReason}
                    onChange={(e) => setDirectReason(e.target.value)}
                  />
                </label>
                <label className="wp-field">
                  <span className="wp-label">Admin Audit Note (Optional)</span>
                  <input
                    type="text"
                    className="wp-input"
                    placeholder="Internal audit reference or source URL"
                    value={directNote}
                    onChange={(e) => setDirectNote(e.target.value)}
                  />
                </label>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="wp-btn wp-btn-primary" disabled={directBusy}>
                  {directBusy ? 'Saving Verdict…' : 'Verify & Save to WebPulse DB'}
                </button>
              </div>
            </form>

            {directDomain && evidenceByDomain[directDomain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '')] && (
              <AdminEvidencePanel
                evidence={
                  evidenceByDomain[
                    directDomain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '')
                  ]
                }
              />
            )}
          </section>

          <section className="wp-card">
            <div className="admin-toolbar">
              <div className="filter-tabs" style={{ marginBottom: 0 }}>
                {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`filter-tab ${statusFilter === st ? 'active' : ''}`}
                    onClick={() => setStatusFilter(st)}
                  >
                    {st.charAt(0).toUpperCase() + st.slice(1)} ({counts[st] ?? 0})
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                {storageMode && <span className="path-chip">Storage: {storageMode}</span>}
                <button
                  type="button"
                  className="wp-btn wp-btn-secondary"
                  onClick={() => void fetchQueue(statusFilter)}
                  disabled={queueLoading}
                >
                  {queueLoading ? 'Refreshing…' : 'Refresh Queue'}
                </button>
              </div>
            </div>

            {queueLoading && flags.length === 0 ? (
              <p className="muted" style={{ margin: '1rem 0 0' }}>Loading verification flags…</p>
            ) : flags.length === 0 ? (
              <p className="muted" style={{ margin: '1rem 0 0' }}>
                No {statusFilter === 'all' ? '' : statusFilter} verification flags in queue.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1rem' }}>
                {flags.map((f) => {
                  const draft = decisionDrafts[f.flagId] || {
                    finalStatus: toFinalVerifyStatus(f.claimedStatus),
                    reason: '',
                    adminNote: '',
                  };
                  const ev = evidenceByDomain[f.domain];
                  const isBusy = busyFlagId === f.flagId;
                  const statusTone =
                    f.status === 'approved' ? 'active' : f.status === 'rejected' ? 'retired' : 'parked';

                  return (
                    <article key={f.flagId} className="admin-flag-card">
                      <div className="card-head-row" style={{ flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
                          <span className="card-domain-title" style={{ fontSize: '1.05rem' }}>{f.domain}</span>
                          <span className={`status-badge tone-${statusTone}`}>{f.status}</span>
                          <span className="path-chip">Claim: {CLAIM_LABELS[f.claimedStatus] || f.claimedStatus}</span>
                          {f.currentDetectedStatus && (
                            <span className="path-chip">Detected: {f.currentDetectedStatus}</span>
                          )}
                        </div>
                        <span className="mono muted" style={{ fontSize: '0.76rem' }}>
                          {new Date(f.submittedAt).toLocaleString()} · {f.reporterLabel || 'Public Reporter'}
                        </span>
                      </div>

                      <p className="card-reason" style={{ marginTop: '0.65rem' }}>{f.notes}</p>

                      {f.evidenceUrl && (
                        <div style={{ marginTop: '0.45rem', fontSize: '0.84rem' }}>
                          Evidence Link:{' '}
                          <a href={f.evidenceUrl} target="_blank" rel="noreferrer" className="mono">
                            {f.evidenceUrl} ↗
                          </a>
                        </div>
                      )}

                      {f.adminDecision && (
                        <div className="wp-alert wp-alert-info" style={{ marginTop: '0.75rem' }}>
                          <strong>Decision ({f.reviewedBy || 'admin'}):</strong> {f.adminDecision.lifeStatus} / {f.adminDecision.serviceType} — {f.adminDecision.reason}
                          {f.adminDecision.note && <div className="muted">Note: {f.adminDecision.note}</div>}
                        </div>
                      )}

                      <div className="admin-actions-row">
                        <button
                          type="button"
                          className="wp-btn wp-btn-secondary"
                          disabled={inspectingDomain === f.domain}
                          onClick={() => void inspectLiveEvidence(f.domain)}
                        >
                          {inspectingDomain === f.domain ? 'Probing Live Evidence…' : 'Inspect Live Evidence'}
                        </button>
                        <button
                          type="button"
                          className="wp-btn wp-btn-secondary"
                          onClick={() => onInspectDomain(f.domain)}
                        >
                          Open in Inspector ↗
                        </button>
                      </div>

                      {ev && <AdminEvidencePanel evidence={ev} />}

                      {f.status === 'pending' && (
                        <div className="wp-form-grid" style={{ marginTop: '0.9rem', paddingTop: '0.85rem', borderTop: '1px solid var(--border)' }}>
                          <div className="wp-form-row-2">
                            <label className="wp-field">
                              <span className="wp-label">Final Registry Verdict</span>
                              <select
                                className="wp-select"
                                value={draft.finalStatus}
                                onChange={(e) =>
                                  setDecisionDrafts((prev) => ({
                                    ...prev,
                                    [f.flagId]: { ...draft, finalStatus: e.target.value as FinalVerifyStatus },
                                  }))
                                }
                              >
                                <option value="retired_closed">Retired / Closed (artifact)</option>
                                <option value="active">Active (alive)</option>
                                <option value="parked">Parked (parked)</option>
                                <option value="pivoted">Pivoted (pivoted)</option>
                                <option value="relaunched">Relaunched (revived)</option>
                              </select>
                            </label>

                            <label className="wp-field">
                              <span className="wp-label">Public Reason Override (Optional)</span>
                              <input
                                type="text"
                                className="wp-input"
                                placeholder="Defaults to verified claim reason"
                                value={draft.reason}
                                onChange={(e) =>
                                  setDecisionDrafts((prev) => ({
                                    ...prev,
                                    [f.flagId]: { ...draft, reason: e.target.value },
                                  }))
                                }
                              />
                            </label>
                          </div>

                          <label className="wp-field">
                            <span className="wp-label">Admin Review Note (Optional)</span>
                            <input
                              type="text"
                              className="wp-input"
                              placeholder="Audit note saved alongside verdict"
                              value={draft.adminNote}
                              onChange={(e) =>
                                setDecisionDrafts((prev) => ({
                                  ...prev,
                                  [f.flagId]: { ...draft, adminNote: e.target.value },
                                }))
                              }
                            />
                          </label>

                          <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="wp-btn wp-btn-danger"
                              disabled={isBusy}
                              onClick={() => void handleResolveFlag(f, 'reject')}
                            >
                              {isBusy ? 'Processing…' : 'Reject Flag'}
                            </button>
                            <button
                              type="button"
                              className="wp-btn wp-btn-primary"
                              disabled={isBusy}
                              onClick={() => void handleResolveFlag(f, 'approve')}
                            >
                              {isBusy ? 'Saving…' : 'Approve & Verify in DB'}
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}

function AdminEvidencePanel({ evidence }: { evidence: AdminEvidencePayload }) {
  return (
    <div className="admin-evidence-box">
      <div className="section-kicker" style={{ marginBottom: '0.55rem' }}>
        Live Recon Evidence · {evidence.domain}
      </div>
      <div className="admin-evidence-grid">
        <div className="wp-subcard">
          <div style={{ fontWeight: 600, fontSize: '0.84rem', marginBottom: '0.35rem' }}>Reality Check (Live HTTP)</div>
          {evidence.realityCheck ? (
            <div className="mono" style={{ fontSize: '0.78rem', lineHeight: 1.5 }}>
              <div>Outcome: <strong>{evidence.realityCheck.outcome}</strong></div>
              <div>HTTP Status: {evidence.realityCheck.httpStatus ?? 'N/A'} ({evidence.realityCheck.durationMs}ms)</div>
              {evidence.realityCheck.title && <div>Title: {evidence.realityCheck.title}</div>}
              {evidence.realityCheck.matchedSignals?.length > 0 && (
                <div>Signals: {evidence.realityCheck.matchedSignals.join(', ')}</div>
              )}
              {evidence.realityCheck.bodySnippet && (
                <div className="muted" style={{ marginTop: '0.3rem', fontFamily: 'var(--sans)' }}>
                  {evidence.realityCheck.bodySnippet}
                </div>
              )}
            </div>
          ) : (
            <div className="muted" style={{ fontSize: '0.82rem' }}>Unavailable</div>
          )}
        </div>

        <div className="wp-subcard">
          <div style={{ fontWeight: 600, fontSize: '0.84rem', marginBottom: '0.35rem' }}>Wikipedia &amp; Closure Parser</div>
          {evidence.wikipedia ? (
            <div style={{ fontSize: '0.8rem', lineHeight: 1.5 }}>
              <div>
                <a href={evidence.wikipedia.url} target="_blank" rel="noreferrer">
                  <strong>{evidence.wikipedia.title}</strong> ↗
                </a>
              </div>
              {evidence.wikipedia.closure?.closed ? (
                <div className="mono" style={{ color: 'var(--status-retired-fg)', marginTop: '0.25rem' }}>
                  Closure detected ({evidence.wikipedia.closure.source}
                  {evidence.wikipedia.closure.year ? `, ${evidence.wikipedia.closure.year}` : ''}):{' '}
                  {evidence.wikipedia.closure.evidence}
                </div>
              ) : (
                <div className="muted" style={{ marginTop: '0.2rem' }}>No explicit closure signal parsed.</div>
              )}
              <p className="muted" style={{ margin: '0.35rem 0 0' }}>
                {evidence.wikipedia.extract.slice(0, 260)}…
              </p>
            </div>
          ) : (
            <div className="muted" style={{ fontSize: '0.82rem' }}>No Wikipedia article matched.</div>
          )}
        </div>

        <div className="wp-subcard">
          <div style={{ fontWeight: 600, fontSize: '0.84rem', marginBottom: '0.35rem' }}>Existing DB Record</div>
          {evidence.dbRecord ? (
            <div className="mono" style={{ fontSize: '0.78rem', lineHeight: 1.5 }}>
              <div>Status: {evidence.dbRecord.status}</div>
              <div>
                Verdict: {evidence.dbRecord.verdict?.life_status || '—'} / {evidence.dbRecord.verdict?.service_type || '—'}
              </div>
              <div>Admin Verified: {String(Boolean(evidence.dbRecord.adminVerification?.verified))}</div>
              {evidence.dbRecord.verdict?.reason && (
                <div className="muted" style={{ fontFamily: 'var(--sans)', marginTop: '0.25rem' }}>
                  {evidence.dbRecord.verdict.reason}
                </div>
              )}
            </div>
          ) : (
            <div className="muted" style={{ fontSize: '0.82rem' }}>No existing DB record.</div>
          )}
        </div>
      </div>
    </div>
  );
}
