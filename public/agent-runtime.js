(() => {
  const MANIFEST_URL = '/agent-manifest.json';
  const ALLOWED_PEERS = new Set(['https://neuro.saturumah.net']);

  // Client-memory-only BYOK config (never sent to WebPulse backend)
  const byokSession = {
    provider: 'openrouter',
    model: 'google/gemma-4-31b-it:free',
    apiKey: '',
  };

  let cachedManifest = null;

  async function loadManifest() {
    if (cachedManifest) return cachedManifest;
    const res = await fetch(MANIFEST_URL, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Manifest fetch failed: ${res.status}`);
    cachedManifest = await res.json();
    return cachedManifest;
  }

  function setByokConfig({ provider, model, apiKey } = {}) {
    if (typeof provider === 'string' && provider.trim()) byokSession.provider = provider.trim();
    if (typeof model === 'string' && model.trim()) byokSession.model = model.trim();
    if (typeof apiKey === 'string') byokSession.apiKey = apiKey.trim();
    return { provider: byokSession.provider, model: byokSession.model, hasKey: Boolean(byokSession.apiKey) };
  }

  function defaultConsentPrompt(tool, args) {
    return window.confirm(
      `[WebPulse Mesh Consent Gate]\nAction: ${tool.name} (${tool.effect})\nTarget: ${args?.domain || args?.q || 'n/a'}\nProceed?`
    );
  }

  async function invokeTool(toolId, args = {}, opts = {}) {
    const manifest = await loadManifest();
    const tool = (manifest.tools || []).find((t) => t.id === toolId);
    if (!tool) throw new Error(`Unknown tool: ${toolId}`);

    const needsConsent = tool.requires_confirmation || tool.effect === 'write' || tool.effect === 'irreversible';
    if (needsConsent) {
      const approve = typeof opts.onConsent === 'function' ? await opts.onConsent(tool, args) : defaultConsentPrompt(tool, args);
      if (!approve) return { status: 'cancelled', toolId };
    }

    if (toolId === 'draft_field_note') {
      return { status: 'drafted', draft: { domain: args.domain, note: args.note, createdAt: new Date().toISOString() } };
    }

    const method = (tool.method || 'GET').toUpperCase();
    if (method === 'GET') {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(args || {})) {
        if (v !== undefined && v !== null && String(v) !== '') qs.set(k, String(v));
      }
      const url = qs.toString() ? `${tool.endpoint}?${qs.toString()}` : tool.endpoint;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      const data = await res.json().catch(() => ({}));
      return { status: res.status, ok: res.ok, data };
    }

    const res = await fetch(tool.endpoint, {
      method,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(args || {}),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, data };
  }

  async function handoffPeer(peerUrl, payload = {}, opts = {}) {
    const normalized = String(peerUrl || '').replace(/\/+$/, '');
    if (!ALLOWED_PEERS.has(normalized)) {
      throw new Error(`Peer not in allowlist: ${peerUrl}`);
    }
    const ok = typeof opts.onConsent === 'function'
      ? await opts.onConsent({ id: 'peer_handoff', name: 'Peer Handoff', effect: 'write' }, { peerUrl: normalized, ...payload })
      : window.confirm(`[Peer Handoff Consent]\nSend context to ${normalized}?`);
    if (!ok) return { status: 'cancelled', peer: normalized };
    return { status: 'approved_handoff', peer: normalized, manifestUrl: `${normalized}/agent-manifest.json` };
  }

  window.WebPulseAgentRuntime = {
    version: '0.1.0-mvp',
    loadManifest,
    setByokConfig,
    invokeTool,
    handoffPeer,
  };
})();
