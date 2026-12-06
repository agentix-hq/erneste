import { describe, expect, test } from 'bun:test';
import {
  buildAuthorizationUrl,
  discoverMcpOAuth,
  exchangeAuthorizationCode,
  generateOAuthState,
  generatePkce,
  refreshOAuthToken,
  registerOAuthClient,
} from '../src/mcp-oauth';
import { RemoteMcpClient } from '../src/remote-mcp';

describe('MCP OAuth 2.1 client', () => {
  test('discovers PRM + AS metadata, registers client via DCR, builds PKCE URL, and exchanges/refreshes tokens', async () => {
    const mockFetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://mcp.example.com/mcp') {
        return new Response('Unauthorized', {
          status: 401,
          headers: {
            'www-authenticate':
              'Bearer resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource"',
          },
        });
      }
      if (url === 'https://mcp.example.com/.well-known/oauth-protected-resource') {
        return Response.json({
          resource: 'https://mcp.example.com/mcp',
          authorization_servers: ['https://auth.example.com'],
          scopes_supported: ['mcp:tools'],
        });
      }
      if (url === 'https://auth.example.com/.well-known/oauth-authorization-server') {
        return Response.json({
          issuer: 'https://auth.example.com',
          authorization_endpoint: 'https://auth.example.com/authorize',
          token_endpoint: 'https://auth.example.com/token',
          registration_endpoint: 'https://auth.example.com/register',
        });
      }
      if (url === 'https://auth.example.com/register') {
        return Response.json({ client_id: 'dyn-client-123' });
      }
      if (url === 'https://auth.example.com/token') {
        const body = String(init?.body ?? '');
        if (body.includes('grant_type=authorization_code')) {
          return Response.json({
            access_token: 'tok-1',
            refresh_token: 'ref-1',
            expires_in: 3600,
          });
        }
        return Response.json({
          access_token: 'tok-2',
          refresh_token: 'ref-2',
          expires_in: 3600,
        });
      }
      return new Response('Not found', { status: 404 });
    }) as unknown as typeof fetch;

    const discovery = await discoverMcpOAuth('https://mcp.example.com/mcp', mockFetch);
    expect(discovery.resource).toBe('https://mcp.example.com/mcp');
    expect(discovery.authorizationServer.token_endpoint).toBe('https://auth.example.com/token');

    const reg = await registerOAuthClient(
      discovery.authorizationServer.registration_endpoint!,
      'https://erneste.local/api/tools/remote-mcps/mcp-1/oauth/callback',
      'Erneste',
      mockFetch,
    );
    expect(reg.client_id).toBe('dyn-client-123');

    const pkce = generatePkce();
    const state = generateOAuthState();
    const authUrl = buildAuthorizationUrl({
      authorizationEndpoint: discovery.authorizationServer.authorization_endpoint,
      clientId: reg.client_id,
      redirectUri: 'https://erneste.local/api/tools/remote-mcps/mcp-1/oauth/callback',
      codeChallenge: pkce.challenge,
      state,
      resource: discovery.resource,
      scope: discovery.scopes?.join(' '),
    });
    expect(authUrl).toContain('code_challenge_method=S256');
    expect(authUrl).toContain('resource=https%3A%2F%2Fmcp.example.com%2Fmcp');

    const exchanged = await exchangeAuthorizationCode(
      {
        tokenEndpoint: discovery.authorizationServer.token_endpoint,
        code: 'auth-code-xyz',
        redirectUri: 'https://erneste.local/api/tools/remote-mcps/mcp-1/oauth/callback',
        clientId: reg.client_id,
        codeVerifier: pkce.verifier,
        resource: discovery.resource,
      },
      mockFetch,
    );
    expect(exchanged.access_token).toBe('tok-1');
    expect(exchanged.refresh_token).toBe('ref-1');

    const refreshed = await refreshOAuthToken(
      {
        tokenEndpoint: discovery.authorizationServer.token_endpoint,
        refreshToken: exchanged.refresh_token!,
        clientId: reg.client_id,
        resource: discovery.resource,
      },
      mockFetch,
    );
    expect(refreshed.access_token).toBe('tok-2');
  });

  test('RemoteMcpClient retries once with refreshed OAuth token on HTTP 401', async () => {
    let token = 'expired-token';
    let refreshCount = 0;
    const mockFetch = (async (_url: string | URL, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      if (headers.authorization !== 'Bearer fresh-token') {
        return new Response('Unauthorized', { status: 401 });
      }
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'initialize') {
        return Response.json({ jsonrpc: '2.0', id: body.id, result: {} });
      }
      if (body.method === 'notifications/initialized') {
        return new Response(null, { status: 202 });
      }
      return Response.json({
        jsonrpc: '2.0',
        id: body.id,
        result: { tools: [{ name: 'hello', inputSchema: { type: 'object' } }] },
      });
    }) as unknown as typeof fetch;

    const client = new RemoteMcpClient(
      'https://mcp.example.com/mcp',
      {},
      {
        async getAccessToken(forceRefresh) {
          if (forceRefresh) {
            refreshCount++;
            token = 'fresh-token';
          }
          return token;
        },
      },
      mockFetch,
    );

    const tools = await client.tools();
    expect(refreshCount).toBe(1);
    expect(tools.map((t) => t.name)).toEqual(['hello']);
  });
});
