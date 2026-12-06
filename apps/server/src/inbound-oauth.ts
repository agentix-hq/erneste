import { createHash, randomBytes } from 'node:crypto';
import type { ErnesteDb } from './db/index';
import * as schema from './db/schema';

interface RegisteredClient {
  clientId: string;
  clientName: string;
  redirectUris: string[];
}

interface AuthCodeRecord {
  code: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  agentProfileId: string;
  expiresAt: number;
}

interface RefreshRecord {
  refreshToken: string;
  clientId: string;
  agentProfileId: string;
}

function sha256Base64Url(input: string): string {
  return createHash('sha256')
    .update(input)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function randomToken(prefix: string): string {
  return `${prefix}_${randomBytes(24).toString('hex')}`;
}

/**
 * Inbound MCP OAuth 2.1 Server (RFC 9728, RFC 8414, RFC 7591 DCR, PKCE S256).
 * Issues profile-scoped Bearer tokens persisted in `bearer_tokens` so `/api/mcp`
 * authenticates OAuth clients through the exact same token verification path.
 */
export class InboundOAuthServer {
  private clients = new Map<string, RegisteredClient>();
  private codes = new Map<string, AuthCodeRecord>();
  private refreshes = new Map<string, RefreshRecord>();

  constructor(private db: ErnesteDb) {}

  protectedResourceMetadata(origin: string) {
    return {
      resource: `${origin}/api/mcp`,
      authorization_servers: [origin],
      scopes_supported: ['mcp:tools'],
    };
  }

  authorizationServerMetadata(origin: string) {
    return {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['mcp:tools'],
    };
  }

  registerClient(input: { client_name?: string; redirect_uris?: string[] }) {
    const redirectUris = Array.isArray(input.redirect_uris)
      ? input.redirect_uris.filter((u) => typeof u === 'string' && u.length > 0)
      : [];
    if (redirectUris.length === 0) {
      throw new Error('redirect_uris is required');
    }
    const clientId = `erneste_client_${randomBytes(8).toString('hex')}`;
    const record: RegisteredClient = {
      clientId,
      clientName: String(input.client_name ?? 'External MCP Client'),
      redirectUris,
    };
    this.clients.set(clientId, record);
    return {
      client_id: clientId,
      client_name: record.clientName,
      redirect_uris: record.redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  issueAuthorizationCode(params: {
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    agentProfileId: string;
  }): string {
    const client = this.clients.get(params.clientId);
    if (!client) throw new Error('Unknown client_id');
    if (!client.redirectUris.includes(params.redirectUri)) {
      throw new Error('Invalid redirect_uri');
    }
    const code = randomToken('ercode');
    this.codes.set(code, {
      code,
      clientId: params.clientId,
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      agentProfileId: params.agentProfileId,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    return code;
  }

  private mintTokens(clientId: string, agentProfileId: string) {
    const accessToken = randomToken('ern_oauth');
    const refreshToken = randomToken('ern_ref');
    const tokenHash = createHash('sha256').update(accessToken).digest('hex');
    this.db
      .insert(schema.bearerTokens)
      .values({
        id: `tok-${randomBytes(6).toString('hex')}`,
        agentProfileId,
        label: `OAuth (${clientId})`,
        tokenPrefix: accessToken.slice(0, 12),
        tokenHash,
        createdAt: new Date().toISOString(),
      })
      .run();
    this.refreshes.set(refreshToken, {
      refreshToken,
      clientId,
      agentProfileId,
    });
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: refreshToken,
      scope: 'mcp:tools',
    };
  }

  exchangeCode(params: {
    code: string;
    clientId: string;
    redirectUri: string;
    codeVerifier: string;
  }) {
    const rec = this.codes.get(params.code);
    if (!rec) throw new Error('Invalid authorization code');
    this.codes.delete(params.code);
    if (Date.now() > rec.expiresAt) throw new Error('Authorization code expired');
    if (rec.clientId !== params.clientId || rec.redirectUri !== params.redirectUri) {
      throw new Error('Client or redirect_uri mismatch');
    }
    if (sha256Base64Url(params.codeVerifier) !== rec.codeChallenge) {
      throw new Error('Invalid PKCE code_verifier');
    }
    return this.mintTokens(rec.clientId, rec.agentProfileId);
  }

  exchangeRefreshToken(params: { refreshToken: string; clientId: string }) {
    const rec = this.refreshes.get(params.refreshToken);
    if (!rec || rec.clientId !== params.clientId) {
      throw new Error('Invalid refresh_token');
    }
    this.refreshes.delete(params.refreshToken);
    return this.mintTokens(rec.clientId, rec.agentProfileId);
  }
}
