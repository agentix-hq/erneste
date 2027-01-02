import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Globe,
  Hand,
  Lock,
  Monitor,
  Plus,
  RotateCw,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';

export interface BrowserTabInfo {
  tabId: string;
  sessionId: string;
  profileId: string | null;
  url: string;
  title: string;
  owner: 'agent' | 'user' | 'unclaimed';
  viewerMode: 'cdp' | 'novnc';
  handoffRequested: { reason: string; kind?: string; requestedAt: string } | null;
  novncUrl: string | null;
  novncAvailable?: boolean;
  novncLockedByTabId?: string | null;
  viewport?: { width: number; height: number; mode: 'fill' | 'freeform' };
  colorScheme?: 'light' | 'dark' | 'system';
  recordingActive?: boolean;
  createdAt: string;
  lastActivityAt: string;
}

interface ScreencastFrame {
  tabId: string;
  data: string;
  mimeType: string;
  width: number;
  height: number;
  timestamp: number;
}

interface BrowserPanelProps {
  sessionId: string;
  onClose: () => void;
}

export function BrowserPanel({ sessionId, onClose }: BrowserPanelProps) {
  const [tabs, setTabs] = useState<BrowserTabInfo[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState('https://example.com');
  const [frameSrc, setFrameSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const activeTab = tabs.find((t) => t.tabId === activeTabId) ?? tabs[0] ?? null;

  useEffect(() => {
    if (activeTab?.url) {
      setUrlInput(activeTab.url);
    }
  }, [activeTab?.tabId, activeTab?.url]);

  const fetchTabs = useCallback(async () => {
    try {
      const res = await fetch(`/api/browser/tabs?sessionId=${encodeURIComponent(sessionId)}`);
      if (!res.ok) return;
      const data = (await res.json()) as { tabs: BrowserTabInfo[] };
      setTabs(data.tabs);
      if (data.tabs.length > 0 && !activeTabId) {
        setActiveTabId(data.tabs[0].tabId);
      }
    } catch {
      // ignore initial fetch errors
    }
  }, [sessionId, activeTabId]);

  useEffect(() => {
    void fetchTabs();
  }, [fetchTabs]);

  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/api/browser/ws?sessionId=${encodeURIComponent(sessionId)}`);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          type: string;
          tabs?: BrowserTabInfo[];
          tab?: BrowserTabInfo;
          tabId?: string;
          frame?: ScreencastFrame;
        };
        if (msg.type === 'init' && msg.tabs) {
          setTabs(msg.tabs);
          if (msg.tabs[0]) setActiveTabId(msg.tabs[0].tabId);
        } else if (msg.type === 'tab_state' && msg.tab) {
          setTabs((prev) => {
            const exists = prev.some((t) => t.tabId === msg.tab!.tabId);
            return exists
              ? prev.map((t) => (t.tabId === msg.tab!.tabId ? msg.tab! : t))
              : [msg.tab!, ...prev];
          });
          setActiveTabId((curr) => curr ?? msg.tab!.tabId);
        } else if (msg.type === 'tab_closed' && msg.tabId) {
          setTabs((prev) => prev.filter((t) => t.tabId !== msg.tabId));
        } else if (msg.type === 'frame' && msg.frame) {
          setFrameSrc(`data:${msg.frame.mimeType};base64,${msg.frame.data}`);
        }
      } catch {
        // ignore malformed frames
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [sessionId]);

  async function handleOpenOrNavigate(e: React.FormEvent) {
    e.preventDefault();
    const target = urlInput.trim();
    if (!target) return;
    setLoading(true);
    setError(null);
    try {
      const normalized = /^https?:\/\//i.test(target) ? target : `https://${target}`;
      if (!activeTab) {
        const res = await fetch('/api/browser/tabs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, url: normalized }),
        });
        const data = (await res.json()) as { tab?: BrowserTabInfo; error?: string };
        if (!res.ok) throw new Error(data.error ?? 'Failed to open tab');
        if (data.tab) {
          setTabs((prev) => [data.tab!, ...prev]);
          setActiveTabId(data.tab.tabId);
        }
      } else {
        const res = await fetch(`/api/browser/tabs/${encodeURIComponent(activeTab.tabId)}/navigate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, action: 'goto', url: normalized }),
        });
        const data = (await res.json()) as { tab?: BrowserTabInfo; error?: string };
        if (!res.ok) throw new Error(data.error ?? 'Failed to navigate');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleNavAction(action: 'back' | 'forward' | 'reload') {
    if (!activeTab) return;
    setError(null);
    await fetch(`/api/browser/tabs/${encodeURIComponent(activeTab.tabId)}/navigate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, action }),
    }).catch(() => {});
  }

  async function handleToggleOwnership() {
    if (!activeTab) return;
    const endpoint = activeTab.owner === 'user' ? 'hand-back' : 'take-over';
    const res = await fetch(`/api/browser/tabs/${encodeURIComponent(activeTab.tabId)}/${endpoint}`, {
      method: 'POST',
    });
    if (res.ok) {
      const data = (await res.json()) as { tab: BrowserTabInfo };
      setTabs((prev) => prev.map((t) => (t.tabId === data.tab.tabId ? data.tab : t)));
    }
  }

  async function handleToggleViewerMode() {
    if (!activeTab) return;
    const nextMode = activeTab.viewerMode === 'cdp' ? 'novnc' : 'cdp';
    setError(null);
    const res = await fetch(`/api/browser/tabs/${encodeURIComponent(activeTab.tabId)}/viewer-mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: nextMode }),
    });
    const data = (await res.json()) as { tab?: BrowserTabInfo; error?: string };
    if (!res.ok) {
      setError(data.error ?? 'Unable to switch viewer mode');
      return;
    }
    if (data.tab) {
      setTabs((prev) => prev.map((t) => (t.tabId === data.tab!.tabId ? data.tab! : t)));
    }
  }

  async function handleResizePreset(preset: 'desktop' | 'tablet' | 'mobile') {
    if (!activeTab) return;
    const res = await fetch(`/api/browser/tabs/${encodeURIComponent(activeTab.tabId)}/resize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset }),
    });
    if (res.ok) {
      const data = (await res.json()) as { tab: BrowserTabInfo };
      setTabs((prev) => prev.map((t) => (t.tabId === data.tab.tabId ? data.tab : t)));
    }
  }

  function forwardMouse(eventType: 'mousePressed' | 'mouseReleased', e: React.MouseEvent<HTMLDivElement>) {
    if (!activeTab || activeTab.owner !== 'user' || !viewportRef.current || !wsRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const vw = activeTab.viewport?.width ?? 1280;
    const vh = activeTab.viewport?.height ?? 800;
    const x = Math.round(((e.clientX - rect.left) / rect.width) * vw);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * vh);
    wsRef.current.send(
      JSON.stringify({
        type: 'mouse',
        tabId: activeTab.tabId,
        eventType,
        x,
        y,
        button: 'left',
      }),
    );
  }

  function forwardKey(e: React.KeyboardEvent<HTMLDivElement>) {
    if (!activeTab || activeTab.owner !== 'user' || !wsRef.current) return;
    e.preventDefault();
    wsRef.current.send(
      JSON.stringify({
        type: 'key',
        tabId: activeTab.tabId,
        eventType: 'keyDown',
        key: e.key,
        text: e.key.length === 1 ? e.key : undefined,
      }),
    );
  }

  const novncDisabled = activeTab ? activeTab.novncAvailable === false : true;
  const novncLockedElsewhere =
    Boolean(activeTab?.novncLockedByTabId) && activeTab?.novncLockedByTabId !== activeTab?.tabId;

  return (
    <aside
      aria-label="Built-in Browser"
      className="flex h-full w-[440px] shrink-0 flex-col border-l border-border bg-card"
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <Globe size={15} className="shrink-0 text-primary" />
          <span className="truncate text-xs font-semibold text-foreground">Built-in Browser</span>
          {activeTab?.profileId && (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {activeTab.profileId}
            </span>
          )}
          {activeTab?.owner === 'user' && (
            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-400">
              <Lock size={9} />
              You control
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {activeTab && (
            <>
              <button
                type="button"
                disabled={(novncDisabled && activeTab.viewerMode === 'cdp') || novncLockedElsewhere}
                onClick={handleToggleViewerMode}
                title={
                  novncDisabled
                    ? 'noVNC viewer is not enabled (enable the Compose "novnc" profile)'
                    : novncLockedElsewhere
                      ? 'noVNC display is currently locked by another tab'
                      : 'Switch stream mode (CDP screencast / noVNC)'
                }
                className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Monitor size={12} />
                {activeTab.viewerMode === 'cdp' ? 'CDP' : 'noVNC'}
              </button>
              <button
                type="button"
                onClick={handleToggleOwnership}
                title="Browser Control Transfer"
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                  activeTab.owner === 'user'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30'
                    : 'bg-primary/15 text-primary border border-primary/30 hover:bg-primary/25'
                }`}
              >
                {activeTab.owner === 'user' ? (
                  <>
                    <UserCheck size={12} />
                    Hand Back to Agent
                  </>
                ) : (
                  <>
                    <Hand size={12} />
                    Take Over
                  </>
                )}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close browser panel"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Navigation Bar */}
      <form onSubmit={handleOpenOrNavigate} className="flex items-center gap-1.5 border-b border-border px-2.5 py-2">
        <button
          type="button"
          disabled={!activeTab}
          onClick={() => void handleNavAction('back')}
          aria-label="Back"
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
        >
          <ArrowLeft size={13} />
        </button>
        <button
          type="button"
          disabled={!activeTab}
          onClick={() => void handleNavAction('forward')}
          aria-label="Forward"
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
        >
          <ArrowRight size={13} />
        </button>
        <button
          type="button"
          disabled={!activeTab}
          onClick={() => void handleNavAction('reload')}
          aria-label="Reload"
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
        >
          <RotateCw size={13} />
        </button>
        <input
          type="text"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="https://example.com"
          className="min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs text-foreground outline-none focus:border-primary"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
        >
          <Plus size={12} />
          Go
        </button>
      </form>

      {/* Viewport Preset Strip */}
      {activeTab && (
        <div className="flex items-center justify-between border-b border-border px-3 py-1 text-[10px] text-muted-foreground">
          <span>
            {activeTab.viewport ? `${activeTab.viewport.width}×${activeTab.viewport.height}` : '1280×800'}
            {activeTab.recordingActive ? ' • REC' : ''}
          </span>
          <div className="flex items-center gap-1">
            {(['desktop', 'tablet', 'mobile'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => void handleResizePreset(preset)}
                className="rounded px-1.5 py-0.5 capitalize hover:bg-muted hover:text-foreground"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Browser Control Transfer Banner */}
      {activeTab?.handoffRequested && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert size={14} className="shrink-0 text-amber-400" />
            <span className="truncate">
              {activeTab.handoffRequested.kind === 'http_auth' ? 'HTTP Auth: ' : ''}
              {activeTab.handoffRequested.reason}
            </span>
          </div>
          <button
            type="button"
            onClick={handleToggleOwnership}
            className="shrink-0 rounded bg-amber-500/20 px-2 py-0.5 text-[11px] font-medium text-amber-100 hover:bg-amber-500/30"
          >
            Take Over
          </button>
        </div>
      )}

      {error && (
        <div className="border-b border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
          {error}
        </div>
      )}

      {/* Live Viewport */}
      <div
        ref={viewportRef}
        tabIndex={0}
        onMouseDown={(e) => forwardMouse('mousePressed', e)}
        onMouseUp={(e) => forwardMouse('mouseReleased', e)}
        onKeyDown={forwardKey}
        className="relative flex flex-1 items-center justify-center overflow-hidden bg-background outline-none"
      >
        {!activeTab ? (
          <div className="flex flex-col items-center gap-2 px-6 text-center text-xs text-muted-foreground">
            <Globe size={28} className="opacity-40" />
            <p className="font-medium text-foreground">No active browser tab</p>
            <p>
              Enter a URL above or let an agent with <code className="rounded bg-muted px-1">browser_*</code>{' '}
              permissions open a page.
            </p>
          </div>
        ) : activeTab.viewerMode === 'novnc' ? (
          activeTab.novncUrl && activeTab.novncAvailable ? (
            <iframe
              src={activeTab.novncUrl}
              title="Browser noVNC Stream"
              className="h-full w-full border-0"
            />
          ) : (
            <div className="px-6 text-center text-xs text-muted-foreground">
              noVNC viewer is unavailable. Enable the Docker Compose <code className="rounded bg-muted px-1">novnc</code>{' '}
              profile or switch back to CDP mode.
            </div>
          )
        ) : frameSrc ? (
          <img
            src={frameSrc}
            alt={activeTab.title || activeTab.url}
            draggable={false}
            className="h-full w-full object-contain select-none"
          />
        ) : (
          <div className="flex flex-col items-center gap-1.5 px-6 text-center text-xs text-muted-foreground">
            <p className="font-medium text-foreground truncate max-w-[360px]">{activeTab.title || activeTab.url}</p>
            <p>Waiting for CDP screencast frames from browser worker…</p>
          </div>
        )}
      </div>
    </aside>
  );
}
