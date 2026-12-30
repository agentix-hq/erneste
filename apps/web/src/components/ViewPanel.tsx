import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  GitMerge,
  Lock,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';

export interface ViewSummary {
  id: string;
  title: string;
  description: string;
  hasQuery: boolean;
  shareLatest: boolean;
  shareSpecificVersions: boolean;
  publicSlug: string | null;
  lastRefreshedAt: string | null;
  updatedAt: string;
}

export interface ViewDetailResponse {
  view: ViewSummary;
  mode: 'draft' | 'live';
  activeRef: string;
  draftStatus: {
    hasDraft: boolean;
    aheadCount: number;
    draftSha: string | null;
    mainSha: string | null;
  };
  bundle: {
    ok: boolean;
    code?: string;
    errors: string[];
    warnings: string[];
  };
  inputs: Record<string, unknown>;
  cachedData: unknown;
  cachedAt: string | null;
  history: Array<{ sha: string; subject: string; body: string; createdAt: string }>;
  snapshots: Array<{
    id: string;
    versionNumber: number;
    commitSha: string;
    shareToken: string;
    revokedAt: string | null;
    createdAt: string;
  }>;
}

function buildSandboxedViewSrcDoc(bundleCode: string): string {
  // Rewrite bare ESM imports of @erneste/ui & react to read from the pre-bundled runtime globals
  const rewritten = bundleCode
    .replace(
      /import\s+React\s+from\s+["']react["'];?/g,
      'const React = window.__ERNESTE_REACT__;',
    )
    .replace(
      /import\s+\*\s+as\s+React\s+from\s+["']react["'];?/g,
      'const React = window.__ERNESTE_REACT__;',
    )
    .replace(
      /import\s+\{([^}]+)\}\s+from\s+["']react["'];?/g,
      'const {$1} = window.__ERNESTE_REACT__;',
    )
    .replace(
      /import\s+\{([^}]+)\}\s+from\s+["']@erneste\/ui["'];?/g,
      'const {$1} = window.__ERNESTE_UI__;',
    )
    .replace(/export\s+\{\s*([a-zA-Z0-9_$]+)\s+as\s+default\s*\};?/g, 'window.__ERNESTE_APP__ = $1;')
    .replace(/export\s+default\s+/g, 'window.__ERNESTE_APP__ = ');

  const safeCode = rewritten.replace(/<\/script>/gi, '<\\/script>');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';" />
  <style>
    :root {
      --bg: #0f1115;
      --surface: #161922;
      --border: #262b38;
      --text: #eef1f7;
      --muted: #8b95a7;
      --accent: #6366f1;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--text);
      font-size: 13px;
      line-height: 1.45;
    }
    .e-card { border: 1px solid var(--border); background: var(--surface); border-radius: 10px; padding: 14px; margin-bottom: 12px; }
    .e-card-title { font-weight: 600; font-size: 14px; margin-bottom: 4px; }
    .e-card-sub { font-size: 12px; color: var(--muted); margin-bottom: 10px; }
    .e-metric { border: 1px solid var(--border); background: var(--bg); border-radius: 8px; padding: 10px 12px; }
    .e-metric-label { font-size: 11px; color: var(--muted); }
    .e-metric-val { font-size: 20px; font-weight: 600; margin-top: 2px; }
    .e-badge { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 500; border: 1px solid var(--border); background: var(--bg); }
    .e-btn { border: 1px solid var(--border); background: var(--surface); color: var(--text); border-radius: 6px; padding: 6px 10px; font-size: 12px; cursor: pointer; }
    .e-btn-primary { background: var(--accent); border-color: var(--accent); color: #fff; }
    table.e-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    table.e-table th, table.e-table td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); }
    table.e-table th { color: var(--muted); font-weight: 500; font-size: 11px; }
    .e-bar-row { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; font-size: 12px; }
    .e-bar-track { flex: 1; height: 8px; background: var(--bg); border-radius: 999px; overflow: hidden; }
    .e-bar-fill { height: 100%; background: var(--accent); border-radius: 999px; }
  </style>
</head>
<body>
  <div id="root"></div>
  <script>
    (function() {
      // Minimal lightweight React-compatible element & DOM renderer for zero-network sandboxed iframe
      function createElement(type, props, ...children) {
        return { type, props: { ...(props || {}), children: children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false) } };
      }
      const Fragment = Symbol('Fragment');
      let stateSlots = [];
      let stateCursor = 0;
      let rerenderFn = () => {};
      function useState(initial) {
        const idx = stateCursor++;
        if (!(idx in stateSlots)) stateSlots[idx] = typeof initial === 'function' ? initial() : initial;
        const setState = (next) => {
          stateSlots[idx] = typeof next === 'function' ? next(stateSlots[idx]) : next;
          rerenderFn();
        };
        return [stateSlots[idx], setState];
      }
      function useMemo(fn) { return fn(); }
      function useCallback(fn) { return fn; }
      function useEffect() {}
      window.__ERNESTE_REACT__ = { createElement, Fragment, useState, useMemo, useCallback, useEffect };

      function Card({ title, subtitle, children }) {
        return createElement('div', { className: 'e-card' },
          title ? createElement('div', { className: 'e-card-title' }, title) : null,
          subtitle ? createElement('div', { className: 'e-card-sub' }, subtitle) : null,
          children
        );
      }
      function Metric({ label, value, delta }) {
        return createElement('div', { className: 'e-metric' },
          createElement('div', { className: 'e-metric-label' }, label),
          createElement('div', { className: 'e-metric-val' }, String(value ?? '—')),
          delta ? createElement('div', { className: 'e-metric-label' }, delta) : null
        );
      }
      function Badge({ children }) {
        return createElement('span', { className: 'e-badge' }, children);
      }
      function Button({ children, onClick, variant }) {
        return createElement('button', { className: variant === 'primary' ? 'e-btn e-btn-primary' : 'e-btn', onClick }, children);
      }
      function Table({ columns = [], rows = [] }) {
        return createElement('table', { className: 'e-table' },
          createElement('thead', null, createElement('tr', null, columns.map((c, i) => createElement('th', { key: i }, c.label || c.key)))),
          createElement('tbody', null, rows.map((r, ri) => createElement('tr', { key: ri }, columns.map((c, ci) => createElement('td', { key: ci }, String(r?.[c.key] ?? ''))))))
        );
      }
      function BarChart({ data = [], max }) {
        const peak = max || Math.max(1, ...data.map(d => Number(d.value) || 0));
        return createElement('div', null, data.map((d, i) =>
          createElement('div', { key: i, className: 'e-bar-row' },
            createElement('span', { style: 'width: 110px; color: var(--muted);' }, d.label),
            createElement('div', { className: 'e-bar-track' }, createElement('div', { className: 'e-bar-fill', style: 'width:' + Math.min(100, Math.round((Number(d.value) / peak) * 100)) + '%' })),
            createElement('span', { style: 'width: 48px; text-align: right;' }, String(d.value))
          )
        ));
      }
      window.__ERNESTE_UI__ = { Card, Metric, Badge, Button, Table, BarChart };

      function toDom(vnode) {
        if (vnode === null || vnode === undefined || typeof vnode === 'boolean') return document.createTextNode('');
        if (typeof vnode === 'string' || typeof vnode === 'number') return document.createTextNode(String(vnode));
        if (Array.isArray(vnode)) {
          const frag = document.createDocumentFragment();
          vnode.forEach(n => frag.appendChild(toDom(n)));
          return frag;
        }
        if (vnode.type === Fragment) return toDom(vnode.props?.children || []);
        if (typeof vnode.type === 'function') return toDom(vnode.type(vnode.props || {}));
        const el = document.createElement(vnode.type);
        const props = vnode.props || {};
        for (const [k, v] of Object.entries(props)) {
          if (k === 'children' || k === 'key') continue;
          if (k === 'className') el.setAttribute('class', v);
          else if (k === 'style' && typeof v === 'string') el.setAttribute('style', v);
          else if (k === 'style' && typeof v === 'object' && v) Object.assign(el.style, v);
          else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
          else if (v !== undefined && v !== null) el.setAttribute(k, String(v));
        }
        (props.children || []).forEach(c => el.appendChild(toDom(c)));
        return el;
      }

      let currentProps = { data: null, inputs: {} };
      function renderApp() {
        const root = document.getElementById('root');
        if (!root) return;
        try {
          stateCursor = 0;
          const App = window.__ERNESTE_APP__;
          if (typeof App !== 'function') throw new Error('View App.tsx must export a default function component');
          const tree = App({
            data: currentProps.data,
            inputs: currentProps.inputs,
            setInput: (key, value) => window.parent.postMessage({ type: 'setInput', key, value }, '*'),
            refresh: () => window.parent.postMessage({ type: 'refresh' }, '*'),
          });
          root.innerHTML = '';
          root.appendChild(toDom(tree));
          window.parent.postMessage({ type: 'resize', height: document.body.scrollHeight }, '*');
        } catch (err) {
          const msg = err && err.message ? err.message : String(err);
          root.innerHTML = '<div style="border:1px solid #ef4444;border-radius:8px;padding:12px;color:#fca5a5;"><strong>View Runtime Error</strong><pre style="white-space:pre-wrap;font-size:11px;margin-top:6px;">' + msg + '</pre></div>';
          window.parent.postMessage({ type: 'error', message: msg }, '*');
        }
      }
      rerenderFn = renderApp;

      window.addEventListener('message', (ev) => {
        const msg = ev.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'init' || msg.type === 'data') {
          currentProps = { data: msg.data ?? null, inputs: msg.inputs ?? {} };
          renderApp();
        }
      });

      try {
        ${safeCode}
        renderApp();
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        window.parent.postMessage({ type: 'error', message: msg }, '*');
      }
    })();
  </script>
</body>
</html>`;
}

export interface ViewPanelProps {
  viewId: string;
  threadId?: string;
  onClose?: () => void;
  onAskAgentToFix?: (errorMessage: string) => void;
}

export function ViewPanel({ viewId, threadId, onClose, onAskAgentToFix }: ViewPanelProps) {
  const [detail, setDetail] = useState<ViewDetailResponse | null>(null);
  const [mode, setMode] = useState<'draft' | 'live'>('draft');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [showPublish, setShowPublish] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const loadDetail = useCallback(
    async (requestedMode?: 'draft' | 'live') => {
      setLoading(true);
      setRuntimeError(null);
      try {
        const params = new URLSearchParams();
        if (threadId) params.set('threadId', threadId);
        if (requestedMode) params.set('mode', requestedMode);
        const res = await fetch(`/api/views/${encodeURIComponent(viewId)}?${params.toString()}`);
        if (!res.ok) throw new Error(await res.text());
        const json = (await res.json()) as ViewDetailResponse;
        setDetail(json);
        setMode(json.mode);
      } catch (err) {
        setRuntimeError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [viewId, threadId],
  );

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleRefresh = useCallback(
    async (overrideInputs?: Record<string, unknown>) => {
      setBusy('refresh');
      try {
        const res = await fetch(`/api/views/${encodeURIComponent(viewId)}/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            inputs: overrideInputs ?? detail?.inputs ?? {},
            threadId,
          }),
        });
        if (!res.ok) throw new Error(await res.text());
        await loadDetail(mode);
      } catch (err) {
        setRuntimeError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(null);
      }
    },
    [viewId, threadId, detail?.inputs, loadDetail, mode],
  );

  const handleSaveVersion = async () => {
    if (!threadId) return;
    setBusy('save');
    try {
      const res = await fetch(`/api/views/${encodeURIComponent(viewId)}/save-version`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threadId, summary: `Save ${detail?.view.title ?? 'View'}` }),
      });
      if (!res.ok) throw new Error(await res.text());
      await loadDetail('live');
    } catch (err) {
      setRuntimeError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleDiscardDraft = async () => {
    if (!threadId) return;
    setBusy('discard');
    try {
      await fetch(`/api/views/${encodeURIComponent(viewId)}/discard-draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threadId }),
      });
      await loadDetail('live');
    } finally {
      setBusy(null);
    }
  };

  const handlePublishSnapshot = async () => {
    setBusy('publish');
    try {
      const res = await fetch(`/api/views/${encodeURIComponent(viewId)}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputs: detail?.inputs ?? {} }),
      });
      if (!res.ok) throw new Error(await res.text());
      await loadDetail(mode);
    } catch (err) {
      setRuntimeError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleToggleSharing = async (patch: {
    shareLatest?: boolean;
    shareSpecificVersions?: boolean;
  }) => {
    await fetch(`/api/views/${encodeURIComponent(viewId)}/sharing`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    await loadDetail(mode);
  };

  const handleRevokeSnapshot = async (snapshotId: string) => {
    await fetch(`/api/views/snapshots/${encodeURIComponent(snapshotId)}/revoke`, {
      method: 'POST',
    });
    await loadDetail(mode);
  };

  // Listen for postMessage events from the sandboxed iframe
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const msg = ev.data as { type?: string; key?: string; value?: unknown; message?: string };
      if (!msg?.type) return;
      if (msg.type === 'refresh') {
        void handleRefresh();
      } else if (msg.type === 'setInput' && msg.key) {
        void handleRefresh({ ...(detail?.inputs ?? {}), [msg.key]: msg.value });
      } else if (msg.type === 'error' && msg.message) {
        setRuntimeError(msg.message);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [handleRefresh, detail?.inputs]);

  // Push init/data payload into iframe whenever detail updates
  useEffect(() => {
    if (!detail || !iframeRef.current?.contentWindow) return;
    iframeRef.current.contentWindow.postMessage(
      { type: 'data', data: detail.cachedData, inputs: detail.inputs },
      '*',
    );
  }, [detail]);

  const srcDoc = useMemo(() => {
    if (!detail?.bundle.ok || !detail.bundle.code) return '';
    return buildSandboxedViewSrcDoc(detail.bundle.code);
  }, [detail?.bundle.ok, detail?.bundle.code]);

  return (
    <div className="flex h-full flex-col bg-[var(--surface)] text-[var(--text)]">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg)] px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          <span className="truncate text-xs font-semibold">
            {detail?.view.title ?? 'Loading View...'}
          </span>
          {detail?.draftStatus.hasDraft && (
            <div className="flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
              <span>Draft ({detail.draftStatus.aheadCount} edits)</span>
              <button
                type="button"
                onClick={() => void loadDetail(mode === 'draft' ? 'live' : 'draft')}
                className="ml-1 underline hover:text-amber-100"
              >
                {mode === 'draft' ? 'Show Live' : 'Show Draft'}
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {detail?.draftStatus.hasDraft && threadId && (
            <>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleSaveVersion()}
                className="inline-flex items-center gap-1 rounded bg-[var(--accent)] px-2 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                <GitMerge className="h-3 w-3" />
                Save Version
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleDiscardDraft()}
                className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-50"
              >
                <Trash2 className="h-3 w-3" />
                Discard
              </button>
            </>
          )}

          {detail?.view.hasQuery && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleRefresh()}
              className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-1 text-[11px] hover:bg-[var(--surface)] disabled:opacity-50"
              title={detail.cachedAt ? `Cached at ${detail.cachedAt}` : 'Run Code Mode query'}
            >
              <RefreshCw className={`h-3 w-3 ${busy === 'refresh' ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowPublish((v) => !v)}
            className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-1 text-[11px] hover:bg-[var(--surface)]"
          >
            <Share2 className="h-3 w-3" />
            Publish
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-[var(--muted)] hover:text-[var(--text)]"
              aria-label="Close view panel"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Publish Drawer */}
      {showPublish && detail && (
        <div className="border-b border-[var(--border)] bg-[var(--bg)]/80 px-3 py-2.5 text-xs space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-medium">
              <Lock className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Frozen Snapshot Publishing</span>
            </div>
            <button
              type="button"
              disabled={busy !== null || !detail.draftStatus.mainSha}
              onClick={() => void handlePublishSnapshot()}
              className="rounded bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-50"
            >
              {busy === 'publish' ? 'Publishing...' : 'Publish Frozen Snapshot'}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--muted)]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={detail.view.shareLatest}
                onChange={(e) => void handleToggleSharing({ shareLatest: e.target.checked })}
              />
              Share Latest
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={detail.view.shareSpecificVersions}
                onChange={(e) =>
                  void handleToggleSharing({ shareSpecificVersions: e.target.checked })
                }
              />
              Share specific versions
            </label>
            {detail.cachedAt && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" /> Cached {new Date(detail.cachedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
          {detail.snapshots.length > 0 && (
            <div className="space-y-1 pt-1">
              {detail.snapshots.slice(0, 5).map((snap) => {
                const url = `${window.location.origin}/api/public/views/${snap.shareToken}`;
                return (
                  <div
                    key={snap.id}
                    className="flex items-center justify-between rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px]"
                  >
                    <span>
                      v{snap.versionNumber} · {snap.commitSha.slice(0, 7)}
                      {snap.revokedAt ? ' (Revoked)' : ''}
                    </span>
                    {!snap.revokedAt && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(url);
                            setCopiedToken(snap.id);
                            setTimeout(() => setCopiedToken(null), 1500);
                          }}
                          className="inline-flex items-center gap-1 text-[var(--muted)] hover:text-[var(--text)]"
                        >
                          {copiedToken === snap.id ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          Copy link
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRevokeSnapshot(snap.id)}
                          className="text-rose-400 hover:underline"
                        >
                          Revoke
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Runtime / Bundle Error Banner */}
      {(runtimeError || (detail && !detail.bundle.ok)) && (
        <div className="flex items-center justify-between gap-2 border-b border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span className="truncate">
              {runtimeError || detail?.bundle.errors.join('; ') || 'View compile error'}
            </span>
          </div>
          {onAskAgentToFix && (
            <button
              type="button"
              onClick={() =>
                onAskAgentToFix(
                  runtimeError || detail?.bundle.errors.join('\n') || 'Fix View compile error',
                )
              }
              className="shrink-0 rounded bg-rose-500/20 px-2 py-0.5 text-[11px] font-medium text-rose-100 hover:bg-rose-500/30"
            >
              Ask agent to fix
            </button>
          )}
        </div>
      )}

      {/* Sandboxed React Iframe */}
      <div className="flex-1 min-h-0">
        {loading && !detail ? (
          <div className="flex h-full items-center justify-center text-xs text-[var(--muted)]">
            Loading View...
          </div>
        ) : srcDoc ? (
          <iframe
            ref={iframeRef}
            title={detail?.view.title ?? 'Erneste View'}
            sandbox="allow-scripts"
            srcDoc={srcDoc}
            onLoad={() => {
              if (detail && iframeRef.current?.contentWindow) {
                iframeRef.current.contentWindow.postMessage(
                  { type: 'init', data: detail.cachedData, inputs: detail.inputs },
                  '*',
                );
              }
            }}
            className="h-full w-full border-0"
          />
        ) : (
          <div className="flex h-full items-center justify-center p-4 text-center text-xs text-[var(--muted)]">
            No compiled View bundle available yet.
          </div>
        )}
      </div>
    </div>
  );
}
