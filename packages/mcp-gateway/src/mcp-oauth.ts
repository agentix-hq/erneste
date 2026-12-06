import { createHash, randomBytes } from 'node:crypto';

export interface ProtectedResourceMetadata {
  resource?: string;
  authorization_servers?: string[];
  scopes_supported?: string[];
}

export interface AuthorizationServerMetadata {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint?: string;
  scopes_supported?: string[];
  code_challenge_methods_supported?: string[];
}

export interface OAuthClientRegistration {
  client_id: string;
  client_secret?: string;
}

export interface OAuthTokens {
  access_token: string;
  token_type?: string;
  expires_in?: number;
  expires_at?: number;
  refresh_token?: string;
  scope?: string;
}

export interface OAuthDiscoveryResult {
  resource: string;
  authorizationServer: AuthorizationServerMetadata;
  scopes?: string[];
}

function base64Url(buf: Buffer): string {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function generatePkce(): { verifier: string; challenge: string } {
  const verifier = base64Url(randomBytes(32));
  const challenge = base64Url(createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

export function generateOAuthState(): string {
  return base64Url(randomBytes(24));
}

export function parseWwwAuthenticateResourceMetadata(
  header: string | null,
): string | undefined {
  if (!header) return undefined;
  const match = /resource_metadata="([^"]+)"/i.exec(header);
  return match?.[1];
}

/**
 * Discover MCP OAuth 2.1 Protected Resource Metadata (RFC 9728) and
 * Authorization Server Metadata (RFC 8414 / OIDC).
 */
export async function discoverMcpOAuth(
  mcpUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<OAuthDiscoveryResult> {
  const target = new URL(mcpUrl);
  const origin = target.origin;

  // 1. Probe MCP endpoint for 401 WWW-Authenticate resource_metadata hint
  let resourceMetadataUrl: string | undefined;
  try {
    const probe = await fetcher(mcpUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'erneste', version: '0.0.0' },
        },
      }),
    });
    if (probe.status === 401) {
      resourceMetadataUrl = parseWwwAuthenticateResourceMetadata(
        probe.headers.get('www-authenticate'),
      );
    }
  } catch {
    // Fall back to well-known paths
  }

  // 2. Fetch Protected Resource Metadata (RFC 9728)
  const prmCandidates = [
    ...(resourceMetadataUrl ? [resourceMetadataUrl] : []),
    `${origin}/.well-known/oauth-protected-resource${target.pathname === '/' ? '' : target.pathname}`,
    `${origin}/.well-known/oauth-protected-resource`,
  ];

  let prm: ProtectedResourceMetadata | undefined;
  for (const url of prmCandidates) {
    try {
      const res = await fetcher(url, { headers: { accept: 'application/json' } });
      if (res.ok) {
        prm = (await res.json()) as ProtectedResourceMetadata;
        break;
      }
    } catch {
      // Try next candidate
    }
  }

  const authServerOrigin = prm?.authorization_servers?.[0]
    ? new URL(prm.authorization_servers[0]).origin
    : origin;
  const authServerBase = prm?.authorization_servers?.[0]?.replace(/\/+$/, '') ?? origin;

  // 3. Fetch Authorization Server Metadata (RFC 8414 -> OIDC fallback)
  const asCandidates = [
    `${authServerBase}/.well-known/oauth-authorization-server`,
    `${authServerOrigin}/.well-known/oauth-authorization-server`,
    `${authServerBase}/.well-known/openid-configuration`,
    `${authServerOrigin}/.well-known/openid-configuration`,
  ];

  let asMeta: AuthorizationServerMetadata | undefined;
  for (const url of asCandidates) {
    try {
      const res = await fetcher(url, { headers: { accept: 'application/json' } });
      if (res.ok) {
        const json = (await res.json()) as Partial<AuthorizationServerMetadata>;
        if (json.authorization_endpoint && json.token_endpoint) {
          asMeta = {
            issuer: json.issuer ?? authServerBase,
            authorization_endpoint: json.authorization_endpoint,
            token_endpoint: json.token_endpoint,
            registration_endpoint: json.registration_endpoint,
            scopes_supported: json.scopes_supported,
            code_challenge_methods_supported: json.code_challenge_methods_supported,
          };
          break;
        }
      }
    } catch {
      // Try next candidate
    }
  }

  if (!asMeta) {
    throw new Error(
      `Could not discover OAuth 2.1 authorization server metadata for ${mcpUrl}`,
    );
  }

  return {
    resource: prm?.resource ?? mcpUrl,
    authorizationServer: asMeta,
    scopes: prm?.scopes_supported ?? asMeta.scopes_supported,
  };
}

/** RFC 7591 Dynamic Client Registration. */
export async function registerOAuthClient(
  registrationEndpoint: string,
  redirectUri: string,
  clientName = 'Erneste MCP Gateway',
  fetcher: typeof fetch = fetch,
): Promise<OAuthClientRegistration> {
  const res = await fetcher(registrationEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      client_name: clientName,
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  });
  if (!res.ok) {
    throw new Error(`OAuth dynamic client registration failed (${res.status})`);
  }
  const json = (await res.json()) as Partial<OAuthClientRegistration>;
  if (!json.client_id) {
    throw new Error('OAuth registration response missing client_id');
  }
  return {
    client_id: json.client_id,
    client_secret: json.client_secret,
  };
}

export function buildAuthorizationUrl(params: {
  authorizationEndpoint: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  resource?: string;
  scope?: string;
}): string {
  const url = new URL(params.authorizationEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', params.state);
  if (params.resource) url.searchParams.set('resource', params.resource);
  if (params.scope) url.searchParams.set('scope', params.scope);
  return url.toString();
}

export async function exchangeAuthorizationCode(
  params: {
    tokenEndpoint: string;
    code: string;
    redirectUri: string;
    clientId: string;
    clientSecret?: string;
    codeVerifier: string;
    resource?: string;
  },
  fetcher: typeof fetch = fetch,
): Promise<OAuthTokens> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: params.clientId,
    code_verifier: params.codeVerifier,
  });
  if (params.clientSecret) body.set('client_secret', params.clientSecret);
  if (params.resource) body.set('resource', params.resource);

  const res = await fetcher(params.tokenEndpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body: body.toString(),
  });
  if (!res.ok) {
    throw new Error(`OAuth token exchange failed (${res.status})`);
  }
  const tokens = (await res.json()) as OAuthTokens;
  if (!tokens.access_token) {
    throw new Error('OAuth token response missing access_token');
  }
  return {
    ...tokens,
    expires_at: tokens.expires_in
      ? Date.now() + tokens.expires_in * 1000
      : undefined,
  };
}

export async function refreshOAuthToken(
  params: {
    tokenEndpoint: string;
    refreshToken: string;
    clientId: string;
    clientSecret?: string;
    resource?: string;
  },
  fetcher: typeof fetch = fetch,
): Promise<OAuthTokens> {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: params.refreshToken,
    client_id: params.clientId,
  });
  if (params.clientSecret) body.set('client_secret', params.clientSecret);
  if (params.resource) body.set('resource', params.resource);

  const res = await fetcher(params.tokenEndpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body: body.toString(),
  });
  if (!res.ok) {
    throw new Error(`OAuth token refresh failed (${res.status})`);
  }
  const tokens = (await res.json()) as OAuthTokens;
  if (!tokens.access_token) {
    throw new Error('OAuth refresh response missing access_token');
  }
  return {
    ...tokens,
    refresh_token: tokens.refresh_token ?? params.refreshToken,
    expires_at: tokens.expires_in
      ? Date.now() + tokens.expires_in * 1000
      : undefined,
  };
}
