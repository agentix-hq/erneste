/**
 * Pure client-side Demo Mode for Erneste Web UI.
 * When active (`?demo=1` or `localStorage.getItem('erneste:demo') === '1'`),
 * all `/api/*` requests are served in-memory with zero backend network calls.
 */

const DEMO_STORAGE_KEY = 'erneste:demo';

export function isDemoMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('demo') === '1') return true;
    if (params.get('demo') === '0') return false;
    return window.localStorage.getItem(DEMO_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function enableDemoMode(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DEMO_STORAGE_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

export function disableDemoMode(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DEMO_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

interface DemoSession {
  id: string;
  agentProfileId: string;
  title: string;
  harness: string;
  model: string;
  contextTier: string;
  contextTierOverride: string | null;
  thinkingLevel: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

interface DemoMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  thinkingText?: string | null;
  toolCallsJson?: string | null;
  createdAt: string;
}

const nowIso = new Date().toISOString();

const demoAgents = [
  {
    id: 'agent-assistant',
    name: 'Erneste',
    description: 'General-purpose local assistant.',
    hatColor: '#d9622b',
    hatGlyph: 'sparkles',
    defaultHarness: 'antigravity',
    defaultModel: 'gemini-3-flash',
    contextTier: 'standard',
    instructions: 'Be helpful, concise, and clear.',
    pinned: true,
    updatedAt: nowIso,
  },
  {
    id: 'agent-research',
    name: 'Researcher',
    description: 'Deep web and codebase research assistant.',
    hatColor: '#2ea043',
    hatGlyph: 'search',
    defaultHarness: 'antigravity',
    defaultModel: 'gemini-3-pro',
    contextTier: 'standard',
    instructions: 'Provide thorough, well-cited answers.',
    pinned: true,
    updatedAt: nowIso,
  },
];

const demoSessions: DemoSession[] = [
  {
    id: 'demo-session-1',
    agentProfileId: 'agent-assistant',
    title: 'Welcome to Erneste Demo',
    harness: 'antigravity',
    model: 'gemini-3-flash',
    contextTier: 'standard',
    contextTierOverride: null,
    thinkingLevel: 'medium',
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  },
];

const demoMessages: Record<string, DemoMessage[]> = {
  'demo-session-1': [
    {
      id: 'demo-msg-1',
      sessionId: 'demo-session-1',
      role: 'user',
      content: 'What can I explore in Demo Mode?',
      createdAt: nowIso,
    },
    {
      id: 'demo-msg-2',
      sessionId: 'demo-session-1',
      role: 'assistant',
      content: [
        'Welcome to **Erneste Demo Mode** — running completely in your browser with no backend required.',
        '',
        '### Things you can try',
        '- **Browse sessions & agents** from the sidebar.',
        '- **Send messages** in the composer below to see streaming replies.',
        '- **Use message actions** like Copy, Regenerate, Fork, and Read aloud.',
        '- **Open Settings** to explore themes, context tiers, and harness configuration.',
      ].join('\n'),
      createdAt: nowIso,
    },
  ],
};

const demoSandboxes = [
  {
    harness: 'antigravity',
    kind: 'antigravity',
    name: 'Antigravity',
    connectionId: 'antigravity',
    displayName: 'Antigravity',
    status: 'running',
    added: true,
    authenticated: true,
    authStatus: 'Demo Mode (offline)',
    defaultContextTier: 'standard',
    modelContextTiers: { 'gemini-3-flash': 'compact' },
    models: [
      { id: 'gemini-3-flash', name: 'Gemini 3 Flash' },
      { id: 'gemini-3-pro', name: 'Gemini 3 Pro' },
      { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6' },
    ],
  },
  {
    harness: 'codex',
    kind: 'codex',
    name: 'Codex',
    connectionId: 'codex',
    displayName: 'Codex',
    status: 'running',
    added: true,
    authenticated: true,
    authStatus: 'Demo Mode (offline)',
    defaultContextTier: 'standard',
    modelContextTiers: {},
    models: [
      { id: 'gpt-5.4-mini', name: 'GPT-5.4 Mini' },
      { id: 'o4-mini', name: 'o4-mini' },
    ],
  },
];

const demoRouters: Array<Record<string, unknown>> = [
  {
    id: 'demo-router-1',
    name: 'Default Smart Router',
    description: 'Routes incoming prompts to the best specialized agent.',
    instructions: 'Prefer Researcher for web lookups and Erneste for general tasks.',
    engineType: 'harness',
    harness: 'codex',
    model: 'gpt-5.4-mini',
    directProviderId: null,
    whitelistAgentIds: ['agent-assistant', 'agent-research'],
    blacklistAgentIds: [],
    fallbackAgentId: 'agent-assistant',
    enabled: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  },
];

const demoDirectProviders = [
  {
    id: 'demo-direct-1',
    name: 'Local Ollama',
    kind: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    models: ['qwen3-14b', 'llama3.2'],
    enabled: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  },
];

const demoRemoteMcps = [
  {
    id: 'demo-mcp-github',
    name: 'GitHub',
    url: 'https://mcp.github.example/sse',
    transport: 'sse',
    enabled: true,
    status: 'connected',
    tools: [
      { name: 'list_issues', description: 'List repository issues' },
      { name: 'create_issue', description: 'Create a new issue' },
      { name: 'get_pull_request', description: 'Get pull request details' },
      { name: 'merge_pull_request', description: 'Merge a pull request' },
    ],
  },
];

const demoPlugins = [
  {
    id: 'web-search',
    name: 'Web Search',
    enabled: true,
    description: 'Search the web and fetch page contents.',
    tools: ['search', 'fetch_page'],
  },
];

const demoSkills = [
  {
    id: 'demo-skill-1',
    slug: 'code-review',
    name: 'Code Review',
    description: 'Structured review checklist for pull requests.',
    minContextTier: 'standard',
    enabled: true,
    content: '# Code Review\nCheck correctness, tests, and edge cases.',
  },
];

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const nativeFetch = globalThis.fetch.bind(globalThis);

export function installDemoFetchInterceptor(): void {
  if (typeof window === 'undefined') return;
  if ((window as unknown as { __ernesteDemoFetchInstalled?: boolean }).__ernesteDemoFetchInstalled) {
    return;
  }
  (window as unknown as { __ernesteDemoFetchInstalled?: boolean }).__ernesteDemoFetchInstalled = true;
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (!isDemoMode()) return nativeFetch(input, init);
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (rawUrl.startsWith('/api/') || rawUrl.includes('/api/')) {
      return demoFetch(input, init);
    }
    return nativeFetch(input, init);
  }) as typeof window.fetch;
}

export async function demoFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  if (!isDemoMode()) {
    return nativeFetch(input, init);
  }

  const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const url = new URL(rawUrl, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
  const pathname = url.pathname;
  const method = (init?.method ?? 'GET').toUpperCase();

  if (pathname === '/api/onboarding/status') {
    return jsonResponse({
      hasOwner: true,
      signedIn: true,
      completed: true,
      needsOnboarding: false,
      hasUsers: true,
    });
  }
  if (pathname === '/api/auth/get-session') {
    return jsonResponse({
      user: { id: 'demo-user', name: 'Demo User', email: 'demo@erneste.local' },
      session: { id: 'demo-session' },
    });
  }
  if (pathname === '/api/agents') {
    return jsonResponse({ agents: demoAgents });
  }
  if (pathname === '/api/sandboxes') {
    return jsonResponse({ sandboxes: demoSandboxes });
  }
  if (pathname === '/api/sessions' && method === 'GET') {
    return jsonResponse({ sessions: demoSessions });
  }
  if (pathname === '/api/sessions' && method === 'POST') {
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    const id = `demo-session-${Date.now()}`;
    const created: DemoSession = {
      id,
      agentProfileId: String(body.agentProfileId ?? 'agent-assistant'),
      title: String(body.title ?? 'New Demo Session'),
      harness: String(body.harness ?? 'antigravity'),
      model: String(body.model ?? 'gemini-3-flash'),
      contextTier: 'standard',
      contextTierOverride: null,
      thinkingLevel: 'medium',
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    demoSessions.unshift(created);
    demoMessages[id] = [];
    return jsonResponse({ session: created }, 201);
  }

  const singleSessionMatch = pathname.match(/^\/api\/sessions\/([^/]+)$/);
  if (singleSessionMatch && method === 'GET') {
    const sid = decodeURIComponent(singleSessionMatch[1]);
    const session = demoSessions.find((s) => s.id === sid) ?? demoSessions[0];
    return jsonResponse({ session, messages: demoMessages[sid] ?? [] });
  }

  const msgMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/messages$/);
  if (msgMatch) {
    const sid = decodeURIComponent(msgMatch[1]);
    if (method === 'GET') {
      return jsonResponse({ messages: demoMessages[sid] ?? [] });
    }
    if (method === 'POST') {
      const body = init?.body ? (JSON.parse(String(init.body)) as { content?: string }) : {};
      const userContent = String(body.content ?? '');
      const userMsg: DemoMessage = {
        id: `demo-msg-${Date.now()}-u`,
        sessionId: sid,
        role: 'user',
        content: userContent,
        createdAt: new Date().toISOString(),
      };
      const replyText = `*(Demo Mode — no backend)* You said: "${userContent}".`;
      const assistantMsg: DemoMessage = {
        id: `demo-msg-${Date.now()}-a`,
        sessionId: sid,
        role: 'assistant',
        content: replyText,
        createdAt: new Date().toISOString(),
      };
      (demoMessages[sid] ??= []).push(userMsg, assistantMsg);
      const sse = [
        `data: ${JSON.stringify({ type: 'delta', text: replyText })}\n\n`,
        `data: ${JSON.stringify({ type: 'done', message: assistantMsg })}\n\n`,
      ].join('');
      return new Response(sse, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      });
    }
  }

  const usageMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/usage$/);
  if (usageMatch) {
    return jsonResponse({
      totals: { inputTokens: 1240, outputTokens: 320, cacheReadTokens: 0, cacheWriteTokens: 0 },
      records: [],
      runs: [],
    });
  }

  if (pathname.match(/^\/api\/sessions\/([^/]+)\/files$/)) {
    return jsonResponse({ files: [] });
  }
  if (pathname === '/api/voice/settings') {
    return jsonResponse({ enabled: true, voice: '', rate: 1, pitch: 1, autoRead: false });
  }

  if (pathname === '/api/settings/theme') {
    return jsonResponse({ scheme: 'Dark', theme: 'erneste' });
  }
  if (pathname === '/api/system/version' || pathname === '/api/system/check-update') {
    return jsonResponse({
      currentVersion: '0.1.0',
      gitSha: 'demo123',
      channel: 'dev',
      latestVersion: '0.2.0-dev',
      updateAvailable: true,
      releaseNotes: '## What’s New in v0.2.0-dev\n- Named, forkable per-agent **Tool Policies**\n- Composer Tool Policy switcher\n- In-app update support & changelog viewer',
      releaseUrl: 'https://github.com/agentix-hq/erneste/releases/tag/v0.2.0-dev',
      publishedAt: new Date().toISOString(),
      canSelfUpdate: false,
      checkedAt: new Date().toISOString(),
    });
  }
  if (pathname.match(/^\/api\/agents\/[^/]+\/tool-policies$/)) {
    return jsonResponse({
      policies: [
        {
          id: 'demo-policy-1',
          agentProfileId: 'demo-agent',
          name: 'Read-Only Safe',
          icon: 'Shield',
          parentPolicyId: null,
          fallbackAction: 'allow',
          isDefault: true,
          rules: [
            { id: 'dpr-1', policyId: 'demo-policy-1', toolPattern: 'Web Search.*', actionOverride: null },
            { id: 'dpr-2', policyId: 'demo-policy-1', toolPattern: 'GitHub.list_issues', actionOverride: null },
          ],
        },
        {
          id: 'demo-policy-2',
          agentProfileId: 'demo-agent',
          name: 'GitHub Contributor',
          icon: 'GitBranch',
          parentPolicyId: 'demo-policy-1',
          fallbackAction: 'ask',
          isDefault: false,
          rules: [
            { id: 'dpr-3', policyId: 'demo-policy-2', toolPattern: 'GitHub.create_issue', actionOverride: null },
            { id: 'dpr-4', policyId: 'demo-policy-2', toolPattern: 'GitHub.merge_pull_request', actionOverride: 'deny' },
          ],
        },
      ],
    });
  }
  if (pathname === '/api/tools/catalog') {
    return jsonResponse({
      sources: [
        {
          id: 'github',
          name: 'GitHub',
          kind: 'MCP',
          wildcard: 'GitHub.*',
          tools: ['GitHub.list_issues', 'GitHub.create_issue', 'GitHub.get_pull_request', 'GitHub.merge_pull_request'],
        },
        {
          id: 'erneste-meta',
          name: 'Erneste Meta',
          kind: 'builtin',
          wildcard: 'erneste-meta.*',
          tools: [
            'erneste-meta.list_profiles',
            'erneste-meta.upsert_profile',
            'erneste-meta.list_tools',
            'erneste-meta.manage_tools',
            'erneste-meta.list_connectors',
            'erneste-meta.list_permissions',
            'erneste-meta.manage_permissions',
          ],
        },
        {
          id: 'web-search',
          name: 'Web Search',
          kind: 'Plugin',
          wildcard: 'Web Search.*',
          tools: ['Web Search.search', 'Web Search.fetch_page'],
        },
      ],
    });
  }
  if (pathname === '/api/projects') return jsonResponse({ projects: [] });
  if (pathname === '/api/routers') {
    if (method === 'POST') {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      const created = {
        id: `demo-router-${Date.now()}`,
        name: String(body.name ?? 'New Router'),
        description: String(body.description ?? ''),
        instructions: String(body.instructions ?? ''),
        engineType: String(body.engineType ?? 'harness'),
        harness: String(body.harness ?? 'codex'),
        model: String(body.model ?? 'gpt-5.4-mini'),
        directProviderId: (body.directProviderId as string | null) ?? null,
        whitelistAgentIds: (body.whitelistAgentIds as string[]) ?? [],
        blacklistAgentIds: (body.blacklistAgentIds as string[]) ?? [],
        fallbackAgentId: (body.fallbackAgentId as string | null) ?? null,
        enabled: body.enabled !== false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      demoRouters.push(created);
      return jsonResponse({ router: created }, 201);
    }
    return jsonResponse({ routers: demoRouters });
  }
  const routerMatch = pathname.match(/^\/api\/routers\/([^/]+)$/);
  if (routerMatch) {
    const rid = decodeURIComponent(routerMatch[1]);
    if (method === 'PATCH' || method === 'PUT') {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      const idx = demoRouters.findIndex((r) => r.id === rid);
      if (idx >= 0) {
        demoRouters[idx] = { ...demoRouters[idx], ...body, updatedAt: new Date().toISOString() } as (typeof demoRouters)[number];
        return jsonResponse({ router: demoRouters[idx] });
      }
    }
    if (method === 'DELETE') {
      const idx = demoRouters.findIndex((r) => r.id === rid);
      if (idx >= 0) demoRouters.splice(idx, 1);
      return jsonResponse({ ok: true });
    }
  }
  if (pathname.match(/^\/api\/routers\/[^/]+\/presets$/)) {
    return jsonResponse({ presets: [] });
  }
  if (pathname === '/api/direct-api') return jsonResponse({ providers: demoDirectProviders });
  if (pathname === '/api/session-filters') return jsonResponse({ presets: [] });
  if (pathname === '/api/notifications') return jsonResponse({ notifications: [] });
  if (pathname === '/api/bots') return jsonResponse({ bots: [] });
  if (pathname === '/api/skills') return jsonResponse(demoSkills);
  if (pathname.match(/^\/api\/agents\/[^/]+\/skills$/)) return jsonResponse([]);
  if (pathname === '/api/skill-sources') return jsonResponse([]);
  if (pathname === '/api/remote-mcps' || pathname === '/api/tools/remote-mcps') {
    return jsonResponse({ remoteMcps: demoRemoteMcps, mcps: demoRemoteMcps });
  }
  if (pathname === '/api/plugins' || pathname === '/api/tools/plugins') {
    return jsonResponse({ plugins: demoPlugins, available: [] });
  }
  if (pathname === '/api/approvals') return jsonResponse({ approvals: [] });
  if (
    pathname === '/api/settings/tokens' ||
    pathname === '/api/bearer-tokens' ||
    pathname === '/api/auth/bearer-tokens'
  ) {
    return jsonResponse({ tokens: [] });
  }
  if (pathname === '/api/tools/web-search') {
    return jsonResponse({ providers: [] });
  }
  if (pathname === '/api/audit-logs') {
    return jsonResponse({ logs: [] });
  }
  if (pathname === '/api/plugin-registries' || pathname === '/api/tools/registries') {
    return jsonResponse({ registries: [] });
  }
  if (pathname === '/api/plugin-trust/keys') {
    return jsonResponse({ keys: [] });
  }
  if (pathname === '/api/plugin-trust/approvals') {
    return jsonResponse({ approvals: [] });
  }
  if (pathname === '/api/tools/proxies') {
    return jsonResponse({ proxies: [], groups: [] });
  }
  if (pathname === '/api/connectors') {
    return jsonResponse({ connectors: [] });
  }
  if (pathname === '/api/settings/title-generation') {
    return jsonResponse({
      primary: 'harness-default',
      fallback: '',
    });
  }

  return jsonResponse({ ok: true });
}
