import { useEffect, useState } from 'react';
import { ernesteApi, type SandboxProxyProfile, type SandboxProxyProviderSummary } from '../lib/api';

export function SandboxProxyProfileSection({
  harness,
  onError,
  onChanged,
}: {
  harness: string;
  onError: (msg: string) => void;
  onChanged?: () => void;
}) {
  const [profile, setProfile] = useState<SandboxProxyProfile | null>(null);
  const [providers, setProviders] = useState<SandboxProxyProviderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);

  async function loadProfile() {
    setLoading(true);
    try {
      const res = await ernesteApi.sandboxes.getProxyProfile(harness);
      setProfile(res.profile);
      setProviders(res.providers);
    } catch (e) {
      onError(String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setRevealedToken(null);
    void loadProfile();
  }, [harness]);

  async function updateProfile(next: { enabled?: boolean; allowedProviders?: Record<string, string[] | '*'> }) {
    setBusy(true);
    try {
      const res = await ernesteApi.sandboxes.updateProxyProfile(harness, next);
      setProfile(res.profile);
      setProviders(res.providers);
      if (res.token) setRevealedToken(res.token);
      onChanged?.();
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function rotate() {
    setBusy(true);
    try {
      const res = await ernesteApi.sandboxes.rotateProxyProfileToken(harness);
      setProfile(res.profile);
      setRevealedToken(res.token);
      onChanged?.();
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    setBusy(true);
    try {
      const res = await ernesteApi.sandboxes.revokeProxyProfileToken(harness);
      setProfile(res.profile);
      setRevealedToken(null);
      onChanged?.();
    } catch (e) {
      onError(String(e));
    } finally {
      setBusy(false);
    }
  }

  function toggleProvider(providerId: string) {
    if (!profile) return;
    const next = { ...profile.allowedProviders };
    if (next[providerId]) {
      delete next[providerId];
    } else {
      next[providerId] = '*';
    }
    void updateProfile({ allowedProviders: next });
  }

  if (loading && !profile) {
    return (
      <div className="harness-detail-section">
        <h4>Direct API Proxy Profile</h4>
        <p className="text-xs text-[var(--muted-foreground)]">Loading proxy profile…</p>
      </div>
    );
  }

  if (!profile) return null;

  return (
    <div className="harness-detail-section">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="!m-0">Direct API Proxy Profile</h4>
        <label className="flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
          <input
            type="checkbox"
            checked={profile.enabled}
            disabled={busy}
            onChange={(e) => void updateProfile({ enabled: e.target.checked })}
          />
          <span>{profile.enabled ? 'Enabled' : 'Disabled'}</span>
        </label>
      </div>
      <p className="mb-2 text-xs text-[var(--muted-foreground)]">
        Exposes selected Direct API providers to this sandbox through Erneste using a revocable scoped token — upstream API keys never enter the container.
      </p>

      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[var(--muted-foreground)]">
          Token:{' '}
          {profile.hasToken && profile.tokenPrefix
            ? <code className="rounded bg-[var(--muted)] px-1 py-0.5">{profile.tokenPrefix}…</code>
            : profile.revokedAt
              ? 'Revoked'
              : 'Not issued'}
        </span>
        <button
          type="button"
          className="harness-refresh !m-0 text-xs disabled:opacity-50"
          disabled={busy}
          onClick={() => void rotate()}
        >
          {profile.hasToken ? 'Rotate token' : 'Issue token'}
        </button>
        {profile.hasToken && (
          <button
            type="button"
            className="harness-refresh !m-0 text-xs disabled:opacity-50"
            disabled={busy}
            onClick={() => void revoke()}
          >
            Revoke
          </button>
        )}
      </div>

      {revealedToken && (
        <div className="mb-2 rounded-md border border-[var(--border)] bg-[var(--card)] p-2 text-xs">
          <div className="mb-1 text-[var(--muted-foreground)]">
            New scoped proxy token (copied into sandbox config automatically):
          </div>
          <code className="block break-all text-[11px]">{revealedToken}</code>
        </div>
      )}

      {providers.length === 0 ? (
        <p className="text-xs text-[var(--muted-foreground)]">
          No OpenAI-compatible Direct API providers configured yet.
        </p>
      ) : (
        <div className="divide-y divide-[var(--border)] overflow-hidden rounded-md border border-[var(--border)] bg-[var(--card)]">
          {providers.map((p) => {
            const allowed = Boolean(profile.allowedProviders[p.id]);
            return (
              <label key={p.id} className="flex items-center justify-between gap-3 px-2.5 py-2 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-medium text-[var(--text)]">
                    {p.name} <span className="font-normal text-[var(--muted-foreground)]">({p.slug}/*)</span>
                  </div>
                  <div className="truncate text-[11px] text-[var(--muted-foreground)]">
                    {p.models.length} model{p.models.length === 1 ? '' : 's'}
                    {!p.enabled ? ' · disabled globally' : ''}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={allowed}
                  disabled={busy}
                  onChange={() => toggleProvider(p.id)}
                />
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
