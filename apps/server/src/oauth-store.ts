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

export type RemoteMcpOAuthStatus = 'none' | 'pending' | 'connected' | 'error';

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

export function serializeRemoteMcp(row: typeof schema.remoteMcps.$inferSelect) {
  const oauth = parseStoredOAuth(row.oauthJson);
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    enabled: row.enabled,
    proxyRef: row.proxyRef ?? null,
    createdAt: row.createdAt,
    oauthStatus: (oauth.status ?? 'none') as RemoteMcpOAuthStatus,
    oauthError: oauth.error ?? null,
  };
}

export function createRemoteMcpTokenProvider(
  db: ErnesteDb,
  remoteId: string,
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
          const refreshed = await refreshOAuthToken({
            tokenEndpoint: stored.tokenEndpoint,
            refreshToken: decryptSecret(stored.refreshTokenEnc, key),
            clientId: stored.clientId,
            clientSecret: stored.clientSecretEnc
              ? decryptSecret(stored.clientSecretEnc, key)
              : undefined,
            resource: stored.resource,
          });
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
