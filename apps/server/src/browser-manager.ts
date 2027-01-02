import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import {
  isHostAllowlisted,
  isPrivateOrBlockedHostname,
  validateBrowserUrl,
  type BrowserToolName,
  type BrowserToolProvider,
} from '@erneste/mcp-gateway';

export type BrowserTabOwner = 'agent' | 'user' | 'unclaimed';
export type BrowserViewerMode = 'cdp' | 'novnc';
export type BrowserColorScheme = 'light' | 'dark' | 'system';
export type BrowserResizePreset = 'desktop' | 'tablet' | 'mobile';
export type BrowserResizeMode = 'fill' | 'freeform';

export const BROWSER_VIEWPORT_PRESETS: Record<BrowserResizePreset, { width: number; height: number }> = {
  desktop: { width: 1280, height: 800 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
};

export interface AriaRefTarget {
  ref: string;
  role: string;
  name: string;
  backendNodeId?: number;
  selector?: string;
}

export interface BrowserHandoffNotice {
  reason: string;
  kind?: 'manual' | 'http_auth' | 'captcha' | 'login';
  requestedAt: string;
}

export interface BrowserProfileInfo {
  profileId: string;
  name: string;
  userId: string;
  scope: 'personal' | 'bot' | 'project' | 'session';
  boundTargetId: string | null;
  diskBytes: number;
  activeTabCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BrowserTabSummary {
  tabId: string;
  sessionId: string;
  profileId: string | null;
  url: string;
  title: string;
  owner: BrowserTabOwner;
  viewerMode: BrowserViewerMode;
  handoffRequested: BrowserHandoffNotice | null;
  novncUrl: string | null;
  novncAvailable: boolean;
  novncLockedByTabId: string | null;
  viewport: { width: number; height: number; mode: BrowserResizeMode };
  colorScheme: BrowserColorScheme;
  recordingActive: boolean;
  createdAt: string;
  lastActivityAt: string;
}

export interface BrowserSnapshotResult {
  tabId: string;
  url: string;
  title: string;
  owner: BrowserTabOwner;
  nodes: AriaRefTarget[];
  textPreview: string;
  screenshotBase64?: string;
  savedPath?: string;
}

export interface BrowserActInput {
  action: 'click' | 'type' | 'hover' | 'select' | 'press' | 'scroll';
  ref?: string;
  target?: AriaRefTarget;
  text?: string;
  key?: string;
  value?: string;
  deltaY?: number;
  humanLike?: boolean;
  delayMs?: number;
}

export interface BrowserWaitForInput {
  selector?: string;
  text?: string;
  urlContains?: string;
  timeoutMs?: number;
}

export interface BrowserScreencastFrame {
  tabId: string;
  data: string; // base64 JPEG/WebP
  mimeType: 'image/jpeg' | 'image/webp' | 'image/png';
  width: number;
  height: number;
  timestamp: number;
}

export interface BrowserStateSnapshot {
  cookies: Array<Record<string, unknown>>;
  localStorage?: Record<string, Record<string, string>>;
  savedAt: string;
}

export interface BrowserDriver {
  openTab(input: {
    tabId: string;
    url: string;
    profileId: string | null;
    profileDir: string | null;
    background?: boolean;
    allowlistedHosts?: string[];
    onAuthRequired?: (tabId: string, origin: string) => void;
    onDialogOpened?: (tabId: string, message: string, type: string) => void;
  }): Promise<{ url: string; title: string }>;
  navigate(
    tabId: string,
    input: { action: 'goto' | 'back' | 'forward' | 'reload'; url?: string },
  ): Promise<{ url: string; title: string }>;
  snapshot(
    tabId: string,
    options?: { includeScreenshot?: boolean },
  ): Promise<{
    url: string;
    title: string;
    nodes: AriaRefTarget[];
    textPreview: string;
    screenshotBase64?: string;
  }>;
  act(tabId: string, input: BrowserActInput): Promise<{ ok: boolean; url?: string; title?: string }>;
  waitFor?(tabId: string, input: BrowserWaitForInput): Promise<{ matched: boolean; url: string; title: string }>;
  handleDialog?(tabId: string, input: { accept: boolean; promptText?: string }): Promise<{ ok: boolean }>;
  resize?(tabId: string, input: { width: number; height: number }): Promise<{ width: number; height: number }>;
  setAppearance?(tabId: string, colorScheme: BrowserColorScheme): Promise<{ colorScheme: BrowserColorScheme }>;
  evaluate?(tabId: string, expression: string): Promise<unknown>;
  exportProfileState?(tabId: string): Promise<BrowserStateSnapshot>;
  importProfileState?(tabId: string, state: BrowserStateSnapshot): Promise<void>;
  uploadFile?(tabId: string, target: AriaRefTarget | undefined, absolutePath: string): Promise<{ ok: boolean }>;
  screenshot(
    tabId: string,
    options?: { fullPage?: boolean },
  ): Promise<{ mimeType: 'image/png' | 'image/jpeg'; dataBase64: string }>;
  dispatchUserInput?(
    tabId: string,
    event:
      | { type: 'mouse'; eventType: 'mousePressed' | 'mouseReleased' | 'mouseMoved'; x: number; y: number; button?: 'left' | 'right' | 'middle' }
      | { type: 'key'; eventType: 'keyDown' | 'keyUp' | 'char'; key: string; text?: string }
      | { type: 'scroll'; x: number; y: number; deltaX: number; deltaY: number },
  ): Promise<void>;
  startScreencast?(
    tabId: string,
    onFrame: (frame: BrowserScreencastFrame) => void,
  ): Promise<void>;
  stopScreencast?(tabId: string): Promise<void>;
  closeTab(tabId: string): Promise<void>;
  dispose?(): Promise<void>;
}

/**
 * Checks whether a hostname resolves to a blocked private/loopback/link-local/metadata IP
 * (dual-layer SSRF defense against DNS rebinding and HTTP redirects).
 */
export async function isBlockedByDnsOrHost(
  rawUrl: string,
  allowlistedHosts: string[] = [],
  resolver: (hostname: string) => Promise<Array<{ address: string }>> = (h) =>
    lookup(h, { all: true }),
): Promise<{ blocked: boolean; reason?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { blocked: true, reason: `Invalid URL: ${rawUrl}` };
  }
  if (parsed.protocol === 'about:' || parsed.protocol === 'data:' || parsed.protocol === 'blob:') {
    return { blocked: false };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    return { blocked: true, reason: `Unsupported protocol: ${parsed.protocol}` };
  }
  if (isHostAllowlisted(parsed.hostname, allowlistedHosts)) {
    return { blocked: false };
  }
  if (isPrivateOrBlockedHostname(parsed.hostname)) {
    return { blocked: true, reason: `Blocked private/loopback host: ${parsed.hostname}` };
  }
  try {
    const records = await resolver(parsed.hostname);
    for (const rec of records) {
      if (isPrivateOrBlockedHostname(rec.address)) {
        return {
          blocked: true,
          reason: `Host "${parsed.hostname}" resolved to blocked IP ${rec.address}`,
        };
      }
    }
  } catch {
    // Allow DNS lookup failures to fail naturally in the browser engine rather than crashing
  }
  return { blocked: false };
}

function sanitizeFilename(input: string): string {
  const base = path.basename(input).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 120) || 'download.bin';
}

function computeDirBytes(dir: string): number {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += computeDirBytes(full);
    else total += statSync(full).size;
  }
  return total;
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
}

interface PendingCdpCall {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Persistent multiplexed CDP client compatible with Blood Browser (`ghcr.io/context-dot-dev/blood-browser`)
 * and Chromium/Playwright remote debugging endpoints.
 * Supports:
 * - Bearer / query token authentication (`BLOOD_BROWSER_TOKEN`)
 * - Isolated `Target.createBrowserContext` per Browser Profile
 * - Real `Page.startScreencast` + `Page.screencastFrameAck` backpressure
 * - Dual-layer SSRF enforcement via `Fetch.enable` interception
 * - HTTP Basic/Digest Auth detection (`Fetch.authRequired`)
 */
export class CdpBrowserDriver implements BrowserDriver {
  private ws: WebSocket | null = null;
  private wsConnecting: Promise<WebSocket> | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingCdpCall>();
  private eventListeners = new Map<string, Set<(params: Record<string, unknown>, sessionId?: string) => void>>();
  private contexts = new Map<string, string>(); // profileId -> browserContextId
  private pages = new Map<
    string,
    {
      targetId: string;
      sessionId: string;
      browserContextId?: string;
      url: string;
      title: string;
      screencastActive: boolean;
      screencastHandler?: (params: Record<string, unknown>, sessionId?: string) => void;
      fetchHandler?: (params: Record<string, unknown>, sessionId?: string) => void;
      authHandler?: (params: Record<string, unknown>, sessionId?: string) => void;
      dialogHandler?: (params: Record<string, unknown>, sessionId?: string) => void;
    }
  >();

  constructor(
    private cdpBaseUrl: string,
    private authToken: string = '',
    private getAllowlist: () => string[] = () => [],
  ) {}

  private authHeaders(): HeadersInit {
    return this.authToken ? { Authorization: `Bearer ${this.authToken}` } : {};
  }

  private async fetchJson<T>(pathSuffix: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.cdpBaseUrl.replace(/\/$/, '')}${pathSuffix}`, {
      ...init,
      headers: { ...this.authHeaders(), ...(init?.headers ?? {}) },
    });
    if (!res.ok) {
      throw new Error(`Browser worker CDP request failed (${res.status}): ${await res.text()}`);
    }
    return (await res.json()) as T;
  }

  private async ensureWs(): Promise<WebSocket> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return this.ws;
    if (this.wsConnecting) return this.wsConnecting;

    this.wsConnecting = (async () => {
      const ver = await this.fetchJson<{ webSocketDebuggerUrl: string }>('/json/version');
      let wsUrl = ver.webSocketDebuggerUrl;
      if (this.authToken && !wsUrl.includes('token=')) {
        const sep = wsUrl.includes('?') ? '&' : '?';
        wsUrl = `${wsUrl}${sep}token=${encodeURIComponent(this.authToken)}`;
      }
      const ws = new WebSocket(wsUrl);
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('CDP WebSocket connection timed out')), 10_000);
        ws.addEventListener('open', () => {
          clearTimeout(timer);
          resolve();
        }, { once: true });
        ws.addEventListener('error', () => {
          clearTimeout(timer);
          reject(new Error(`Failed to connect to browser worker CDP WebSocket at ${this.cdpBaseUrl}`));
        }, { once: true });
      });

      ws.addEventListener('message', (ev) => {
        let msg: {
          id?: number;
          method?: string;
          params?: Record<string, unknown>;
          sessionId?: string;
          result?: Record<string, unknown>;
          error?: { message?: string };
        };
        try {
          msg = JSON.parse(String(ev.data)) as typeof msg;
        } catch {
          return;
        }
        if (msg.id && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          clearTimeout(entry.timer);
          if (msg.error) entry.reject(new Error(msg.error.message ?? 'CDP command error'));
          else entry.resolve(msg.result ?? {});
          return;
        }
        if (msg.method) {
          const listeners = this.eventListeners.get(msg.method);
          if (listeners) {
            for (const fn of listeners) {
              try {
                fn(msg.params ?? {}, msg.sessionId);
              } catch {
                // isolate listener errors
              }
            }
          }
        }
      });

      ws.addEventListener('close', () => {
        this.ws = null;
        for (const [id, entry] of this.pending.entries()) {
          clearTimeout(entry.timer);
          entry.reject(new Error('CDP WebSocket closed'));
          this.pending.delete(id);
        }
      });

      this.ws = ws;
      return ws;
    })();

    try {
      return await this.wsConnecting;
    } finally {
      this.wsConnecting = null;
    }
  }

  private onEvent(
    method: string,
    fn: (params: Record<string, unknown>, sessionId?: string) => void,
  ): () => void {
    let set = this.eventListeners.get(method);
    if (!set) {
      set = new Set();
      this.eventListeners.set(method, set);
    }
    set.add(fn);
    return () => {
      set?.delete(fn);
    };
  }

  private async send(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
    timeoutMs = 15_000,
  ): Promise<Record<string, unknown>> {
    const ws = await this.ensureWs();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP command timed out: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  async openTab(input: {
    tabId: string;
    url: string;
    profileId: string | null;
    profileDir: string | null;
    background?: boolean;
    allowlistedHosts?: string[];
    onAuthRequired?: (tabId: string, origin: string) => void;
    onDialogOpened?: (tabId: string, message: string, type: string) => void;
  }): Promise<{ url: string; title: string }> {
    let browserContextId: string | undefined;
    if (input.profileId) {
      browserContextId = this.contexts.get(input.profileId);
      if (!browserContextId) {
        const ctx = await this.send('Target.createBrowserContext');
        browserContextId = String(ctx.browserContextId ?? '');
        if (browserContextId) this.contexts.set(input.profileId, browserContextId);
      }
    } else {
      // Ephemeral isolated context for unbound Sessions
      const ctx = await this.send('Target.createBrowserContext').catch(() => null);
      if (ctx?.browserContextId) browserContextId = String(ctx.browserContextId);
    }

    const tgt = await this.send('Target.createTarget', {
      url: 'about:blank',
      ...(browserContextId ? { browserContextId } : {}),
      ...(input.background ? { background: true } : {}),
    });
    const targetId = String(tgt.targetId ?? '');
    const attached = await this.send('Target.attachToTarget', {
      targetId,
      flatten: true,
    });
    const sessionId = String(attached.sessionId ?? '');

    await this.send('Page.enable', {}, sessionId);
    await this.send('Network.enable', {}, sessionId);
    await this.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    }, sessionId).catch(() => {});

    // Dual-layer SSRF interception on all navigations, redirects, and subresources
    const fetchHandler = (params: Record<string, unknown>, sid?: string) => {
      if (sid !== sessionId) return;
      const requestId = String(params.requestId ?? '');
      const req = params.request as { url?: string } | undefined;
      const reqUrl = req?.url ?? '';
      const allowlist = input.allowlistedHosts ?? this.getAllowlist();
      void isBlockedByDnsOrHost(reqUrl, allowlist).then((res) => {
        if (res.blocked) {
          void this.send(
            'Fetch.failRequest',
            { requestId, errorReason: 'BlockedByClient' },
            sessionId,
          ).catch(() => {});
        } else {
          void this.send('Fetch.continueRequest', { requestId }, sessionId).catch(() => {});
        }
      });
    };
    const authHandler = (params: Record<string, unknown>, sid?: string) => {
      if (sid !== sessionId) return;
      const requestId = String(params.requestId ?? '');
      const challenge = params.authChallenge as { origin?: string } | undefined;
      void this.send(
        'Fetch.continueWithAuth',
        { requestId, authChallengeResponse: { response: 'CancelAuth' } },
        sessionId,
      ).catch(() => {});
      input.onAuthRequired?.(input.tabId, challenge?.origin ?? 'remote server');
    };
    const dialogHandler = (params: Record<string, unknown>, sid?: string) => {
      if (sid !== sessionId) return;
      input.onDialogOpened?.(
        input.tabId,
        String(params.message ?? ''),
        String(params.type ?? 'alert'),
      );
    };

    const unsubFetch = this.onEvent('Fetch.requestPaused', fetchHandler);
    const unsubAuth = this.onEvent('Fetch.authRequired', authHandler);
    const unsubDialog = this.onEvent('Page.javascriptDialogOpening', dialogHandler);

    await this.send(
      'Fetch.enable',
      {
        handleAuthRequests: true,
        patterns: [{ urlPattern: '*', requestStage: 'Request' }],
      },
      sessionId,
    ).catch(() => {});

    this.pages.set(input.tabId, {
      targetId,
      sessionId,
      browserContextId,
      url: input.url,
      title: input.url,
      screencastActive: false,
      fetchHandler: () => unsubFetch(),
      authHandler: () => unsubAuth(),
      dialogHandler: () => unsubDialog(),
    });

    await this.send('Page.navigate', { url: input.url }, sessionId);
    await sleep(300);
    const meta = await this.readPageMeta(sessionId, input.url, input.url);
    const page = this.pages.get(input.tabId);
    if (page) {
      page.url = meta.url;
      page.title = meta.title;
    }
    return meta;
  }

  private async readPageMeta(
    sessionId: string,
    fallbackUrl: string,
    fallbackTitle: string,
  ): Promise<{ url: string; title: string }> {
    try {
      const evalRes = await this.send(
        'Runtime.evaluate',
        {
          expression: 'JSON.stringify({ url: location.href, title: document.title })',
          returnByValue: true,
        },
        sessionId,
      );
      const val = (evalRes.result as { value?: string } | undefined)?.value;
      if (val) {
        const parsed = JSON.parse(val) as { url?: string; title?: string };
        return { url: parsed.url || fallbackUrl, title: parsed.title || fallbackTitle };
      }
    } catch {
      // ignore meta read errors on initial navigation
    }
    return { url: fallbackUrl, title: fallbackTitle };
  }

  async navigate(
    tabId: string,
    input: { action: 'goto' | 'back' | 'forward' | 'reload'; url?: string },
  ): Promise<{ url: string; title: string }> {
    const page = this.pages.get(tabId);
    if (!page) throw new Error(`Unknown browser tab: ${tabId}`);
    if (input.action === 'goto' && input.url) {
      await this.send('Page.navigate', { url: input.url }, page.sessionId);
      page.url = input.url;
    } else if (input.action === 'reload') {
      await this.send('Page.reload', {}, page.sessionId);
    } else if (input.action === 'back') {
      await this.send('Runtime.evaluate', { expression: 'history.back()' }, page.sessionId);
    } else if (input.action === 'forward') {
      await this.send('Runtime.evaluate', { expression: 'history.forward()' }, page.sessionId);
    }
    await sleep(250);
    const meta = await this.readPageMeta(page.sessionId, page.url, page.title);
    page.url = meta.url;
    page.title = meta.title;
    return meta;
  }

  async snapshot(
    tabId: string,
    options?: { includeScreenshot?: boolean },
  ): Promise<{
    url: string;
    title: string;
    nodes: AriaRefTarget[];
    textPreview: string;
    screenshotBase64?: string;
  }> {
    const page = this.pages.get(tabId);
    if (!page) throw new Error(`Unknown browser tab: ${tabId}`);

    const ax = await this.send('Accessibility.getFullAXTree', { depth: 6 }, page.sessionId);
    const rawNodes =
      (ax.nodes as Array<{
        role?: { value?: string };
        name?: { value?: string };
        backendDOMNodeId?: number;
        ignored?: boolean;
      }>) ?? [];

    const nodes: AriaRefTarget[] = [];
    let idx = 1;
    for (const n of rawNodes) {
      if (n.ignored) continue;
      const role = n.role?.value ?? '';
      const name = (n.name?.value ?? '').trim();
      if (!role || role === 'none' || role === 'generic') continue;
      if (!name && !['textbox', 'button', 'link', 'checkbox', 'combobox'].includes(role)) continue;
      nodes.push({
        ref: `e${idx++}`,
        role,
        name: name.slice(0, 160),
        backendNodeId: n.backendDOMNodeId,
      });
      if (nodes.length >= 150) break;
    }

    const textEval = await this.send(
      'Runtime.evaluate',
      {
        expression:
          'JSON.stringify({ url: location.href, title: document.title, text: (document.body?.innerText || "").slice(0, 4000) })',
        returnByValue: true,
      },
      page.sessionId,
    );
    const parsed = JSON.parse(
      ((textEval.result as { value?: string } | undefined)?.value) || '{}',
    ) as { url?: string; title?: string; text?: string };
    page.url = parsed.url || page.url;
    page.title = parsed.title || page.title;

    let screenshotBase64: string | undefined;
    if (options?.includeScreenshot) {
      const shot = await this.screenshot(tabId, { fullPage: false });
      screenshotBase64 = shot.dataBase64;
    }

    return {
      url: page.url,
      title: page.title,
      nodes,
      textPreview: parsed.text ?? '',
      screenshotBase64,
    };
  }

  async act(tabId: string, input: BrowserActInput): Promise<{ ok: boolean; url?: string; title?: string }> {
    const page = this.pages.get(tabId);
    if (!page) throw new Error(`Unknown browser tab: ${tabId}`);
    const delayMs =
      input.humanLike === false
        ? 0
        : Math.max(0, Math.min(1000, input.delayMs ?? 45));

    if (input.action === 'scroll') {
      await this.send(
        'Runtime.evaluate',
        { expression: `window.scrollBy(0, ${Number(input.deltaY ?? 400)})` },
        page.sessionId,
      );
      return { ok: true, url: page.url, title: page.title };
    }

    if (input.action === 'press' && input.key) {
      await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key: input.key }, page.sessionId);
      await sleep(delayMs);
      await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: input.key }, page.sessionId);
      return { ok: true, url: page.url, title: page.title };
    }

    if (input.target?.backendNodeId) {
      const resolved = await this.send(
        'DOM.resolveNode',
        { backendNodeId: input.target.backendNodeId },
        page.sessionId,
      );
      const objectId = (resolved.object as { objectId?: string } | undefined)?.objectId;
      if (objectId) {
        if (input.action === 'click') {
          if (delayMs > 0) await sleep(delayMs);
          await this.send(
            'Runtime.callFunctionOn',
            {
              objectId,
              functionDeclaration: 'function() { this.scrollIntoView({ block: "center" }); this.click(); }',
            },
            page.sessionId,
          );
        } else if (input.action === 'type') {
          const text = input.text ?? '';
          if (delayMs > 0 && text.length <= 120) {
            await this.send(
              'Runtime.callFunctionOn',
              { objectId, functionDeclaration: 'function() { this.focus(); }' },
              page.sessionId,
            );
            for (const ch of text) {
              await this.send(
                'Input.dispatchKeyEvent',
                { type: 'keyDown', key: ch, text: ch },
                page.sessionId,
              );
              await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch }, page.sessionId);
              await sleep(delayMs);
            }
          } else {
            await this.send(
              'Runtime.callFunctionOn',
              {
                objectId,
                functionDeclaration:
                  'function(v) { this.focus(); this.value = v; this.dispatchEvent(new Event("input", { bubbles: true })); }',
                arguments: [{ value: text }],
              },
              page.sessionId,
            );
          }
        } else if (input.action === 'select') {
          await this.send(
            'Runtime.callFunctionOn',
            {
              objectId,
              functionDeclaration:
                'function(v) { this.value = v; this.dispatchEvent(new Event("change", { bubbles: true })); }',
              arguments: [{ value: input.value ?? '' }],
            },
            page.sessionId,
          );
        } else if (input.action === 'hover') {
          await this.send(
            'Runtime.callFunctionOn',
            {
              objectId,
              functionDeclaration:
                'function() { this.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); }',
            },
            page.sessionId,
          );
        }
      }
    }

    const meta = await this.readPageMeta(page.sessionId, page.url, page.title);
    page.url = meta.url;
    page.title = meta.title;
    return { ok: true, url: page.url, title: page.title };
  }

  async waitFor(tabId: string, input: BrowserWaitForInput): Promise<{ matched: boolean; url: string; title: string }> {
    const page = this.pages.get(tabId);
    if (!page) throw new Error(`Unknown browser tab: ${tabId}`);
    const timeoutMs = Math.max(100, Math.min(30_000, input.timeoutMs ?? 10_000));
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      const check = await this.send(
        'Runtime.evaluate',
        {
          expression: `(() => {
            const sel = ${JSON.stringify(input.selector ?? '')};
            const txt = ${JSON.stringify(input.text ?? '')};
            const urlSub = ${JSON.stringify(input.urlContains ?? '')};
            if (urlSub && !location.href.includes(urlSub)) return false;
            if (sel && !document.querySelector(sel)) return false;
            if (txt && !(document.body?.innerText || '').includes(txt)) return false;
            return document.readyState === 'complete' || document.readyState === 'interactive';
          })()`,
          returnByValue: true,
        },
        page.sessionId,
      ).catch(() => null);
      if ((check?.result as { value?: boolean } | undefined)?.value === true) {
        const meta = await this.readPageMeta(page.sessionId, page.url, page.title);
        return { matched: true, ...meta };
      }
      await sleep(200);
    }
    const meta = await this.readPageMeta(page.sessionId, page.url, page.title);
    return { matched: false, ...meta };
  }

  async handleDialog(tabId: string, input: { accept: boolean; promptText?: string }): Promise<{ ok: boolean }> {
    const page = this.pages.get(tabId);
    if (!page) throw new Error(`Unknown browser tab: ${tabId}`);
    await this.send(
      'Page.handleJavaScriptDialog',
      {
        accept: input.accept,
        ...(input.promptText !== undefined ? { promptText: input.promptText } : {}),
      },
      page.sessionId,
    );
    return { ok: true };
  }

  async resize(tabId: string, input: { width: number; height: number }): Promise<{ width: number; height: number }> {
    const page = this.pages.get(tabId);
    if (!page) throw new Error(`Unknown browser tab: ${tabId}`);
    const width = Math.max(320, Math.min(3840, Math.round(input.width)));
    const height = Math.max(240, Math.min(2160, Math.round(input.height)));
    await this.send(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: width <= 480 },
      page.sessionId,
    );
    return { width, height };
  }

  async setAppearance(tabId: string, colorScheme: BrowserColorScheme): Promise<{ colorScheme: BrowserColorScheme }> {
    const page = this.pages.get(tabId);
    if (!page) throw new Error(`Unknown browser tab: ${tabId}`);
    const value = colorScheme === 'system' ? '' : colorScheme;
    await this.send(
      'Emulation.setEmulatedMedia',
      { features: [{ name: 'prefers-color-scheme', value }] },
      page.sessionId,
    );
    return { colorScheme };
  }

  async evaluate(tabId: string, expression: string): Promise<unknown> {
    const page = this.pages.get(tabId);
    if (!page) throw new Error(`Unknown browser tab: ${tabId}`);
    const res = await this.send(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      page.sessionId,
    );
    if (res.exceptionDetails) {
      const desc =
        (res.exceptionDetails as { text?: string; exception?: { description?: string } }).exception?.description ??
        (res.exceptionDetails as { text?: string }).text ??
        'Evaluation error';
      throw new Error(desc);
    }
    return (res.result as { value?: unknown } | undefined)?.value;
  }

  async exportProfileState(tabId: string): Promise<BrowserStateSnapshot> {
    const page = this.pages.get(tabId);
    if (!page) throw new Error(`Unknown browser tab: ${tabId}`);
    const res = await this.send('Network.getCookies', {}, page.sessionId);
    const cookies = (res.cookies as Array<Record<string, unknown>>) ?? [];
    return { cookies, savedAt: new Date().toISOString() };
  }

  async importProfileState(tabId: string, state: BrowserStateSnapshot): Promise<void> {
    const page = this.pages.get(tabId);
    if (!page || !state.cookies?.length) return;
    await this.send('Network.setCookies', { cookies: state.cookies }, page.sessionId).catch(() => {});
  }

  async uploadFile(tabId: string, target: AriaRefTarget | undefined, absolutePath: string): Promise<{ ok: boolean }> {
    const page = this.pages.get(tabId);
    if (!page) throw new Error(`Unknown browser tab: ${tabId}`);
    if (!target?.backendNodeId) throw new Error('Target aria-ref is required for browser_upload');
    await this.send(
      'DOM.setFileInputFiles',
      { files: [absolutePath], backendNodeId: target.backendNodeId },
      page.sessionId,
    );
    return { ok: true };
  }

  async screenshot(
    tabId: string,
    options?: { fullPage?: boolean },
  ): Promise<{ mimeType: 'image/png' | 'image/jpeg'; dataBase64: string }> {
    const page = this.pages.get(tabId);
    if (!page) throw new Error(`Unknown browser tab: ${tabId}`);
    const res = await this.send(
      'Page.captureScreenshot',
      {
        format: 'jpeg',
        quality: 75,
        fromSurface: true,
        captureBeyondViewport: Boolean(options?.fullPage),
      },
      page.sessionId,
    );
    return { mimeType: 'image/jpeg', dataBase64: String(res.data ?? '') };
  }

  async dispatchUserInput(
    tabId: string,
    event:
      | { type: 'mouse'; eventType: 'mousePressed' | 'mouseReleased' | 'mouseMoved'; x: number; y: number; button?: 'left' | 'right' | 'middle' }
      | { type: 'key'; eventType: 'keyDown' | 'keyUp' | 'char'; key: string; text?: string }
      | { type: 'scroll'; x: number; y: number; deltaX: number; deltaY: number },
  ): Promise<void> {
    const page = this.pages.get(tabId);
    if (!page) return;
    if (event.type === 'mouse') {
      await this.send(
        'Input.dispatchMouseEvent',
        {
          type: event.eventType,
          x: event.x,
          y: event.y,
          button: event.button ?? 'left',
          clickCount: event.eventType === 'mousePressed' ? 1 : 0,
        },
        page.sessionId,
      );
    } else if (event.type === 'key') {
      await this.send(
        'Input.dispatchKeyEvent',
        { type: event.eventType, key: event.key, text: event.text },
        page.sessionId,
      );
    } else if (event.type === 'scroll') {
      await this.send(
        'Input.dispatchMouseEvent',
        {
          type: 'mouseWheel',
          x: event.x,
          y: event.y,
          deltaX: event.deltaX,
          deltaY: event.deltaY,
        },
        page.sessionId,
      );
    }
  }

  async startScreencast(tabId: string, onFrame: (frame: BrowserScreencastFrame) => void): Promise<void> {
    const page = this.pages.get(tabId);
    if (!page || page.screencastActive) return;

    const handler = (params: Record<string, unknown>, sid?: string) => {
      if (sid !== page.sessionId) return;
      const data = String(params.data ?? '');
      const frameSessionId = params.sessionId;
      const meta = (params.metadata as { deviceWidth?: number; deviceHeight?: number } | undefined) ?? {};
      if (frameSessionId !== undefined) {
        void this.send(
          'Page.screencastFrameAck',
          { sessionId: frameSessionId },
          page.sessionId,
        ).catch(() => {});
      }
      if (data) {
        onFrame({
          tabId,
          data,
          mimeType: 'image/jpeg',
          width: meta.deviceWidth ?? 1280,
          height: meta.deviceHeight ?? 800,
          timestamp: Date.now(),
        });
      }
    };

    const unsub = this.onEvent('Page.screencastFrame', handler);
    page.screencastHandler = () => unsub();
    page.screencastActive = true;

    await this.send(
      'Page.startScreencast',
      { format: 'jpeg', quality: 72, maxWidth: 1280, maxHeight: 800, everyNthFrame: 1 },
      page.sessionId,
    ).catch(() => {
      page.screencastActive = false;
      unsub();
    });
  }

  async stopScreencast(tabId: string): Promise<void> {
    const page = this.pages.get(tabId);
    if (!page || !page.screencastActive) return;
    page.screencastActive = false;
    page.screencastHandler?.({});
    page.screencastHandler = undefined;
    await this.send('Page.stopScreencast', {}, page.sessionId).catch(() => {});
  }

  async closeTab(tabId: string): Promise<void> {
    await this.stopScreencast(tabId);
    const page = this.pages.get(tabId);
    if (!page) return;
    page.fetchHandler?.({});
    page.authHandler?.({});
    page.dialogHandler?.({});
    this.pages.delete(tabId);
    await this.send('Target.closeTarget', { targetId: page.targetId }).catch(() => {});
  }

  async dispose(): Promise<void> {
    for (const tabId of [...this.pages.keys()]) {
      await this.closeTab(tabId).catch(() => {});
    }
    this.ws?.close();
    this.ws = null;
  }
}

export interface BrowserWsSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  data?: {
    kind: string;
    sessionId?: string;
    tabId?: string;
  };
}

interface ManagedBrowserTab {
  tabId: string;
  sessionId: string;
  profileId: string | null;
  url: string;
  title: string;
  owner: BrowserTabOwner;
  viewerMode: BrowserViewerMode;
  handoffRequested: BrowserHandoffNotice | null;
  viewport: { width: number; height: number; mode: BrowserResizeMode };
  colorScheme: BrowserColorScheme;
  recording: { startedAt: number; maxDurationSec: number; frames: BrowserScreencastFrame[] } | null;
  ariaRefs: Map<string, AriaRefTarget>;
  createdAt: number;
  lastActivityAt: number;
}

interface StoredBrowserProfileMeta {
  profileId: string;
  name: string;
  userId: string;
  scope: 'personal' | 'bot' | 'project' | 'session';
  boundTargetId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BrowserManagerOptions {
  driver?: BrowserDriver;
  cdpBaseUrl?: string;
  authToken?: string;
  novncBaseUrl?: string | null;
  profilesDir?: string;
  workspaceRoot?: string;
  allowlistedHosts?: string[];
  idleTimeoutMs?: number;
  onBroadcast?: (event: string, data: unknown) => void;
}

export class BrowserManager {
  private driver: BrowserDriver;
  private novncBaseUrl: string | null;
  private novncLockedByTabId: string | null = null;
  private profilesDir: string;
  private workspaceRoot: string;
  private allowlistedHosts: string[];
  private idleTimeoutMs: number;
  private onBroadcast?: (event: string, data: unknown) => void;
  private tabs = new Map<string, ManagedBrowserTab>();
  private wsSubscribers = new Map<string, Set<BrowserWsSocket>>();
  private gcTimer?: ReturnType<typeof setInterval>;

  constructor(options: BrowserManagerOptions = {}) {
    const cdpBaseUrl = options.cdpBaseUrl ?? process.env.BROWSER_WORKER_CDP_URL ?? 'http://browser-worker:9222';
    const authToken = options.authToken ?? process.env.BROWSER_WORKER_TOKEN ?? process.env.BLOOD_BROWSER_TOKEN ?? '';
    this.allowlistedHosts =
      options.allowlistedHosts ??
      (process.env.BROWSER_ALLOWLIST_HOSTS ?? '')
        .split(',')
        .map((h) => h.trim())
        .filter(Boolean);
    this.driver =
      options.driver ??
      new CdpBrowserDriver(cdpBaseUrl, authToken, () => this.allowlistedHosts);
    this.novncBaseUrl = options.novncBaseUrl ?? (process.env.BROWSER_WORKER_NOVNC_URL?.trim() || null);
    this.profilesDir =
      options.profilesDir ??
      process.env.BROWSER_PROFILES_DIR ??
      path.join(process.cwd(), '.erneste-data', 'browser-profiles');
    this.workspaceRoot =
      options.workspaceRoot ??
      process.env.ERNESTE_WORKSPACE ??
      path.join(process.cwd(), '.erneste-data', 'workspaces');
    this.idleTimeoutMs = options.idleTimeoutMs ?? 15 * 60 * 1000;
    this.onBroadcast = options.onBroadcast;
    this.loadAllowlistFromDisk();
  }

  private get allowlistPath(): string {
    return path.join(this.profilesDir, '_allowlist.json');
  }

  private loadAllowlistFromDisk(): void {
    try {
      if (existsSync(this.allowlistPath)) {
        const saved = JSON.parse(readFileSync(this.allowlistPath, 'utf8')) as { hosts?: string[] };
        if (Array.isArray(saved.hosts)) {
          this.allowlistedHosts = saved.hosts.map((h) => String(h).trim()).filter(Boolean);
        }
      }
    } catch {
      // ignore corrupted allowlist file
    }
  }

  getAllowlistedHosts(): string[] {
    return [...this.allowlistedHosts];
  }

  setAllowlistedHosts(hosts: string[]): string[] {
    const cleaned = [...new Set(hosts.map((h) => h.trim().toLowerCase()).filter(Boolean))];
    this.allowlistedHosts = cleaned;
    mkdirSync(this.profilesDir, { recursive: true });
    writeFileSync(this.allowlistPath, JSON.stringify({ hosts: cleaned }, null, 2));
    return cleaned;
  }

  start(): void {
    if (this.gcTimer) return;
    this.gcTimer = setInterval(() => {
      void this.collectIdleTabs();
    }, 60_000);
  }

  async stop(): Promise<void> {
    if (this.gcTimer) {
      clearInterval(this.gcTimer);
      this.gcTimer = undefined;
    }
    for (const tabId of [...this.tabs.keys()]) {
      await this.closeTab(tabId).catch(() => {});
    }
    await this.driver.dispose?.().catch(() => {});
  }

  private toSummary(tab: ManagedBrowserTab): BrowserTabSummary {
    return {
      tabId: tab.tabId,
      sessionId: tab.sessionId,
      profileId: tab.profileId,
      url: tab.url,
      title: tab.title,
      owner: tab.owner,
      viewerMode: tab.viewerMode,
      handoffRequested: tab.handoffRequested,
      novncUrl: this.novncBaseUrl ? `/api/browser/novnc/${encodeURIComponent(tab.tabId)}` : null,
      novncAvailable: Boolean(this.novncBaseUrl),
      novncLockedByTabId: this.novncLockedByTabId,
      viewport: { ...tab.viewport },
      colorScheme: tab.colorScheme,
      recordingActive: Boolean(tab.recording),
      createdAt: new Date(tab.createdAt).toISOString(),
      lastActivityAt: new Date(tab.lastActivityAt).toISOString(),
    };
  }

  private emitTabState(tab: ManagedBrowserTab): void {
    const summary = this.toSummary(tab);
    this.onBroadcast?.('browser_tab_updated', summary);
    const payload = JSON.stringify({ type: 'tab_state', tab: summary });
    for (const sock of this.wsSubscribers.get(tab.sessionId) ?? []) {
      try {
        sock.send(payload);
      } catch {
        // ignore closed sockets
      }
    }
  }

  private validateProfileId(profileId: string): void {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(profileId)) {
      throw new Error('Invalid browser profileId: use alphanumeric, underscore, or hyphen characters');
    }
  }

  private resolveProfileDir(profileId: string | null): string | null {
    if (!profileId) return null;
    this.validateProfileId(profileId);
    const dir = path.join(this.profilesDir, profileId);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  private saveProfileMeta(meta: StoredBrowserProfileMeta): void {
    const dir = this.resolveProfileDir(meta.profileId)!;
    writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
  }

  private readProfileMeta(profileId: string): StoredBrowserProfileMeta | null {
    const dir = path.join(this.profilesDir, profileId);
    const metaFile = path.join(dir, 'meta.json');
    if (!existsSync(metaFile)) return null;
    try {
      return JSON.parse(readFileSync(metaFile, 'utf8')) as StoredBrowserProfileMeta;
    } catch {
      return null;
    }
  }

  private async persistTabProfileState(tab: ManagedBrowserTab): Promise<void> {
    if (!tab.profileId || !this.driver.exportProfileState) return;
    const state = await this.driver.exportProfileState(tab.tabId).catch(() => null);
    if (!state) return;
    const dir = this.resolveProfileDir(tab.profileId);
    if (!dir) return;
    writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state, null, 2));
  }

  // --- Browser Profile CRUD ---

  listProfiles(userId = 'default'): BrowserProfileInfo[] {
    if (!existsSync(this.profilesDir)) return [];
    const results: BrowserProfileInfo[] = [];
    for (const entry of readdirSync(this.profilesDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('_')) continue;
      const meta = this.readProfileMeta(entry.name);
      if (meta && meta.userId && meta.userId !== userId) continue;
      const dir = path.join(this.profilesDir, entry.name);
      const activeTabCount = [...this.tabs.values()].filter((t) => t.profileId === entry.name).length;
      results.push({
        profileId: entry.name,
        name: meta?.name ?? entry.name,
        userId: meta?.userId ?? userId,
        scope: meta?.scope ?? 'personal',
        boundTargetId: meta?.boundTargetId ?? null,
        diskBytes: computeDirBytes(dir),
        activeTabCount,
        createdAt: meta?.createdAt ?? new Date().toISOString(),
        updatedAt: meta?.updatedAt ?? new Date().toISOString(),
      });
    }
    return results.sort((a, b) => a.name.localeCompare(b.name));
  }

  createProfile(input: {
    profileId?: string;
    name: string;
    userId?: string;
    scope?: 'personal' | 'bot' | 'project' | 'session';
    boundTargetId?: string | null;
  }): BrowserProfileInfo {
    const rawId = input.profileId?.trim() || input.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 40) || `profile-${randomUUID().slice(0, 6)}`;
    this.validateProfileId(rawId);
    const now = new Date().toISOString();
    const meta: StoredBrowserProfileMeta = {
      profileId: rawId,
      name: input.name.trim() || rawId,
      userId: input.userId ?? 'default',
      scope: input.scope ?? 'personal',
      boundTargetId: input.boundTargetId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.saveProfileMeta(meta);
    return {
      ...meta,
      diskBytes: computeDirBytes(path.join(this.profilesDir, rawId)),
      activeTabCount: 0,
    };
  }

  renameProfile(
    profileId: string,
    updates: { name?: string; scope?: 'personal' | 'bot' | 'project' | 'session'; boundTargetId?: string | null },
  ): BrowserProfileInfo {
    this.validateProfileId(profileId);
    const existing = this.readProfileMeta(profileId);
    if (!existing) throw new Error(`Browser profile not found: ${profileId}`);
    const updated: StoredBrowserProfileMeta = {
      ...existing,
      name: updates.name?.trim() || existing.name,
      scope: updates.scope ?? existing.scope,
      boundTargetId: updates.boundTargetId !== undefined ? updates.boundTargetId : existing.boundTargetId,
      updatedAt: new Date().toISOString(),
    };
    this.saveProfileMeta(updated);
    return {
      ...updated,
      diskBytes: computeDirBytes(path.join(this.profilesDir, profileId)),
      activeTabCount: [...this.tabs.values()].filter((t) => t.profileId === profileId).length,
    };
  }

  async clearProfileData(profileId: string): Promise<{ cleared: boolean; profileId: string }> {
    this.validateProfileId(profileId);
    const dir = path.join(this.profilesDir, profileId);
    const stateFile = path.join(dir, 'state.json');
    if (existsSync(stateFile)) rmSync(stateFile, { force: true });
    for (const tab of [...this.tabs.values()]) {
      if (tab.profileId === profileId) {
        await this.closeTab(tab.tabId);
      }
    }
    return { cleared: true, profileId };
  }

  async deleteProfile(profileId: string): Promise<{ deleted: boolean; profileId: string }> {
    this.validateProfileId(profileId);
    await this.clearProfileData(profileId);
    const dir = path.join(this.profilesDir, profileId);
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
      return { deleted: true, profileId };
    }
    return { deleted: false, profileId };
  }

  private resolveTab(sessionId: string, tabId?: string): ManagedBrowserTab {
    if (tabId) {
      const tab = this.tabs.get(tabId);
      if (!tab || tab.sessionId !== sessionId) {
        throw new Error(`Browser tab not found: ${tabId}`);
      }
      return tab;
    }
    const sessionTabs = [...this.tabs.values()].filter((t) => t.sessionId === sessionId);
    const latest = sessionTabs.sort((a, b) => b.lastActivityAt - a.lastActivityAt)[0];
    if (!latest) {
      throw new Error('No open Browser Tab for this session. Call browser_open first.');
    }
    return latest;
  }

  private assertAgentCanAct(tab: ManagedBrowserTab): void {
    if (tab.owner === 'user') {
      throw new Error(
        'Tab is currently controlled by the user (Browser Control Transfer active). Wait for the user to click Hand Back before acting.',
      );
    }
  }

  listTabs(sessionId?: string): BrowserTabSummary[] {
    return [...this.tabs.values()]
      .filter((t) => !sessionId || t.sessionId === sessionId)
      .sort((a, b) => b.lastActivityAt - a.lastActivityAt)
      .map((t) => this.toSummary(t));
  }

  getTab(tabId: string): BrowserTabSummary | null {
    const tab = this.tabs.get(tabId);
    return tab ? this.toSummary(tab) : null;
  }

  async openTab(input: {
    sessionId: string;
    url: string;
    profileId?: string | null;
    reuseExistingTab?: boolean;
    background?: boolean;
    owner?: BrowserTabOwner;
  }): Promise<BrowserTabSummary> {
    const parsedUrl = validateBrowserUrl(input.url, this.allowlistedHosts);
    const dnsCheck = await isBlockedByDnsOrHost(parsedUrl.href, this.allowlistedHosts);
    if (dnsCheck.blocked) {
      throw new Error(dnsCheck.reason ?? `Blocked URL: ${parsedUrl.href}`);
    }
    const reuse = input.reuseExistingTab ?? true;

    if (reuse) {
      const existing = [...this.tabs.values()].find(
        (t) => t.sessionId === input.sessionId && (!input.profileId || t.profileId === input.profileId),
      );
      if (existing) {
        if (input.owner !== 'user') this.assertAgentCanAct(existing);
        return this.navigateTab(existing.sessionId, existing.tabId, {
          action: 'goto',
          url: parsedUrl.href,
          byUser: input.owner === 'user',
        });
      }
    }

    const tabId = `tab-${randomUUID().slice(0, 8)}`;
    const profileId = input.profileId ?? null;
    const profileDir = this.resolveProfileDir(profileId);
    const opened = await this.driver.openTab({
      tabId,
      url: parsedUrl.href,
      profileId,
      profileDir,
      background: input.background,
      allowlistedHosts: this.allowlistedHosts,
      onAuthRequired: (tid, origin) => {
        const t = this.tabs.get(tid);
        if (t) {
          this.requestHandoff(
            t.sessionId,
            t.tabId,
            `HTTP Basic/Digest Auth required by ${origin}. Please Take Over and sign in.`,
            'http_auth',
          );
        }
      },
    });

    // Restore persisted cookies for named Browser Profiles
    if (profileId && profileDir && this.driver.importProfileState) {
      const stateFile = path.join(profileDir, 'state.json');
      if (existsSync(stateFile)) {
        try {
          const saved = JSON.parse(readFileSync(stateFile, 'utf8')) as BrowserStateSnapshot;
          await this.driver.importProfileState(tabId, saved);
        } catch {
          // ignore invalid state snapshot
        }
      }
    }

    const now = Date.now();
    const tab: ManagedBrowserTab = {
      tabId,
      sessionId: input.sessionId,
      profileId,
      url: opened.url,
      title: opened.title,
      owner: input.owner ?? 'agent',
      viewerMode: 'cdp',
      handoffRequested: null,
      viewport: { width: 1280, height: 800, mode: 'fill' },
      colorScheme: 'system',
      recording: null,
      ariaRefs: new Map(),
      createdAt: now,
      lastActivityAt: now,
    };
    this.tabs.set(tabId, tab);
    this.emitTabState(tab);
    return this.toSummary(tab);
  }

  async navigateTab(
    sessionId: string,
    tabId: string | undefined,
    input: { action: 'goto' | 'back' | 'forward' | 'reload'; url?: string; byUser?: boolean },
  ): Promise<BrowserTabSummary> {
    const tab = this.resolveTab(sessionId, tabId);
    if (!input.byUser) this.assertAgentCanAct(tab);
    let validatedUrl: string | undefined;
    if (input.action === 'goto') {
      if (!input.url) throw new Error('url is required when action is goto');
      validatedUrl = validateBrowserUrl(input.url, this.allowlistedHosts).href;
      const dnsCheck = await isBlockedByDnsOrHost(validatedUrl, this.allowlistedHosts);
      if (dnsCheck.blocked) throw new Error(dnsCheck.reason ?? `Blocked URL: ${validatedUrl}`);
    }
    const nav = await this.driver.navigate(tab.tabId, { action: input.action, url: validatedUrl });
    tab.url = nav.url;
    tab.title = nav.title;
    tab.ariaRefs.clear(); // Invalidate ephemeral aria-refs on navigation
    tab.lastActivityAt = Date.now();
    await this.persistTabProfileState(tab);
    this.emitTabState(tab);
    return this.toSummary(tab);
  }

  async snapshotTab(
    sessionId: string,
    tabId?: string,
    options?: { includeScreenshot?: boolean; save?: boolean },
  ): Promise<BrowserSnapshotResult> {
    const tab = this.resolveTab(sessionId, tabId);
    // Agents are allowed to read (snapshot) even when the user owns the tab
    const snap = await this.driver.snapshot(tab.tabId, {
      includeScreenshot: options?.includeScreenshot || options?.save,
    });
    tab.url = snap.url;
    tab.title = snap.title;
    tab.ariaRefs.clear();
    for (const node of snap.nodes) {
      tab.ariaRefs.set(node.ref, node);
    }
    tab.lastActivityAt = Date.now();

    let savedPath: string | undefined;
    if (options?.save && snap.screenshotBase64) {
      const dir = path.join(this.workspaceRoot, sessionId, 'browser-snapshots');
      mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${Date.now()}-${tab.tabId}.jpg`);
      writeFileSync(file, Buffer.from(snap.screenshotBase64, 'base64'));
      savedPath = file;
    }

    return {
      tabId: tab.tabId,
      url: tab.url,
      title: tab.title,
      owner: tab.owner,
      nodes: snap.nodes,
      textPreview: snap.textPreview,
      screenshotBase64: options?.includeScreenshot ? snap.screenshotBase64 : undefined,
      savedPath,
    };
  }

  async actOnTab(
    sessionId: string,
    tabId: string | undefined,
    input: Omit<BrowserActInput, 'target'>,
  ): Promise<{ ok: boolean; tabId: string; url: string; title: string }> {
    const tab = this.resolveTab(sessionId, tabId);
    this.assertAgentCanAct(tab);
    let target: AriaRefTarget | undefined;
    if (input.ref) {
      target = tab.ariaRefs.get(input.ref);
      if (!target) {
        throw new Error(
          `Stale or unknown aria-ref "${input.ref}". Call browser_snapshot again to refresh locators.`,
        );
      }
    }
    const res = await this.driver.act(tab.tabId, {
      ...input,
      target,
      humanLike: input.humanLike ?? true,
    });
    if (res.url && res.url !== tab.url) {
      tab.url = res.url;
      tab.ariaRefs.clear();
    }
    if (res.title) tab.title = res.title;
    tab.lastActivityAt = Date.now();
    await this.persistTabProfileState(tab);
    this.emitTabState(tab);
    return { ok: res.ok, tabId: tab.tabId, url: tab.url, title: tab.title };
  }

  async waitForTab(sessionId: string, tabId: string | undefined, input: BrowserWaitForInput) {
    const tab = this.resolveTab(sessionId, tabId);
    const res = (await this.driver.waitFor?.(tab.tabId, input)) ?? {
      matched: true,
      url: tab.url,
      title: tab.title,
    };
    tab.lastActivityAt = Date.now();
    return { tabId: tab.tabId, ...res };
  }

  async handleDialogOnTab(
    sessionId: string,
    tabId: string | undefined,
    input: { accept: boolean; promptText?: string },
  ) {
    const tab = this.resolveTab(sessionId, tabId);
    this.assertAgentCanAct(tab);
    const res = (await this.driver.handleDialog?.(tab.tabId, input)) ?? { ok: false };
    tab.lastActivityAt = Date.now();
    return { tabId: tab.tabId, ...res };
  }

  async resizeTab(
    sessionId: string,
    tabId: string | undefined,
    input: { width?: number; height?: number; mode?: BrowserResizeMode; preset?: BrowserResizePreset },
  ): Promise<BrowserTabSummary> {
    const tab = this.resolveTab(sessionId, tabId);
    const presetDims = input.preset ? BROWSER_VIEWPORT_PRESETS[input.preset] : null;
    const width = input.width ?? presetDims?.width ?? tab.viewport.width;
    const height = input.height ?? presetDims?.height ?? tab.viewport.height;
    const mode = input.mode ?? tab.viewport.mode;
    const actual = (await this.driver.resize?.(tab.tabId, { width, height })) ?? { width, height };
    tab.viewport = { width: actual.width, height: actual.height, mode };
    tab.lastActivityAt = Date.now();
    this.emitTabState(tab);
    return this.toSummary(tab);
  }

  async setAppearanceOnTab(
    sessionId: string,
    tabId: string | undefined,
    colorScheme: BrowserColorScheme,
  ): Promise<BrowserTabSummary> {
    const tab = this.resolveTab(sessionId, tabId);
    await this.driver.setAppearance?.(tab.tabId, colorScheme);
    tab.colorScheme = colorScheme;
    tab.lastActivityAt = Date.now();
    this.emitTabState(tab);
    return this.toSummary(tab);
  }

  async evaluateOnTab(
    sessionId: string,
    tabId: string | undefined,
    expression: string,
  ): Promise<{ tabId: string; result: unknown }> {
    const tab = this.resolveTab(sessionId, tabId);
    this.assertAgentCanAct(tab);
    if (!this.driver.evaluate) {
      throw new Error('Browser driver does not support evaluate');
    }
    const result = await this.driver.evaluate(tab.tabId, expression);
    tab.lastActivityAt = Date.now();
    return { tabId: tab.tabId, result };
  }

  startRecording(sessionId: string, tabId: string | undefined, maxDurationSec = 60): BrowserTabSummary {
    const tab = this.resolveTab(sessionId, tabId);
    const clamped = Math.max(5, Math.min(300, maxDurationSec));
    tab.recording = { startedAt: Date.now(), maxDurationSec: clamped, frames: [] };
    tab.lastActivityAt = Date.now();
    this.emitTabState(tab);
    return this.toSummary(tab);
  }

  stopRecording(sessionId: string, tabId: string | undefined): { tabId: string; savedPath: string; frameCount: number } {
    const tab = this.resolveTab(sessionId, tabId);
    const rec = tab.recording;
    tab.recording = null;
    const dir = path.join(this.workspaceRoot, sessionId, 'browser-recordings');
    mkdirSync(dir, { recursive: true });
    const outPath = path.join(dir, `${Date.now()}-${tab.tabId}.json`);
    const frames = rec?.frames ?? [];
    writeFileSync(
      outPath,
      JSON.stringify({
        tabId: tab.tabId,
        url: tab.url,
        startedAt: rec ? new Date(rec.startedAt).toISOString() : new Date().toISOString(),
        stoppedAt: new Date().toISOString(),
        frameCount: frames.length,
        frames,
      }),
    );
    this.emitTabState(tab);
    return { tabId: tab.tabId, savedPath: outPath, frameCount: frames.length };
  }

  async uploadFileToTab(
    sessionId: string,
    tabId: string | undefined,
    input: { ref: string; filePath: string },
  ): Promise<{ ok: boolean; tabId: string }> {
    const tab = this.resolveTab(sessionId, tabId);
    this.assertAgentCanAct(tab);
    const target = tab.ariaRefs.get(input.ref);
    if (!target) {
      throw new Error(`Stale or unknown aria-ref "${input.ref}". Call browser_snapshot again.`);
    }
    const base = path.resolve(this.workspaceRoot, sessionId);
    const resolved = path.resolve(base, input.filePath);
    if (!resolved.startsWith(base + path.sep)) {
      throw new Error('Upload file path must stay within the session workspace');
    }
    const res = (await this.driver.uploadFile?.(tab.tabId, target, resolved)) ?? { ok: false };
    tab.lastActivityAt = Date.now();
    return { ok: res.ok, tabId: tab.tabId };
  }

  async downloadToLibrary(
    sessionId: string,
    tabId: string | undefined,
    input: { url: string; filename?: string },
  ): Promise<{ tabId: string; savedPath: string; bytes: number }> {
    const tab = this.resolveTab(sessionId, tabId);
    const parsedUrl = validateBrowserUrl(input.url, this.allowlistedHosts);
    const dnsCheck = await isBlockedByDnsOrHost(parsedUrl.href, this.allowlistedHosts);
    if (dnsCheck.blocked) throw new Error(dnsCheck.reason ?? `Blocked download URL: ${parsedUrl.href}`);

    const res = await fetch(parsedUrl.href);
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    const maxBytes = 25 * 1024 * 1024;
    if (buf.byteLength > maxBytes) {
      throw new Error(`Download exceeds 25 MB limit (${buf.byteLength} bytes)`);
    }
    const dir = path.join(this.workspaceRoot, sessionId, 'browser-downloads');
    mkdirSync(dir, { recursive: true });
    const safeName = sanitizeFilename(input.filename ?? parsedUrl.pathname.split('/').pop() ?? 'download.bin');
    const savedPath = path.join(dir, safeName);
    writeFileSync(savedPath, buf);
    tab.lastActivityAt = Date.now();
    return { tabId: tab.tabId, savedPath, bytes: buf.byteLength };
  }

  async screenshotTab(
    sessionId: string,
    tabId?: string,
    options?: { fullPage?: boolean },
  ): Promise<{ tabId: string; mimeType: 'image/png' | 'image/jpeg'; dataBase64: string }> {
    const tab = this.resolveTab(sessionId, tabId);
    const shot = await this.driver.screenshot(tab.tabId, options);
    tab.lastActivityAt = Date.now();
    return { tabId: tab.tabId, ...shot };
  }

  requestHandoff(
    sessionId: string,
    tabId: string | undefined,
    reason: string,
    kind: BrowserHandoffNotice['kind'] = 'manual',
  ): BrowserTabSummary {
    const tab = this.resolveTab(sessionId, tabId);
    tab.owner = 'unclaimed';
    tab.ariaRefs.clear();
    tab.handoffRequested = {
      reason: reason.trim() || 'Manual intervention requested',
      kind,
      requestedAt: new Date().toISOString(),
    };
    tab.lastActivityAt = Date.now();
    this.onBroadcast?.('browser_handoff_requested', {
      sessionId: tab.sessionId,
      tabId: tab.tabId,
      url: tab.url,
      reason: tab.handoffRequested.reason,
      kind,
    });
    this.emitTabState(tab);
    return this.toSummary(tab);
  }

  takeOver(tabId: string): BrowserTabSummary {
    const tab = this.tabs.get(tabId);
    if (!tab) throw new Error(`Browser tab not found: ${tabId}`);
    tab.owner = 'user';
    tab.handoffRequested = null;
    tab.ariaRefs.clear(); // Invalidate refs on Browser Control Transfer
    tab.lastActivityAt = Date.now();
    this.emitTabState(tab);
    return this.toSummary(tab);
  }

  handBack(tabId: string): BrowserTabSummary {
    const tab = this.tabs.get(tabId);
    if (!tab) throw new Error(`Browser tab not found: ${tabId}`);
    tab.owner = 'agent';
    tab.handoffRequested = null;
    tab.ariaRefs.clear(); // Invalidate refs on Browser Control Transfer
    tab.lastActivityAt = Date.now();
    void this.persistTabProfileState(tab);
    this.emitTabState(tab);
    return this.toSummary(tab);
  }

  setViewerMode(tabId: string, mode: BrowserViewerMode): BrowserTabSummary {
    const tab = this.tabs.get(tabId);
    if (!tab) throw new Error(`Browser tab not found: ${tabId}`);
    if (mode === 'novnc') {
      if (!this.novncBaseUrl) {
        throw new Error('noVNC viewer is not enabled on this server (enable the Compose "novnc" profile).');
      }
      if (this.novncLockedByTabId && this.novncLockedByTabId !== tabId) {
        throw new Error(
          `noVNC display is currently locked by another tab (${this.novncLockedByTabId}). Release it or stay in CDP mode.`,
        );
      }
      this.novncLockedByTabId = tabId;
    } else if (this.novncLockedByTabId === tabId) {
      this.novncLockedByTabId = null;
    }
    tab.viewerMode = mode;
    tab.lastActivityAt = Date.now();
    this.emitTabState(tab);
    return this.toSummary(tab);
  }

  getNovncTargetUrl(tabId: string): string | null {
    if (!this.novncBaseUrl) return null;
    if (this.novncLockedByTabId && this.novncLockedByTabId !== tabId) return null;
    return this.novncBaseUrl;
  }

  async closeTab(tabId: string): Promise<{ closed: boolean; tabId: string }> {
    const tab = this.tabs.get(tabId);
    if (!tab) return { closed: false, tabId };
    await this.persistTabProfileState(tab).catch(() => {});
    if (this.novncLockedByTabId === tabId) this.novncLockedByTabId = null;
    this.tabs.delete(tabId);
    await this.driver.closeTab(tabId).catch(() => {});
    this.onBroadcast?.('browser_tab_closed', { sessionId: tab.sessionId, tabId });
    const payload = JSON.stringify({ type: 'tab_closed', tabId });
    for (const sock of this.wsSubscribers.get(tab.sessionId) ?? []) {
      try {
        sock.send(payload);
      } catch {
        // ignore
      }
    }
    return { closed: true, tabId };
  }

  async collectIdleTabs(now = Date.now()): Promise<string[]> {
    const closed: string[] = [];
    for (const tab of [...this.tabs.values()]) {
      if (now - tab.lastActivityAt >= this.idleTimeoutMs) {
        await this.closeTab(tab.tabId);
        closed.push(tab.tabId);
      }
    }
    return closed;
  }

  // --- WebSocket Screencast & User Input Hub ---

  subscribeWs(socket: BrowserWsSocket, sessionId: string): void {
    let set = this.wsSubscribers.get(sessionId);
    if (!set) {
      set = new Set();
      this.wsSubscribers.set(sessionId, set);
    }
    set.add(socket);

    const tabs = this.listTabs(sessionId);
    socket.send(JSON.stringify({ type: 'init', tabs }));

    const active = tabs[0];
    if (active && this.driver.startScreencast) {
      void this.driver.startScreencast(active.tabId, (frame) => {
        const liveTab = this.tabs.get(frame.tabId);
        if (liveTab?.recording && liveTab.recording.frames.length < 300) {
          liveTab.recording.frames.push(frame);
        }
        const msg = JSON.stringify({ type: 'frame', frame });
        for (const s of this.wsSubscribers.get(sessionId) ?? []) {
          try {
            s.send(msg);
          } catch {
            // ignore
          }
        }
      });
    }
  }

  unsubscribeWs(socket: BrowserWsSocket, sessionId?: string): void {
    if (!sessionId) return;
    const set = this.wsSubscribers.get(sessionId);
    if (!set) return;
    set.delete(socket);
    if (set.size === 0) {
      this.wsSubscribers.delete(sessionId);
      for (const tab of this.tabs.values()) {
        if (tab.sessionId === sessionId && this.driver.stopScreencast) {
          void this.driver.stopScreencast(tab.tabId);
        }
      }
    }
  }

  async handleWsMessage(socket: BrowserWsSocket, raw: string | Buffer): Promise<void> {
    const sessionId = socket.data?.sessionId;
    if (!sessionId) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(raw)) as Record<string, unknown>;
    } catch {
      return;
    }

    const tabId = typeof msg.tabId === 'string' ? msg.tabId : undefined;
    if (msg.type === 'take_over' && tabId) {
      this.takeOver(tabId);
      return;
    }
    if (msg.type === 'hand_back' && tabId) {
      this.handBack(tabId);
      return;
    }
    if (msg.type === 'viewer_mode' && tabId && (msg.mode === 'cdp' || msg.mode === 'novnc')) {
      this.setViewerMode(tabId, msg.mode);
      return;
    }
    if (msg.type === 'resize' && tabId && typeof msg.width === 'number' && typeof msg.height === 'number') {
      await this.resizeTab(sessionId, tabId, {
        width: msg.width,
        height: msg.height,
        mode: msg.mode === 'fill' || msg.mode === 'freeform' ? msg.mode : undefined,
      });
      return;
    }
    if (msg.type === 'mouse' || msg.type === 'key' || msg.type === 'scroll') {
      const tab = tabId ? this.tabs.get(tabId) : this.resolveTab(sessionId);
      if (!tab || tab.owner !== 'user') return; // Only forward user input when user owns the tab
      await this.driver.dispatchUserInput?.(
        tab.tabId,
        msg as Parameters<NonNullable<BrowserDriver['dispatchUserInput']>>[1],
      );
    }
  }

  asToolProvider(): BrowserToolProvider {
    return {
      execute: async (ctx, toolName: BrowserToolName, args: Record<string, unknown>) => {
        const tabId = typeof args.tabId === 'string' ? args.tabId : undefined;
        switch (toolName) {
          case 'browser_open':
            return this.openTab({
              sessionId: ctx.sessionId,
              url: String(args.url ?? ''),
              profileId: typeof args.profileId === 'string' ? args.profileId : null,
              reuseExistingTab: args.reuseExistingTab !== false,
              background: Boolean(args.background),
            });
          case 'browser_status':
            return { tabs: this.listTabs(ctx.sessionId) };
          case 'browser_navigate':
            return this.navigateTab(ctx.sessionId, tabId, {
              action: (args.action as 'goto' | 'back' | 'forward' | 'reload') ?? 'goto',
              url: typeof args.url === 'string' ? args.url : undefined,
            });
          case 'browser_snapshot':
            return this.snapshotTab(ctx.sessionId, tabId, {
              includeScreenshot: Boolean(args.includeImage ?? args.includeScreenshot),
              save: Boolean(args.save),
            });
          case 'browser_act':
            return this.actOnTab(ctx.sessionId, tabId, {
              action: args.action as BrowserActInput['action'],
              ref: typeof args.ref === 'string' ? args.ref : undefined,
              text: typeof args.text === 'string' ? args.text : undefined,
              key: typeof args.key === 'string' ? args.key : undefined,
              value: typeof args.value === 'string' ? args.value : undefined,
              deltaY: typeof args.deltaY === 'number' ? args.deltaY : undefined,
              humanLike: args.humanLike !== false,
              delayMs: typeof args.delayMs === 'number' ? args.delayMs : undefined,
            });
          case 'browser_wait_for':
            return this.waitForTab(ctx.sessionId, tabId, {
              selector: typeof args.selector === 'string' ? args.selector : undefined,
              text: typeof args.text === 'string' ? args.text : undefined,
              urlContains: typeof args.urlContains === 'string' ? args.urlContains : undefined,
              timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
            });
          case 'browser_dialog':
            return this.handleDialogOnTab(ctx.sessionId, tabId, {
              accept: Boolean(args.accept),
              promptText: typeof args.promptText === 'string' ? args.promptText : undefined,
            });
          case 'browser_resize':
            return this.resizeTab(ctx.sessionId, tabId, {
              width: typeof args.width === 'number' ? args.width : undefined,
              height: typeof args.height === 'number' ? args.height : undefined,
              mode: args.mode === 'fill' || args.mode === 'freeform' ? args.mode : undefined,
              preset:
                args.preset === 'desktop' || args.preset === 'tablet' || args.preset === 'mobile'
                  ? args.preset
                  : undefined,
            });
          case 'browser_set_appearance':
            return this.setAppearanceOnTab(
              ctx.sessionId,
              tabId,
              (args.colorScheme as BrowserColorScheme) ?? 'system',
            );
          case 'browser_evaluate':
            return this.evaluateOnTab(ctx.sessionId, tabId, String(args.expression ?? ''));
          case 'browser_screenshot':
            return this.screenshotTab(ctx.sessionId, tabId, {
              fullPage: Boolean(args.fullPage),
            });
          case 'browser_recording_start':
            return this.startRecording(
              ctx.sessionId,
              tabId,
              typeof args.maxDurationSec === 'number' ? args.maxDurationSec : 60,
            );
          case 'browser_recording_stop':
            return this.stopRecording(ctx.sessionId, tabId);
          case 'browser_upload':
            return this.uploadFileToTab(ctx.sessionId, tabId, {
              ref: String(args.ref ?? ''),
              filePath: String(args.filePath ?? ''),
            });
          case 'browser_download':
            return this.downloadToLibrary(ctx.sessionId, tabId, {
              url: String(args.url ?? ''),
              filename: typeof args.filename === 'string' ? args.filename : undefined,
            });
          case 'browser_request_handoff':
            return this.requestHandoff(
              ctx.sessionId,
              tabId,
              String(args.reason ?? 'User action required'),
            );
          case 'browser_close': {
            const tab = this.resolveTab(ctx.sessionId, tabId);
            return this.closeTab(tab.tabId);
          }
        }
      },
    };
  }
}
