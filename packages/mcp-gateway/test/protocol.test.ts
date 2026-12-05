import { expect, test } from 'bun:test';
import { ApprovalManager, handleMcpHttpRequest, McpGateway, PluginHost, WebSearchRouter, decryptSecret } from '../src';

const context = { profileId: 'p', sessionId: 's', tier: 'full' as const, policy: { rules: [] } };
const gateway = new McpGateway([], new ApprovalManager(), { search: async () => [] });
const request = (body: string, session?: string) => handleMcpHttpRequest(new Request('http://localhost', { method: 'POST', headers: { authorization: 'Bearer token', ...(session ? { 'Mcp-Session-Id': session } : {}) }, body }), gateway, async () => context);

test('sessions, notifications and JSON-RPC errors', async () => {
  const init = await request(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }));
  const session = init.headers.get('mcp-session-id')!;
  expect(session).toBeTruthy();
  expect((await request(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }), session)).status).toBe(202);
  expect((await request('{}', 'invalid')).status).toBe(404);
  for (const [body, code] of [['{', -32700], ['{}', -32600], [JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'missing' }), -32601], [JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: {} }), -32602]] as const) expect((await (await request(body, session)).json()).error.code).toBe(code);
});

test('catalog config creates plugins and encrypts secrets', async () => {
  const host = new PluginHost(); const key = crypto.getRandomValues(new Uint8Array(32));
  await host.configure('obsidian', { vaultPath: '/some/vault' }, key);
  await host.configure('smart-home', { endpoint: 'https://example.com', token: 'secret' }, key);
  expect(host.tools().map(tool => tool.name)).toContain('obsidian.read_note');
  expect(host.tools().map(tool => tool.name)).toContain('smart-home.list_devices');
  expect(decryptSecret(host.configurations.get('smart-home')!.secrets.token!, key)).toBe('secret');
  await expect(host.configure('obsidian', { vaultPath: '', bad: 'x' }, key)).rejects.toThrow();
});

test('search falls back after provider failure', async () => {
  const router = new WebSearchRouter([{ search: async () => { throw new Error('offline'); } }, { search: async query => [query] }]);
  expect(await router.search('hello')).toEqual(['hello']);
});
