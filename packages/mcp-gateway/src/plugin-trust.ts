import { createHash, verify } from 'node:crypto';

export const HOST_PROCESS_WARNING =
  "Native plugins run inside Erneste's host process. A valid signature or manual approval is not a sandbox or proof that the code is safe.";

export type PluginVerificationStatus =
  | 'verified'
  | 'unsigned_requires_approval'
  | 'blocked_hash_mismatch'
  | 'blocked_invalid_signature';

export interface TrustedPublisherKey {
  id: string;
  publisherName: string;
  keyId: string;
  algorithm: string;
  publicKeyPem: string;
  enabled: boolean;
}

export interface PluginArtifactVerificationInput {
  bytes: Uint8Array | Buffer;
  expectedSha256: string;
  signature?: string | null;
  publisherKeyId?: string | null;
  trustedKeys: TrustedPublisherKey[];
}

export interface PluginVerificationResult {
  status: PluginVerificationStatus;
  computedSha256: string;
  expectedSha256: string;
  matchedKeyId?: string;
  matchedPublisherName?: string;
  reason: string;
}

export function computeSha256Hex(bytes: Uint8Array | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function normalizeSha256(digest: string): string {
  return digest.trim().toLowerCase().replace(/^sha256:/, '');
}

function decodeBase64Strict(value: string): Buffer | null {
  const cleaned = value.trim();
  if (!cleaned || cleaned.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    return null;
  }
  const buf = Buffer.from(cleaned, 'base64');
  return buf.length > 0 ? buf : null;
}

export function verifyPluginArtifact(
  input: PluginArtifactVerificationInput,
): PluginVerificationResult {
  const expectedSha256 = normalizeSha256(input.expectedSha256 ?? '');
  const computedSha256 = computeSha256Hex(input.bytes);

  if (!expectedSha256 || computedSha256 !== expectedSha256) {
    return {
      status: 'blocked_hash_mismatch',
      computedSha256,
      expectedSha256,
      reason: !expectedSha256
        ? 'Missing expected SHA-256 digest'
        : `Artifact SHA-256 mismatch: expected ${expectedSha256}, got ${computedSha256}`,
    };
  }

  const rawSignature = typeof input.signature === 'string' ? input.signature.trim() : '';
  if (!rawSignature) {
    return {
      status: 'unsigned_requires_approval',
      computedSha256,
      expectedSha256,
      reason:
        'Artifact SHA-256 matched, but no publisher signature is present; explicit manual approval required',
    };
  }

  const sigBuf = decodeBase64Strict(rawSignature);
  if (!sigBuf) {
    return {
      status: 'blocked_invalid_signature',
      computedSha256,
      expectedSha256,
      reason: 'Artifact signature is not valid base64',
    };
  }

  const enabledEd25519Keys = input.trustedKeys.filter(
    (k) => k.enabled && k.algorithm.toLowerCase() === 'ed25519',
  );
  const candidateKeys = input.publisherKeyId
    ? enabledEd25519Keys.filter((k) => k.keyId === input.publisherKeyId)
    : enabledEd25519Keys;

  if (candidateKeys.length === 0) {
    return {
      status: 'blocked_invalid_signature',
      computedSha256,
      expectedSha256,
      reason: input.publisherKeyId
        ? `No enabled trusted Ed25519 key found for keyId "${input.publisherKeyId}"`
        : 'No enabled trusted Ed25519 publisher keys available',
    };
  }

  const dataBuf = Buffer.from(input.bytes);
  for (const key of candidateKeys) {
    try {
      const ok = verify(null, dataBuf, key.publicKeyPem, sigBuf);
      if (ok) {
        return {
          status: 'verified',
          computedSha256,
          expectedSha256,
          matchedKeyId: key.keyId,
          matchedPublisherName: key.publisherName,
          reason: `Verified Ed25519 signature from ${key.publisherName} (${key.keyId})`,
        };
      }
    } catch {
      // Invalid key PEM or verification error; continue trying remaining keys
    }
  }

  return {
    status: 'blocked_invalid_signature',
    computedSha256,
    expectedSha256,
    reason: 'Artifact Ed25519 signature verification failed against trusted publisher keys',
  };
}
