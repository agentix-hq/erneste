import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  decryptSecret,
  encryptSecret,
  refreshOAuthToken,
  type RemoteMcpTokenProvider,
} from '../../../packages/mcp-gateway/src/index';
import type { ErnesteDb } from './db/index';
import * as schema from './db/schema';

export type RemoteMcpAuthMode = 'none' | 'bearer' | 'headers' | 'oauth';
export type RemoteMcpOAuthStatus = 'none' | 'pending' | 'connected' | 'error';

export interface StoredRemoteMcpAuthConfig {
  bearerToken?: string;
  headers?: Record<string, string>;
}

export interface StoredRemoteMcpOAuth {
  status?: RemoteMcpOAuthStatus;
  resource?: string;
  tokenEndpoint?: string;
  clientId?: string;
  clientSecretEnc?: string;
  accessTokenEnc?: string;
  refreshTokenEnc?: string;
  expiresAt?: number;
  pendingState?: string;
  pendingVerifier?: string;
  pendingRedirectUri?: string;
  error?: string;
}

export function getOAuthSecretKey(): Uint8Array {
  const seed = process.env.ERNESTE_SECRET_KEY ?? 'erneste-local-dev-oauth-key';
  return createHash('sha256').update(seed).digest();
}

export function parseStoredOAuth(raw: string | null | undefined): StoredRemoteMcpOAuth {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as StoredRemoteMcpOAuth) : {};
  } catch {
    return {};
  }
}

export function parseRemoteMcpAuthMode(
  raw: string | null | undefined,
  oauthJson?: string | null,
): RemoteMcpAuthMode {
  if (raw === 'bearer' || raw === 'headers' || raw === 'oauth') {
    return raw;
  }
  if (raw === 'none' || !raw) {
    const oauth = parseStoredOAuth(oauthJson);
    if (oauth.status === 'connected' || oauth.status === 'pending' || oauth.status === 'error') {
      return 'oauth';
    }
  }
  return 'none';
}

export function encryptRemoteMcpAuthConfig(config: StoredRemoteMcpAuthConfig): string | null {
  const cleaned: StoredRemoteMcpAuthConfig = {};
  if (typeof config.bearerToken === 'string' && config.bearerToken.trim()) {
    cleaned.bearerToken = config.bearerToken.trim();
  }
  if (config.headers && typeof config.headers === 'object') {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(config.headers)) {
      const key = k.trim();
      const val = typeof v === 'string' ? v.trim() : '';
      if (key && val) headers[key] = val;
    }
    if (Object.keys(headers).length > 0) {
      cleaned.headers = headers;
    }
  }
  if (!cleaned.bearerToken && !cleaned.headers) return null;
  return encryptSecret(JSON.stringify(cleaned), getOAuthSecretKey());
}

export function decryptRemoteMcpAuthConfig(enc: string | null | undefined): StoredRemoteMcpAuthConfig {
  if (!enc) return {};
  try {
    const parsed = JSON.parse(decryptSecret(enc, getOAuthSecretKey()));
    return parsed && typeof parsed === 'object' ? (parsed as StoredRemoteMcpAuthConfig) : {};
  } catch {
    return {};
  }
}

export function createInsecureAwareFetch(
  allowInsecureCerts: boolean,
  baseFetch: typeof fetch = fetch,
): typeof fetch {
  if (!allowInsecureCerts) return baseFetch;
  return ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
    baseFetch(input, {
      ...(init ?? {}),
      tls: { rejectUnauthorized: false },
    } as RequestInit)) as typeof fetch;
}

export function serializeRemoteMcp(row: typeof schema.remoteMcps.$inferSelect) {
  const oauth = parseStoredOAuth(row.oauthJson);
  const authMode = parseRemoteMcpAuthMode(row.authMode, row.oauthJson);
  const authConfig = decryptRemoteMcpAuthConfig(row.authConfigEnc);
  const headerNames = authConfig.headers ? Object.keys(authConfig.headers) : [];
  const hasAuthSecret =
    authMode === 'bearer'
      ? Boolean(authConfig.bearerToken)
      : authMode === 'headers'
        ? headerNames.length > 0
        : authMode === 'oauth'
          ? oauth.status === 'connected'
          : false;
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    enabled: row.enabled,
    authMode,
    hasAuthSecret,
    headerNames,
    proxyRef: row.proxyRef ?? null,
    allowInsecureCerts: Boolean(row.allowInsecureCerts),
    createdAt: row.createdAt,
    oauthStatus: (oauth.status ?? 'none') as RemoteMcpOAuthStatus,
    oauthError: oauth.error ?? null,
  };
}

export function createRemoteMcpTokenProvider(
  db: ErnesteDb,
  remoteId: string,
  getFetch?: (row: typeof schema.remoteMcps.$inferSelect) => typeof fetch,
): RemoteMcpTokenProvider {
  return {
    async getAccessToken(forceRefresh = false) {
      const row = db
        .select()
        .from(schema.remoteMcps)
        .where(eq(schema.remoteMcps.id, remoteId))
        .get();
      if (!row) return undefined;
      const stored = parseStoredOAuth(row.oauthJson);
      if (stored.status !== 'connected' || !stored.accessTokenEnc) return undefined;

      const key = getOAuthSecretKey();
      const isExpiringSoon =
        typeof stored.expiresAt === 'number' && Date.now() >= stored.expiresAt - 30_000;

      if ((forceRefresh || isExpiringSoon) && stored.refreshTokenEnc && stored.tokenEndpoint && stored.clientId) {
        try {
          const fetcher = getFetch
            ? getFetch(row)
            : createInsecureAwareFetch(Boolean(row.allowInsecureCerts));
          const refreshed = await refreshOAuthToken({
            tokenEndpoint: stored.tokenEndpoint,
            refreshToken: decryptSecret(stored.refreshTokenEnc, key),
            clientId: stored.clientId,
            clientSecret: stored.clientSecretEnc
              ? decryptSecret(stored.clientSecretEnc, key)
              : undefined,
            resource: stored.resource,
          }, fetcher);
          const next: StoredRemoteMcpOAuth = {
            ...stored,
            status: 'connected',
            accessTokenEnc: encryptSecret(refreshed.access_token, key),
            refreshTokenEnc: refreshed.refresh_token
              ? encryptSecret(refreshed.refresh_token, key)
              : stored.refreshTokenEnc,
            expiresAt: refreshed.expires_at,
            error: undefined,
          };
          db.update(schema.remoteMcps)
            .set({ oauthJson: JSON.stringify(next) })
            .where(eq(schema.remoteMcps.id, remoteId))
            .run();
          return refreshed.access_token;
        } catch (err) {
          const failed: StoredRemoteMcpOAuth = {
            ...stored,
            status: 'error',
            error: err instanceof Error ? err.message : String(err),
          };
          db.update(schema.remoteMcps)
            .set({ oauthJson: JSON.stringify(failed) })
            .where(eq(schema.remoteMcps.id, remoteId))
            .run();
          return undefined;
        }
      }

      return decryptSecret(stored.accessTokenEnc, key);
    },
  };
}
