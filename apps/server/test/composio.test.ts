import { afterEach, beforeEach, expect, test } from 'bun:test';
import { ApprovalManager, McpGateway, WebSearchRouter } from '@erneste/mcp-gateway';
import { createApp } from '../src/app';
import { createComposioApps } from '../src/composio';
import { createDb } from '../src/db';
import { user } from '../src/db/schema';

const originalKey = process.env.COMPOSIO_API_KEY;
const originalMode = process.env.ERNESTE_ALLOW_MULTI_USER;
beforeEach(() => {
  process.env.COMPOSIO_API_KEY = 'test-key';
  delete process.env.ERNESTE_ALLOW_MULTI_USER;
});
afterEach(() => {
  if (originalKey === undefined) delete process.env.COMPOSIO_API_KEY;
  else process.env.COMPOSIO_API_KEY = originalKey;
  if (originalMode === undefined) delete process.env.ERNESTE_ALLOW_MULTI_USER;
  else process.env.ERNESTE_ALLOW_MULTI_USER = originalMode;
});

test('catalog, hosted OAuth, custom auth, no-auth, profile permissions and disconnect', async () => {
  const db = createDb(':memory:');
  db.insert(user).values({
    id: 'owner', email: 'owner@example.test', name: 'Owner', createdAt: new Date(), updatedAt: new Date(),
  }).run();
  const calendar = { slug: 'googlecalendar', name: 'Google Calendar', composio_managed_auth_schemes: ['oauth2'] };
  const weather = { slug: 'weather', name: 'Weather', no_auth: true };
  const crm = { slug: 'crm', name: 'CRM', no_auth: false };
  const action = { slug: 'GOOGLECALENDAR_LIST_EVENTS', name: 'List events', version: '20260101_00',
    toolkit: { slug: calendar.slug }, input_parameters: { calendar_id: { type: 'string', required: true } } };
  let providerOwner = 'someone-else';
  const executions: unknown[] = [];
  const sessions: unknown[] = [];
  const fakeFetch = (async (input, init) => {
    const url = new URL(String(input));
    expect(url.origin).toBe('https://backend.composio.dev');
    expect(new Headers(init?.headers).get('x-api-key')).toBe('test-key');
    expect(init?.redirect).toBe('error');
    if (url.pathname === '/api/v3/toolkits') {
      expect(url.searchParams.get('user_id')).toBe('owner');
      return Response.json(url.searchParams.has('cursor') ? { items: [weather, crm] }
        : { items: [calendar], next_cursor: 'cursor-page-two' });
    }
    const toolkit = [calendar, weather, crm].find(t => url.pathname === '/api/v3/toolkits/' + t.slug);
    if (toolkit) return Response.json(toolkit);
    if (url.pathname === '/api/v3/tool_router/session') {
      sessions.push(JSON.parse(String(init?.body)));
      return Response.json({ session_id: 'trs_test' });
    }
    if (url.pathname === '/api/v3/tool_router/session/trs_test/link') {
      const { toolkit } = JSON.parse(String(init?.body));
      return Response.json({ connected_account_id: 'ca_' + toolkit, redirect_url: 'https://connect.composio.dev/link/abc' });
    }
    if (url.pathname === '/api/v3/connected_accounts/ca_googlecalendar') {
      return Response.json({ id: 'ca_googlecalendar', user_id: providerOwner, toolkit: { slug: calendar.slug }, status: 'ACTIVE' });
    }
    if (url.pathname === '/api/v3/tools') {
      expect(url.searchParams.get('toolkit_slug')).toBe(calendar.slug);
      return Response.json({ items: [action], next_cursor: null });
    }
    if (url.pathname === '/api/v3/tools/GOOGLECALENDAR_LIST_EVENTS') return Response.json(action);
    if (url.pathname === '/api/v3.1/tools/execute/GOOGLECALENDAR_LIST_EVENTS') {
      executions.push(JSON.parse(String(init?.body)));
      return Response.json({ successful: true, data: { items: [] } });
    }
    throw new Error('Unexpected mocked endpoint');
  }) as typeof fetch;
  const gatewayApps = createComposioApps(db, fakeFetch);
  expect(gatewayApps.status('another-user').configured).toBe(false);
  await expect(gatewayApps.catalog('another-user', '', '')).rejects.toThrow();
  const page = await gatewayApps.catalog('owner', '', '');
  expect(page.items.map(t => t.slug)).toEqual([calendar.slug]);
  expect((await gatewayApps.catalog('owner', '', page.nextCursor!)).items.map(t => t.slug)).toEqual(['weather', 'crm']);

  expect(await gatewayApps.connect('owner', 'weather')).toEqual({ url: null });
  await expect(gatewayApps.connect('owner', 'crm')).rejects.toThrow('auth config ID');
  await gatewayApps.connect('owner', 'crm', 'ac_custom');
  expect(sessions[0]).toMatchObject({ auth_configs: { crm: 'ac_custom' }, instant: false });
  expect(await gatewayApps.connect('owner', calendar.slug)).toEqual({ url: 'https://connect.composio.dev/link/abc' });
  const calendarState = (s: ReturnType<typeof gatewayApps.status>) => s.apps.find(a => a.slug === calendar.slug)?.state;
  expect(calendarState(await gatewayApps.verify('owner', calendar.slug))).toBe('pending');
  providerOwner = 'owner';
  expect(calendarState(await gatewayApps.verify('owner', calendar.slug))).toBe('connected');
  expect(await gatewayApps.transport.tools()).toEqual([]);
  expect((await gatewayApps.actions('owner', calendar.slug, '', '')).items).toEqual([{ slug: action.slug, name: action.name }]);
  await expect(gatewayApps.select('owner', 'weather', action.slug, true)).rejects.toThrow('Action does not belong');
  await gatewayApps.select('owner', calendar.slug, action.slug, true);

  const gateway = new McpGateway([gatewayApps.transport], new ApprovalManager(), new WebSearchRouter([]));
  const toolName = 'composio.googlecalendar.googlecalendar_list_events';
  const denied = { profileId: 'default', sessionId: 'test', tier: 'standard' as const, policy: { rules: [] } };
  const allowed = { ...denied, policy: { rules: [{ pattern: toolName, decision: 'allow' as const }] } };
  expect(await gateway.search_tools(denied)).toEqual([]);
  await expect(gateway.execute(denied, toolName, {})).rejects.toThrow('Permission denied');
  expect((await gateway.search_tools(allowed))[0]?.inputSchema).toMatchObject({ required: ['calendar_id'] });
  expect(await gateway.execute(allowed, toolName, { calendar_id: 'primary' })).toEqual({ items: [] });
  expect(executions).toEqual([{ user_id: 'owner', connected_account_id: 'ca_googlecalendar',
    arguments: { calendar_id: 'primary' }, version: '20260101_00' }]);
  process.env.ERNESTE_ALLOW_MULTI_USER = '1';
  expect(await gateway.search_tools(allowed)).toEqual([]);
  delete process.env.ERNESTE_ALLOW_MULTI_USER;
  await gatewayApps.disconnect('owner', calendar.slug);
  expect(await gateway.search_tools(allowed)).toEqual([]);
  await expect(gateway.execute(allowed, toolName, {})).rejects.toThrow('Unknown tool');
});

test('Composio setup rejects anonymous requests before contacting the provider', async () => {
  const app = createApp(createDb(':memory:'));
  const r = await app.request('/api/tools/composio/connect', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: 'googlecalendar' }),
  });
  expect(r.status).toBe(401);
});
