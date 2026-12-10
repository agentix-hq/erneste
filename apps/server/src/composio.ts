import { eq } from 'drizzle-orm';
import type { ConnectorToolTransport } from '@erneste/mcp-gateway';
import type { ErnesteDb } from './db';
import { appSettings, user } from './db/schema';

const setting = 'composio_apps';
const toolkitSlug = /^[a-zA-Z0-9_-]{1,128}$/;
const actionSlug = /^[a-zA-Z0-9_-]{1,200}$/;
type SelectedAction = { slug: string; version: string; name: string; inputSchema: Record<string, unknown> };
type Connection = {
  owner: string; toolkit: string; label: string; account?: string;
  state: 'pending' | 'connected'; actions: SelectedAction[];
};
type ProviderToolkit = {
  slug: string; name: string; no_auth?: boolean; is_local_toolkit?: boolean;
  composio_managed_auth_schemes?: string[];
};
type ProviderAction = {
  slug: string; name?: string; version?: string; toolkit?: { slug: string };
  input_parameters?: Record<string, unknown>; no_auth?: boolean;
};
type Page<T> = { items: T[]; next_cursor?: string | null };
const nameFor = (app: string, action: string) => `composio.${app.toLowerCase()}.${action.toLowerCase()}`;

function signInUrl(raw: string): string {
  const url = new URL(raw);
  if (!['https://connect.composio.dev', 'https://app.composio.dev'].includes(url.origin)
      || url.username || url.password || !url.pathname.startsWith('/link/')) {
    throw new Error('Unexpected Composio sign-in URL');
  }
  return url.href;
}

function schemaFor(input: Record<string, unknown> = {}): Record<string, unknown> {
  if (input.type === 'object' && input.properties) return input;
  // Some API versions return a map of parameter descriptors instead.
  const entries = Object.entries(input).flatMap(([key, value]) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    const { required, ...schema } = value as Record<string, unknown>;
    return [{ key, schema, required: required === true }];
  });
  return { type: 'object', properties: Object.fromEntries(entries.map(e => [e.key, e.schema])),
    required: entries.filter(e => e.required).map(e => e.key) };
}

export function createComposioApps(db: ErnesteDb, fetcher: typeof fetch = fetch) {
  function owner() {
    if (process.env.ERNESTE_ALLOW_MULTI_USER === '1') return undefined;
    const users = db.select({ id: user.id }).from(user).limit(2).all();
    return users.length === 1 ? users[0]?.id : undefined;
  }
  const enabled = (id?: string) => Boolean(id && id === owner() && process.env.COMPOSIO_API_KEY?.trim());
  function list(id?: string): Connection[] {
    if (!enabled(id)) return [];
    try {
      const row = db.select().from(appSettings).where(eq(appSettings.key, setting)).get();
      const data: unknown = JSON.parse(row?.value ?? '[]');
      return Array.isArray(data) ? data.filter(c => c.owner === id && toolkitSlug.test(c.toolkit) && Array.isArray(c.actions)) : [];
    } catch { return []; }
  }
  function save(id: string, data: Connection[]) {
    if (!enabled(id)) throw new Error('Composio is not configured');
    const value = JSON.stringify(data);
    const updatedAt = new Date().toISOString();
    db.insert(appSettings).values({ key: setting, value, updatedAt })
      .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt } }).run();
  }
  function upsert(c: Connection) { save(c.owner, [...list(c.owner).filter(x => x.toolkit !== c.toolkit), c]); }
  function find(id: string | undefined, slug: string) { return list(id).find(c => c.toolkit === slug); }
  async function request<T>(id: string, path: string, data?: object): Promise<T> {
    if (!enabled(id)) throw new Error('Composio is not configured');
    const version = path.startsWith('/tools/execute/') ? 'v3.1' : 'v3';
    const response = await fetcher('https://backend.composio.dev/api/' + version + path, {
      method: data ? 'POST' : 'GET',
      headers: { 'x-api-key': process.env.COMPOSIO_API_KEY!.trim(), ...(data ? { 'content-type': 'application/json' } : {}) },
      ...(data ? { body: JSON.stringify(data) } : {}),
      redirect: 'error', signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error('Composio request failed (' + response.status + ')');
    return await response.json() as T;
  }
  function query(params: Record<string, string>) {
    return '?' + new URLSearchParams(Object.entries(params).filter(([, value]) => value !== '')).toString();
  }
  async function isActive(c: Connection) {
    if (!c.account) return c.state === 'connected';
    const found = await request<{ id: string; user_id: string; status: string; is_disabled?: boolean; toolkit?: { slug: string } }>(
      c.owner, '/connected_accounts/' + encodeURIComponent(c.account));
    return found.id === c.account && found.user_id === c.owner && found.toolkit?.slug === c.toolkit
      && found.status === 'ACTIVE' && found.is_disabled !== true;
  }
  function status(id?: string) {
    return { configured: enabled(id), apps: list(id).map(c => ({
      slug: c.toolkit, label: c.label, state: c.state,
      actions: c.actions.map(a => ({ slug: a.slug, name: a.name, toolName: nameFor(c.toolkit, a.slug) })),
    })) };
  }
  function sources() {
    return list(owner()).filter(c => c.state === 'connected').flatMap(c => c.actions.map(a => ({ c, a })));
  }
  const transport: ConnectorToolTransport = {
    tools: () => sources().map(({ c, a }) => ({
      name: nameFor(c.toolkit, a.slug), description: a.name + ' via Composio (' + c.label + ').', inputSchema: a.inputSchema,
    })),
    async execute(name, args) {
      const entry = sources().find(({ c, a }) => nameFor(c.toolkit, a.slug) === name);
      if (!entry || !(await isActive(entry.c))) throw new Error('Composio tool unavailable');
      const { c, a } = entry;
      const stillEnabled = () => sources().some(x => x.c.owner === c.owner && x.c.account === c.account
        && x.c.toolkit === c.toolkit && x.a.slug === a.slug && x.a.version === a.version);
      if (!stillEnabled()) throw new Error('Composio tool unavailable');
      const result = await request<{ successful: boolean; data: unknown }>(c.owner,
        '/tools/execute/' + encodeURIComponent(a.slug), {
          user_id: c.owner, ...(c.account ? { connected_account_id: c.account } : {}), version: a.version, arguments: args,
        });
      if (!result.successful || !stillEnabled()) throw new Error('Composio tool request failed');
      return result.data;
    },
  };
  const busy = new Set<string>();
  async function mutate<T>(slug: string, action: () => Promise<T>) {
    if (!toolkitSlug.test(slug) || busy.has(slug)) throw new Error('Invalid or busy app');
    busy.add(slug);
    try { return await action(); } finally { busy.delete(slug); }
  }
  return {
    transport, status,
    async catalog(id: string, search: string, cursor: string) {
      const page = await request<Page<ProviderToolkit>>(id, '/toolkits' + query({ search, cursor, user_id: id, limit: '30' }));
      return { nextCursor: page.next_cursor ?? null, items: page.items.filter(t => toolkitSlug.test(t.slug)).map(t => ({
        slug: t.slug, name: t.name, noAuth: Boolean(t.no_auth), local: Boolean(t.is_local_toolkit),
        managed: Boolean(t.composio_managed_auth_schemes?.length),
      })) };
    },
    connect: (id: string, slug: string, authConfig?: string) => mutate(slug, async () => {
      if (find(id, slug)?.state === 'connected') throw new Error('App already connected');
      const t = await request<ProviderToolkit>(id, '/toolkits/' + encodeURIComponent(slug));
      if (t.slug !== slug || t.is_local_toolkit) throw new Error('App cannot run on the hosted connector');
      const c: Connection = { owner: id, toolkit: slug, label: t.name, state: 'pending', actions: [] };
      const catalog = t.no_auth === undefined && !t.composio_managed_auth_schemes?.length
        ? await request<Page<ProviderToolkit>>(id, '/toolkits' + query({ search: slug, user_id: id, limit: '100' }))
        : undefined;
      if (t.no_auth || catalog?.items.some(app => app.slug === slug && app.no_auth)) { upsert({ ...c, state: 'connected' }); return { url: null }; }
      if (!authConfig && !t.composio_managed_auth_schemes?.length) throw new Error('This toolkit needs an auth config ID');
      const session = await request<{ session_id: string }>(id, '/tool_router/session', {
        user_id: id, toolkits: { enable: [slug] }, instant: false,
        ...(authConfig ? { auth_configs: { [slug]: authConfig } } : {}),
      });
      if (!session.session_id) throw new Error('Missing Composio session');
      const link = await request<{ connected_account_id: string; redirect_url: string }>(
        id, '/tool_router/session/' + encodeURIComponent(session.session_id) + '/link', { toolkit: slug });
      const url = signInUrl(link.redirect_url);
      if (!link.connected_account_id) throw new Error('Missing Composio account');
      upsert({ ...c, account: link.connected_account_id });
      return { url };
    }),
    verify: (id: string, slug: string) => mutate(slug, async () => {
      const c = find(id, slug);
      if (c) upsert({ ...c, state: await isActive(c) ? 'connected' : 'pending' });
      return status(id);
    }),
    disconnect: (id: string, slug: string) => mutate(slug, async () => {
      save(id, list(id).filter(c => c.toolkit !== slug));
      return status(id);
    }),
    async actions(id: string, slug: string, cursor: string, search: string) {
      if (!toolkitSlug.test(slug) || find(id, slug)?.state !== 'connected') throw new Error('App is not connected');
      const page = await request<Page<ProviderAction>>(id, '/tools' + query({ toolkit_slug: slug, cursor,
        query: search, user_id: id, limit: '30' }));
      return { nextCursor: page.next_cursor ?? null, items: page.items.filter(a =>
        a.toolkit?.slug === slug && actionSlug.test(a.slug)
          && (find(id, slug)?.account || a.no_auth === true)).map(a => ({ slug: a.slug, name: a.name ?? a.slug })) };
    },
    select: (id: string, slug: string, action: string, selected: boolean) => mutate(slug, async () => {
      const c = find(id, slug);
      if (!c || c.state !== 'connected' || !actionSlug.test(action)) throw new Error('Invalid tool selection');
      const actions = c.actions.filter(a => a.slug !== action);
      if (selected) {
        const a = await request<ProviderAction>(id, '/tools/' + encodeURIComponent(action));
        if (a.toolkit?.slug !== slug || a.slug !== action || !a.version || (!c.account && a.no_auth !== true)) throw new Error('Action does not belong to this app');
        actions.push({ slug: a.slug, name: a.name ?? a.slug, version: a.version, inputSchema: schemaFor(a.input_parameters) });
      }
      upsert({ ...c, actions });
      return status(id);
    }),
  };
}
