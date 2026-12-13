import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';

export interface BotTrigger {
  id: string;
  botId: string;
  name: string;
  kind: 'webhook' | 'git_hook';
  eventFilter: string | null;
  promptTemplate: string;
  enabled: boolean;
  lastTriggeredAt: string | null;
  webhookPath: string;
  createdAt: string;
  updatedAt: string;
}

export interface BotTriggerDelivery {
  id: string;
  triggerId: string;
  botId: string;
  eventType: string | null;
  status: 'accepted' | 'ignored' | 'rejected' | 'disabled' | string;
  httpStatus: number;
  messageId: string | null;
  payloadPreview: string | null;
  errorMessage: string | null;
  createdAt: string;
}

interface BotTriggersPanelProps {
  botId: string;
}

const DELIVERY_STATUS_STYLES: Record<string, string> = {
  accepted: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  ignored: 'bg-white/10 text-[var(--muted)] border-[var(--border)]',
  disabled: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  rejected: 'bg-red-500/15 text-red-300 border-red-500/30',
};

export function BotTriggersPanel({ botId }: BotTriggersPanelProps) {
  const [triggers, setTriggers] = useState<BotTrigger[]>([]);
  const [deliveries, setDeliveries] = useState<BotTriggerDelivery[]>([]);
  const [loading, setLoading] = useState(false);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'webhook' | 'git_hook'>('webhook');
  const [eventFilter, setEventFilter] = useState('');
  const [promptTemplate, setPromptTemplate] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // One-time revealed secret immediately after creating a trigger
  const [createdSecret, setCreatedSecret] = useState<{
    triggerId: string;
    name: string;
    secret: string;
    webhookPath: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [trigRes, delivRes] = await Promise.all([
        fetch(`/api/bots/${encodeURIComponent(botId)}/triggers`),
        fetch(`/api/bots/${encodeURIComponent(botId)}/triggers/deliveries`),
      ]);
      if (trigRes.ok) {
        const data = (await trigRes.json()) as { triggers?: BotTrigger[] };
        setTriggers(data.triggers ?? []);
      }
      if (delivRes.ok) {
        const data = (await delivRes.json()) as { deliveries?: BotTriggerDelivery[] };
        setDeliveries(data.deliveries ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [botId]);

  useEffect(() => {
    setCreatedSecret(null);
    void loadData();
  }, [loadData]);

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Fallback ignored if clipboard unavailable
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setError(null);
    try {
      const res = await fetch(`/api/bots/${encodeURIComponent(botId)}/triggers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmed,
          kind,
          eventFilter: eventFilter.trim() || null,
          promptTemplate: promptTemplate.trim(),
        }),
      });
      const data = (await res.json()) as {
        trigger?: BotTrigger;
        secret?: string;
        error?: string;
      };
      if (!res.ok || !data.trigger || !data.secret) {
        setError(data.error ?? 'Failed to create trigger');
        return;
      }
      setCreatedSecret({
        triggerId: data.trigger.id,
        name: data.trigger.name,
        secret: data.secret,
        webhookPath: data.trigger.webhookPath,
      });
      setName('');
      setEventFilter('');
      setPromptTemplate('');
      setShowCreateForm(false);
      await loadData();
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleEnabled(trigger: BotTrigger) {
    const res = await fetch(
      `/api/bots/${encodeURIComponent(botId)}/triggers/${encodeURIComponent(trigger.id)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !trigger.enabled }),
      },
    );
    if (res.ok) {
      await loadData();
    }
  }

  async function handleDelete(trigger: BotTrigger) {
    const res = await fetch(
      `/api/bots/${encodeURIComponent(botId)}/triggers/${encodeURIComponent(trigger.id)}`,
      { method: 'DELETE' },
    );
    if (res.ok) {
      if (createdSecret?.triggerId === trigger.id) {
        setCreatedSecret(null);
      }
      await loadData();
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[14px] font-semibold">Event &amp; Webhook Triggers</h2>
          <p className="text-[12px] text-[var(--muted)]">
            Inbound webhooks and Git hooks that wake this Bot&apos;s main thread with untrusted-event framing.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-[12px] text-[var(--muted)] hover:text-[var(--text)]"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-3 py-1.5 text-[12px] font-medium text-white hover:opacity-90"
          >
            <Plus size={13} />
            New Trigger
          </button>
        </div>
      </div>

      {/* One-time secret banner */}
      {createdSecret && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-amber-200">
              Trigger &ldquo;{createdSecret.name}&rdquo; created — copy your secret now (shown once)
            </span>
            <button
              type="button"
              onClick={() => setCreatedSecret(null)}
              className="text-amber-300/70 hover:text-amber-200"
              aria-label="Dismiss secret banner"
            >
              <X size={14} />
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded border border-[var(--border)] bg-[var(--side)] px-3 py-2 text-[11px]">
              <div className="text-[var(--muted)] mb-1">Webhook URL</div>
              <div className="flex items-center justify-between gap-2">
                <code className="truncate font-mono text-[var(--text)]">
                  {origin}
                  {createdSecret.webhookPath}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText('new-url', `${origin}${createdSecret.webhookPath}`)}
                  className="shrink-0 inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-0.5 text-[11px] hover:bg-white/5"
                >
                  {copiedKey === 'new-url' ? <Check size={11} /> : <Copy size={11} />}
                  {copiedKey === 'new-url' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
            <div className="rounded border border-[var(--border)] bg-[var(--side)] px-3 py-2 text-[11px]">
              <div className="text-[var(--muted)] mb-1">Signing / Bearer Secret</div>
              <div className="flex items-center justify-between gap-2">
                <code className="truncate font-mono text-amber-200">{createdSecret.secret}</code>
                <button
                  type="button"
                  onClick={() => void copyText('new-secret', createdSecret.secret)}
                  className="shrink-0 inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-0.5 text-[11px] hover:bg-white/5"
                >
                  {copiedKey === 'new-secret' ? <Check size={11} /> : <Copy size={11} />}
                  {copiedKey === 'new-secret' ? 'Copied' : 'Copy secret'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create form */}
      {showCreateForm && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-medium">Create Bot Trigger</h3>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X size={14} />
            </button>
          </div>
          {error && <p className="text-[12px] text-red-400">{error}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-[12px]">
              <span className="text-[var(--muted)]">Name</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. GitHub PR Opened"
                className="w-full rounded-md border border-[var(--border)] bg-[var(--side)] px-2.5 py-1.5 text-[12px] text-[var(--text)]"
              />
            </label>
            <label className="space-y-1 text-[12px]">
              <span className="text-[var(--muted)]">Kind</span>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as 'webhook' | 'git_hook')}
                className="w-full rounded-md border border-[var(--border)] bg-[var(--side)] px-2.5 py-1.5 text-[12px] text-[var(--text)]"
              >
                <option value="webhook">Webhook (HTTP / Alertmanager)</option>
                <option value="git_hook">Git Hook (GitHub / Gitea)</option>
              </select>
            </label>
          </div>
          <label className="block space-y-1 text-[12px]">
            <span className="text-[var(--muted)]">Event Filter (optional)</span>
            <input
              type="text"
              value={eventFilter}
              onChange={(e) => setEventFilter(e.target.value)}
              placeholder="e.g. pull_request.opened, issues.opened (blank = all events)"
              className="w-full rounded-md border border-[var(--border)] bg-[var(--side)] px-2.5 py-1.5 text-[12px] text-[var(--text)]"
            />
          </label>
          <label className="block space-y-1 text-[12px]">
            <span className="text-[var(--muted)]">Prompt Template (prepended to incoming event)</span>
            <textarea
              rows={3}
              value={promptTemplate}
              onChange={(e) => setPromptTemplate(e.target.value)}
              placeholder="Review the incoming event and spawn a restricted subthread if follow-up is needed."
              className="w-full rounded-md border border-[var(--border)] bg-[var(--side)] px-2.5 py-1.5 text-[12px] text-[var(--text)]"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="rounded-md border border-[var(--border)] px-3 py-1.5 text-[12px] text-[var(--muted)] hover:text-[var(--text)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating || !name.trim()}
              className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-[12px] font-medium text-white disabled:opacity-50"
            >
              {creating ? 'Creating…' : 'Create Trigger'}
            </button>
          </div>
        </form>
      )}

      {/* Triggers list */}
      <div className="space-y-2">
        {triggers.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border)] px-4 py-8 text-center text-[12px] text-[var(--muted)]">
            <Webhook size={20} className="mx-auto mb-2 opacity-50" />
            No triggers configured yet. Create a webhook or Git hook to wake this Bot on external events.
          </div>
        ) : (
          triggers.map((trigger) => {
            const fullUrl = `${origin}${trigger.webhookPath}`;
            return (
              <div
                key={trigger.id}
                className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3.5 flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Webhook size={14} className="shrink-0 text-[var(--muted)]" />
                    <span className="font-medium text-[13px] truncate">{trigger.name}</span>
                    <span className="rounded border border-[var(--border)] bg-[var(--side)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
                      {trigger.kind}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] ${
                        trigger.enabled
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      }`}
                    >
                      {trigger.enabled ? 'Active' : 'Paused'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void copyText(`url-${trigger.id}`, fullUrl)}
                      className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
                    >
                      {copiedKey === `url-${trigger.id}` ? <Check size={11} /> : <Copy size={11} />}
                      {copiedKey === `url-${trigger.id}` ? 'Copied URL' : 'Copy URL'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleEnabled(trigger)}
                      className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
                    >
                      {trigger.enabled ? <Pause size={11} /> : <Play size={11} />}
                      {trigger.enabled ? 'Pause' : 'Resume'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(trigger)}
                      className="inline-flex items-center gap-1 rounded border border-red-500/30 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/10"
                    >
                      <Trash2 size={11} />
                      Delete
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--muted)]">
                  <code className="font-mono text-[11px]">{trigger.webhookPath}</code>
                  {trigger.eventFilter && <span>Filter: {trigger.eventFilter}</span>}
                  {trigger.lastTriggeredAt && (
                    <span>Last triggered: {new Date(trigger.lastTriggeredAt).toLocaleString()}</span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Event Feed (recent deliveries) */}
      <div className="space-y-2">
        <h3 className="text-[13px] font-semibold">Recent Trigger Events</h3>
        {deliveries.length === 0 ? (
          <p className="text-[12px] text-[var(--muted)]">No inbound deliveries recorded yet.</p>
        ) : (
          <div className="space-y-1.5">
            {deliveries.map((d) => (
              <div
                key={d.id}
                className="rounded-md border border-[var(--border)] bg-[var(--side)] px-3 py-2 text-[11px] flex flex-col gap-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] ${
                        DELIVERY_STATUS_STYLES[d.status] ??
                        'bg-white/10 text-[var(--muted)] border-[var(--border)]'
                      }`}
                    >
                      {d.status} ({d.httpStatus})
                    </span>
                    <span className="font-mono text-[var(--text)]">{d.eventType ?? 'untyped'}</span>
                  </div>
                  <span className="text-[var(--muted)]">
                    {new Date(d.createdAt).toLocaleString()}
                  </span>
                </div>
                {d.errorMessage && <p className="text-red-300">{d.errorMessage}</p>}
                {d.payloadPreview && (
                  <pre className="max-h-16 overflow-hidden truncate font-mono text-[10px] text-[var(--muted)]">
                    {d.payloadPreview}
                  </pre>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
