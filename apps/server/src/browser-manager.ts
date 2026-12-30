import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  validateBrowserUrl,
  type BrowserToolName,
  type BrowserToolProvider,
} from '@erneste/mcp-gateway';

export type BrowserTabOwner = 'agent' | 'user' | 'unclaimed';
export type BrowserViewerMode = 'cdp' | 'novnc';

export interface AriaRefTarget {
  ref: string;
  role: string;
  name: string;
  backendNodeId?: number;
  selector?: string;
}

export interface BrowserHandoffNotice {
  reason: string;
  requestedAt: string;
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
}

export interface BrowserScreencastFrame {
  tabId: string;
  data: string; // base64 JPEG/WebP
  mimeType: 'image/jpeg' | 'image/webp' | 'image/png';
  width: number;
  height: number;
  timestamp: number;
}

export interface BrowserDriver {
  openTab(input: {
    tabId: string;
    url: string;
    profileId: string | null;
    profileDir: string | null;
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
}

/**
 * Lightweight HTTP/CDP driver that talks to a remote Chromium/Playwright worker
 * exposing Chrome DevTools Protocol on BROWSER_WORKER_CDP_URL (default http://browser-worker:9222).
 */
export class CdpBrowserDriver implements BrowserDriver {
  private pages = new Map<
    string,
    { targetId: string; wsUrl: string; url: string; title: string; screencastTimer?: ReturnType<typeof setInterval> }
  >();

  constructor(private cdpBaseUrl: string) {}

  private async fetchJson<T>(pathSuffix: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.cdpBaseUrl.replace(/\/$/, '')}${pathSuffix}`, init);
    if (!res.ok) {
      throw new Error(`Browser worker CDP request failed (${res.status}): ${await res.text()}`);
    }
    return (await res.json()) as T;
  }

  private async sendCdp(wsUrl: string, method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const id = 1;
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`CDP command timed out: ${method}`));
      }, 15_000);

      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({ id, method, params }));
      });
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { id?: number; result?: Record<string, unknown>; error?: { message?: string } };
          if (msg.id === id) {
            clearTimeout(timer);
            ws.close();
            if (msg.error) reject(new Error(msg.error.message ?? `CDP error in ${method}`));
            else resolve(msg.result ?? {});
          }
        } catch {
          // ignore unrelated events
        }
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error(`Failed to connect to browser worker CDP socket at ${wsUrl}`));
      });
    });
  }

  async openTab(input: { tabId: string; url: string }): Promise<{ url: string; title: string }> {
    const target = await this.fetchJson<{ id: string; webSocketDebuggerUrl: string; url: string; title: string }>(
      `/json/new?${encodeURIComponent(input.url)}`,
      { method: 'PUT' },
    );
    this.pages.set(input.tabId, {
      targetId: target.id,
      wsUrl: target.webSocketDebuggerUrl,
      url: target.url || input.url,
      title: target.title || input.url,
    });
    return { url: target.url || input.url, title: target.title || input.url };
  }

  async navigate(
    tabId: string,
    input: { action: 'goto' | 'back' | 'forward' | 'reload'; url?: string },
  ): Promise<{ url: string; title: string }> {
    const page = this.pages.get(tabId);
    if (!page) throw new Error(`Unknown browser tab: ${tabId}`);
    if (input.action === 'goto' && input.url) {
      await this.sendCdp(page.wsUrl, 'Page.navigate', { url: input.url });
      page.url = input.url;
    } else if (input.action === 'reload') {
      await this.sendCdp(page.wsUrl, 'Page.reload');
    } else if (input.action === 'back') {
      await this.sendCdp(page.wsUrl, 'Runtime.evaluate', { expression: 'history.back()' });
    } else if (input.action === 'forward') {
      await this.sendCdp(page.wsUrl, 'Runtime.evaluate', { expression: 'history.forward()' });
    }
    const evalRes = await this.sendCdp(page.wsUrl, 'Runtime.evaluate', {
      expression: 'JSON.stringify({ url: location.href, title: document.title })',
      returnByValue: true,
    });
    const val = (evalRes.result as { value?: string } | undefined)?.value;
    if (val) {
      const parsed = JSON.parse(val) as { url?: string; title?: string };
      page.url = parsed.url || page.url;
      page.title = parsed.title || page.title;
    }
    return { url: page.url, title: page.title };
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

    const ax = await this.sendCdp(page.wsUrl, 'Accessibility.getFullAXTree', { depth: 6 });
    const rawNodes = (ax.nodes as Array<{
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

    const textEval = await this.sendCdp(page.wsUrl, 'Runtime.evaluate', {
      expression: 'JSON.stringify({ url: location.href, title: document.title, text: (document.body?.innerText || "").slice(0, 4000) })',
      returnByValue: true,
    });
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

    if (input.action === 'scroll') {
      await this.sendCdp(page.wsUrl, 'Runtime.evaluate', {
        expression: `window.scrollBy(0, ${Number(input.deltaY ?? 400)})`,
      });
      return { ok: true, url: page.url, title: page.title };
    }

    if (input.action === 'press' && input.key) {
      await this.sendCdp(page.wsUrl, 'Input.dispatchKeyEvent', { type: 'keyDown', key: input.key });
      await this.sendCdp(page.wsUrl, 'Input.dispatchKeyEvent', { type: 'keyUp', key: input.key });
      return { ok: true, url: page.url, title: page.title };
    }

    if (input.target?.backendNodeId) {
      const resolved = await this.sendCdp(page.wsUrl, 'DOM.resolveNode', {
        backendNodeId: input.target.backendNodeId,
      });
      const objectId = (resolved.object as { objectId?: string } | undefined)?.objectId;
      if (objectId) {
        if (input.action === 'click') {
          await this.sendCdp(page.wsUrl, 'Runtime.callFunctionOn', {
            objectId,
            functionDeclaration: 'function() { this.scrollIntoView({ block: "center" }); this.click(); }',
          });
        } else if (input.action === 'type') {
          await this.sendCdp(page.wsUrl, 'Runtime.callFunctionOn', {
            objectId,
            functionDeclaration: 'function(v) { this.focus(); this.value = v; this.dispatchEvent(new Event("input", { bubbles: true })); }',
            arguments: [{ value: input.text ?? '' }],
          });
        } else if (input.action === 'select') {
          await this.sendCdp(page.wsUrl, 'Runtime.callFunctionOn', {
            objectId,
            functionDeclaration: 'function(v) { this.value = v; this.dispatchEvent(new Event("change", { bubbles: true })); }',
            arguments: [{ value: input.value ?? '' }],
          });
        } else if (input.action === 'hover') {
          await this.sendCdp(page.wsUrl, 'Runtime.callFunctionOn', {
            objectId,
            functionDeclaration: 'function() { this.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); }',
          });
        }
      }
    }

    return { ok: true, url: page.url, title: page.title };
  }

  async screenshot(
    tabId: string,
    options?: { fullPage?: boolean },
  ): Promise<{ mimeType: 'image/png' | 'image/jpeg'; dataBase64: string }> {
    const page = this.pages.get(tabId);
    if (!page) throw new Error(`Unknown browser tab: ${tabId}`);
    const res = await this.sendCdp(page.wsUrl, 'Page.captureScreenshot', {
      format: 'jpeg',
      quality: 75,
      fromSurface: true,
      captureBeyondViewport: Boolean(options?.fullPage),
    });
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
      await this.sendCdp(page.wsUrl, 'Input.dispatchMouseEvent', {
        type: event.eventType,
        x: event.x,
        y: event.y,
        button: event.button ?? 'left',
        clickCount: event.eventType === 'mousePressed' ? 1 : 0,
      });
    } else if (event.type === 'key') {
      await this.sendCdp(page.wsUrl, 'Input.dispatchKeyEvent', {
        type: event.eventType,
        key: event.key,
        text: event.text,
      });
    } else if (event.type === 'scroll') {
      await this.sendCdp(page.wsUrl, 'Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: event.x,
        y: event.y,
        deltaX: event.deltaX,
        deltaY: event.deltaY,
      });
    }
  }

  async startScreencast(tabId: string, onFrame: (frame: BrowserScreencastFrame) => void): Promise<void> {
    const page = this.pages.get(tabId);
    if (!page || page.screencastTimer) return;
    page.screencastTimer = setInterval(async () => {
      try {
        const shot = await this.screenshot(tabId);
        onFrame({
          tabId,
          data: shot.dataBase64,
          mimeType: shot.mimeType,
          width: 1280,
          height: 800,
          timestamp: Date.now(),
        });
      } catch {
        // ignore transient frame capture errors
      }
    }, 500);
  }

  async stopScreencast(tabId: string): Promise<void> {
    const page = this.pages.get(tabId);
    if (page?.screencastTimer) {
      clearInterval(page.screencastTimer);
      page.screencastTimer = undefined;
    }
  }

  async closeTab(tabId: string): Promise<void> {
    await this.stopScreencast(tabId);
    const page = this.pages.get(tabId);
    if (!page) return;
    this.pages.delete(tabId);
    await fetch(`${this.cdpBaseUrl.replace(/\/$/, '')}/json/close/${encodeURIComponent(page.targetId)}`).catch(() => {});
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
  ariaRefs: Map<string, AriaRefTarget>;
  createdAt: number;
  lastActivityAt: number;
}

export interface BrowserManagerOptions {
  driver?: BrowserDriver;
  cdpBaseUrl?: string;
  novncBaseUrl?: string | null;
  profilesDir?: string;
  allowlistedHosts?: string[];
  idleTimeoutMs?: number;
  onBroadcast?: (event: string, data: unknown) => void;
}

export class BrowserManager {
  private driver: BrowserDriver;
  private novncBaseUrl: string | null;
  private profilesDir: string;
  private allowlistedHosts: string[];
  private idleTimeoutMs: number;
  private onBroadcast?: (event: string, data: unknown) => void;
  private tabs = new Map<string, ManagedBrowserTab>();
  private wsSubscribers = new Map<string, Set<BrowserWsSocket>>();
  private gcTimer?: ReturnType<typeof setInterval>;

  constructor(options: BrowserManagerOptions = {}) {
    const cdpBaseUrl = options.cdpBaseUrl ?? process.env.BROWSER_WORKER_CDP_URL ?? 'http://browser-worker:9222';
    this.driver = options.driver ?? new CdpBrowserDriver(cdpBaseUrl);
    this.novncBaseUrl = options.novncBaseUrl ?? process.env.BROWSER_WORKER_NOVNC_URL ?? null;
    this.profilesDir = options.profilesDir ?? process.env.BROWSER_PROFILES_DIR ?? path.join(process.cwd(), '.erneste-data', 'browser-profiles');
    this.allowlistedHosts =
      options.allowlistedHosts ??
      (process.env.BROWSER_ALLOWLIST_HOSTS ?? '')
        .split(',')
        .map((h) => h.trim())
        .filter(Boolean);
    this.idleTimeoutMs = options.idleTimeoutMs ?? 15 * 60 * 1000;
    this.onBroadcast = options.onBroadcast;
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
      novncUrl: this.novncBaseUrl,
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

  private resolveProfileDir(profileId: string | null): string | null {
    if (!profileId) return null;
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(profileId)) {
      throw new Error('Invalid browser profileId: use alphanumeric, underscore, or hyphen characters');
    }
    const dir = path.join(this.profilesDir, profileId);
    mkdirSync(dir, { recursive: true });
    return dir;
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
      throw new Error('No open browser tab for this session. Call browser_open first.');
    }
    return latest;
  }

  private assertAgentCanAct(tab: ManagedBrowserTab): void {
    if (tab.owner === 'user') {
      throw new Error(
        'Tab is currently controlled by the user. Wait for the user to click Hand Back before acting.',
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
    owner?: BrowserTabOwner;
  }): Promise<BrowserTabSummary> {
    const parsedUrl = validateBrowserUrl(input.url, this.allowlistedHosts);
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
    });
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
    if (!input.byUser) {
      this.assertAgentCanAct(tab);
    }
    let validatedUrl: string | undefined;
    if (input.action === 'goto') {
      if (!input.url) throw new Error('url is required when action is goto');
      validatedUrl = validateBrowserUrl(input.url, this.allowlistedHosts).href;
    }
    const nav = await this.driver.navigate(tab.tabId, { action: input.action, url: validatedUrl });
    tab.url = nav.url;
    tab.title = nav.title;
    tab.ariaRefs.clear(); // Invalidate ephemeral aria-refs on navigation
    tab.lastActivityAt = Date.now();
    this.emitTabState(tab);
    return this.toSummary(tab);
  }

  async snapshotTab(
    sessionId: string,
    tabId?: string,
    options?: { includeScreenshot?: boolean },
  ): Promise<BrowserSnapshotResult> {
    const tab = this.resolveTab(sessionId, tabId);
    // Agents are allowed to read (snapshot) even when the user owns the tab
    const snap = await this.driver.snapshot(tab.tabId, options);
    tab.url = snap.url;
    tab.title = snap.title;
    tab.ariaRefs.clear();
    for (const node of snap.nodes) {
      tab.ariaRefs.set(node.ref, node);
    }
    tab.lastActivityAt = Date.now();
    return {
      tabId: tab.tabId,
      url: tab.url,
      title: tab.title,
      owner: tab.owner,
      nodes: snap.nodes,
      textPreview: snap.textPreview,
      screenshotBase64: snap.screenshotBase64,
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
    this.emitTabState(tab);
    return { ok: res.ok, tabId: tab.tabId, url: tab.url, title: tab.title };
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

  requestHandoff(sessionId: string, tabId: string | undefined, reason: string): BrowserTabSummary {
    const tab = this.resolveTab(sessionId, tabId);
    tab.owner = 'unclaimed';
    tab.ariaRefs.clear();
    tab.handoffRequested = {
      reason: reason.trim() || 'Manual intervention requested',
      requestedAt: new Date().toISOString(),
    };
    tab.lastActivityAt = Date.now();
    this.onBroadcast?.('browser_handoff_requested', {
      sessionId: tab.sessionId,
      tabId: tab.tabId,
      url: tab.url,
      reason: tab.handoffRequested.reason,
    });
    this.emitTabState(tab);
    return this.toSummary(tab);
  }

  takeOver(tabId: string): BrowserTabSummary {
    const tab = this.tabs.get(tabId);
    if (!tab) throw new Error(`Browser tab not found: ${tabId}`);
    tab.owner = 'user';
    tab.handoffRequested = null;
    tab.ariaRefs.clear(); // Invalidate refs on handoff
    tab.lastActivityAt = Date.now();
    this.emitTabState(tab);
    return this.toSummary(tab);
  }

  handBack(tabId: string): BrowserTabSummary {
    const tab = this.tabs.get(tabId);
    if (!tab) throw new Error(`Browser tab not found: ${tabId}`);
    tab.owner = 'agent';
    tab.handoffRequested = null;
    tab.ariaRefs.clear(); // Invalidate refs on handoff
    tab.lastActivityAt = Date.now();
    this.emitTabState(tab);
    return this.toSummary(tab);
  }

  setViewerMode(tabId: string, mode: BrowserViewerMode): BrowserTabSummary {
    const tab = this.tabs.get(tabId);
    if (!tab) throw new Error(`Browser tab not found: ${tabId}`);
    tab.viewerMode = mode;
    tab.lastActivityAt = Date.now();
    this.emitTabState(tab);
    return this.toSummary(tab);
  }

  async closeTab(tabId: string): Promise<{ closed: boolean; tabId: string }> {
    const tab = this.tabs.get(tabId);
    if (!tab) return { closed: false, tabId };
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
    if (msg.type === 'mouse' || msg.type === 'key' || msg.type === 'scroll') {
      const tab = tabId ? this.tabs.get(tabId) : this.resolveTab(sessionId);
      if (!tab || tab.owner !== 'user') return; // Only forward user input when user owns the tab
      await this.driver.dispatchUserInput?.(tab.tabId, msg as Parameters<NonNullable<BrowserDriver['dispatchUserInput']>>[1]);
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
              includeScreenshot: Boolean(args.includeScreenshot),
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
            });
          case 'browser_screenshot':
            return this.screenshotTab(ctx.sessionId, tabId, {
              fullPage: Boolean(args.fullPage),
            });
          case 'browser_request_handoff':
            return this.requestHandoff(ctx.sessionId, tabId, String(args.reason ?? 'User action required'));
          case 'browser_close': {
            const tab = this.resolveTab(ctx.sessionId, tabId);
            return this.closeTab(tab.tabId);
          }
        }
      },
    };
  }
}
