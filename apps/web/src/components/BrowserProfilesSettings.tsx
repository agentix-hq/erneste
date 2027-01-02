import { useCallback, useEffect, useState } from 'react';
import { Globe, Plus, ShieldAlert, Trash2, RotateCcw } from 'lucide-react';

export interface BrowserProfileSummary {
  profileId: string;
  name: string;
  userId: string;
  scope: 'personal' | 'bot' | 'project' | 'session';
  boundTargetId: string | null;
  diskBytes: number;
  activeTabCount: number;
  createdAt: string;
  updatedAt: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function BrowserProfilesSettings() {
  const [profiles, setProfiles] = useState<BrowserProfileSummary[]>([]);
  const [allowlistText, setAllowlistText] = useState('');
  const [newName, setNewName] = useState('');
  const [newScope, setNewScope] = useState<'personal' | 'bot' | 'project' | 'session'>('personal');
  const [newBoundId, setNewBoundId] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [pRes, aRes] = await Promise.all([
        fetch('/api/browser/profiles'),
        fetch('/api/browser/allowlist'),
      ]);
      if (pRes.ok) {
        const data = (await pRes.json()) as { profiles: BrowserProfileSummary[] };
        setProfiles(data.profiles);
      }
      if (aRes.ok) {
        const data = (await aRes.json()) as { hosts: string[] };
        setAllowlistText(data.hosts.join('\n'));
      }
    } catch {
      // ignore initial load failure
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setError(null);
    setMessage(null);
    const res = await fetch('/api/browser/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newName.trim(),
        scope: newScope,
        boundTargetId: newBoundId.trim() || null,
      }),
    });
    const data = (await res.json()) as { profile?: BrowserProfileSummary; error?: string };
    if (!res.ok) {
      setError(data.error ?? 'Failed to create profile');
      return;
    }
    setNewName('');
    setNewBoundId('');
    setMessage(`Created Browser Profile "${data.profile?.name}".`);
    void load();
  }

  async function handleClear(profile: BrowserProfileSummary) {
    if (!window.confirm(`Clear all cookies and stored session data for "${profile.name}"?`)) return;
    const res = await fetch(`/api/browser/profiles/${encodeURIComponent(profile.profileId)}/clear`, {
      method: 'POST',
    });
    if (res.ok) {
      setMessage(`Cleared saved data for "${profile.name}".`);
      void load();
    }
  }

  async function handleDelete(profile: BrowserProfileSummary) {
    if (!window.confirm(`Permanently delete Browser Profile "${profile.name}"?`)) return;
    const res = await fetch(`/api/browser/profiles/${encodeURIComponent(profile.profileId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setMessage(`Deleted "${profile.name}".`);
      void load();
    }
  }

  async function handleSaveAllowlist() {
    setError(null);
    setMessage(null);
    const hosts = allowlistText
      .split(/[\n,]/)
      .map((h) => h.trim())
      .filter(Boolean);
    const res = await fetch('/api/browser/allowlist', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hosts }),
    });
    if (!res.ok) {
      setError('Failed to save egress allowlist');
      return;
    }
    setMessage(`Saved ${hosts.length} allowlisted host(s).`);
  }

  return (
    <div className="space-y-6 text-sm">
      <div>
        <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
          <Globe size={16} className="text-primary" />
          Browser Profiles
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Manage persistent login profiles for Bots, Projects, and Sessions. Unbound Sessions stay ephemeral.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </div>
      )}
      {message && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
          {message}
        </div>
      )}

      <form onSubmit={handleCreate} className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-4">
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Profile name (e.g. Homelab Admin)"
          className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground sm:col-span-2"
        />
        <select
          value={newScope}
          onChange={(e) => setNewScope(e.target.value as BrowserProfileSummary['scope'])}
          className="rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground"
        >
          <option value="personal">Personal</option>
          <option value="bot">Bound to Bot</option>
          <option value="project">Bound to Project</option>
          <option value="session">Bound to Session</option>
        </select>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
        >
          <Plus size={13} />
          Create
        </button>
        {newScope !== 'personal' && (
          <input
            type="text"
            value={newBoundId}
            onChange={(e) => setNewBoundId(e.target.value)}
            placeholder={`Target ${newScope} ID (optional)`}
            className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground sm:col-span-4"
          />
        )}
      </form>

      <div className="space-y-2">
        {profiles.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
            No persistent Browser Profiles yet.
          </p>
        ) : (
          profiles.map((p) => (
            <div
              key={p.profileId}
              className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium text-foreground text-xs">{p.name}</span>
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] capitalize text-muted-foreground">
                    {p.scope}
                    {p.boundTargetId ? `: ${p.boundTargetId}` : ''}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {p.profileId} · {formatBytes(p.diskBytes)} · {p.activeTabCount} active tab(s)
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleClear(p)}
                  title="Clear cookies & storage"
                  className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <RotateCcw size={11} />
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(p)}
                  title="Delete profile"
                  className="inline-flex items-center gap-1 rounded border border-destructive/30 px-2 py-1 text-[11px] text-destructive hover:bg-destructive/10"
                >
                  <Trash2 size={11} />
                  Delete
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="space-y-2 border-t border-border pt-4">
        <div className="flex items-center gap-2">
          <ShieldAlert size={15} className="text-amber-400" />
          <h4 className="text-sm font-semibold text-foreground">SSRF Egress Hostname Allowlist</h4>
        </div>
        <p className="text-xs text-muted-foreground">
          Private/LAN/loopback/metadata IPs are blocked on every navigation, redirect, and subresource request.
          Add trusted internal hostnames below (one per line, supports <code className="rounded bg-muted px-1">*.local</code>).
        </p>
        <textarea
          value={allowlistText}
          onChange={(e) => setAllowlistText(e.target.value)}
          rows={3}
          placeholder="homeassistant.local&#10;nas.lan"
          className="w-full rounded-md border border-border bg-background px-2.5 py-2 font-mono text-xs text-foreground"
        />
        <button
          type="button"
          onClick={() => void handleSaveAllowlist()}
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
        >
          Save Allowlist
        </button>
      </div>
    </div>
  );
}
