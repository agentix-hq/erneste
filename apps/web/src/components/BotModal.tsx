import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { HatIcon } from './HatIcon';
import type { Bot, HarnessType } from './BotWorkspace';

export interface BotModalProps {
  open: boolean;
  bot?: Bot | null;
  onClose: () => void;
  onSaved: (bot: Bot) => void;
}

const HARNESS_OPTIONS: HarnessType[] = [
  'antigravity',
  'opencode',
  'codex',
  'claude',
  'fx',
  'pi',
];

const HAT_COLOR_PRESETS = [
  '#d9622b',
  '#2563eb',
  '#16a34a',
  '#9333ea',
  '#ca8a04',
  '#dc2626',
  '#0d9488',
];

export function BotModal({ open, bot, onClose, onSaved }: BotModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [hatColor, setHatColor] = useState('#d9622b');
  const [projectId, setProjectId] = useState('');
  const [defaultHarness, setDefaultHarness] = useState<HarnessType>('antigravity');
  const [defaultModel, setDefaultModel] = useState('gemini-4-neon');
  const [instructions, setInstructions] = useState('');
  const [allowedToolsText, setAllowedToolsText] = useState('');
  const [maxConcurrentSubagents, setMaxConcurrentSubagents] = useState(4);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (bot) {
      setName(bot.name);
      setDescription(bot.description);
      setHatColor(bot.hatColor || '#d9622b');
      setProjectId(bot.projectId ?? '');
      setDefaultHarness(bot.defaultHarness);
      setDefaultModel(bot.defaultModel);
      setInstructions(bot.instructions);
      setAllowedToolsText((bot.allowedTools ?? []).join(', '));
      setMaxConcurrentSubagents(bot.maxConcurrentSubagents ?? 4);
    } else {
      setName('');
      setDescription('');
      setHatColor('#d9622b');
      setProjectId('');
      setDefaultHarness('antigravity');
      setDefaultModel('gemini-4-neon');
      setInstructions('');
      setAllowedToolsText('');
      setMaxConcurrentSubagents(4);
    }
  }, [open, bot]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setError(null);

    const allowedTools = allowedToolsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      name: name.trim(),
      description: description.trim(),
      hatColor,
      projectId: projectId.trim() || null,
      defaultHarness,
      defaultModel: defaultModel.trim() || 'gemini-4-neon',
      instructions: instructions.trim(),
      allowedTools,
      maxConcurrentSubagents: Math.max(1, Math.min(32, Number(maxConcurrentSubagents) || 4)),
    };

    try {
      const url = bot ? `/api/bots/${encodeURIComponent(bot.id)}` : '/api/bots';
      const method = bot ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Failed to save bot (${res.status})`);
      }
      const saved = (await res.json()) as Bot;
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save bot');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={bot ? 'Edit Bot' : 'Create Bot'}
    >
      <div className="w-full max-w-lg rounded-xl border border-[var(--border)] bg-[var(--card)] text-[var(--text)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <HatIcon color={hatColor} glyph="bot" size={24} />
            <h2 className="text-[15px] font-semibold">{bot ? 'Edit Bot' : 'New Bot'}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-md p-1 text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)]"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="max-h-[80vh] space-y-3.5 overflow-y-auto p-5">
          {error && (
            <div className="rounded-md border border-red-500/35 bg-red-500/10 px-3 py-2 text-[12px] text-red-200">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
              Name
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Release Monitor"
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
              Project ID (blank = standalone)
              <input
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                placeholder="Optional project ID"
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
            Description
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Watches CI builds and summarizes failures"
              className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
            />
          </label>

          <div className="flex flex-col gap-1.5 text-[12px] text-[var(--muted)]">
            <span>Hat color</span>
            <div className="flex items-center gap-2">
              {HAT_COLOR_PRESETS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setHatColor(color)}
                  aria-label={`Select color ${color}`}
                  className={`size-6 rounded-full border-2 ${
                    hatColor === color ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
              <input
                type="color"
                value={hatColor}
                onChange={(e) => setHatColor(e.target.value)}
                aria-label="Custom hat color"
                className="ml-1 h-6 w-8 cursor-pointer rounded border border-[var(--border)] bg-transparent"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
              Default harness
              <select
                value={defaultHarness}
                onChange={(e) => setDefaultHarness(e.target.value as HarnessType)}
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
              >
                {HARNESS_OPTIONS.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
              Default model
              <input
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                placeholder="gemini-4-neon"
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)] sm:col-span-2">
              Allowed tools (comma-separated)
              <input
                value={allowedToolsText}
                onChange={(e) => setAllowedToolsText(e.target.value)}
                placeholder="github.list_prs, slack.post_message"
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
              Max subagents
              <input
                type="number"
                min={1}
                max={32}
                value={maxConcurrentSubagents}
                onChange={(e) => setMaxConcurrentSubagents(Number(e.target.value))}
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
            Instructions
            <textarea
              rows={4}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Persistent instructions for this Bot…"
              className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
            />
          </label>

          <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[var(--border)] px-3.5 py-1.5 text-[12px] text-[var(--muted)] hover:text-[var(--text)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="rounded-md bg-[var(--accent)] px-4 py-1.5 text-[12px] font-medium text-white hover:brightness-110 disabled:opacity-50"
            >
              {saving ? 'Saving…' : bot ? 'Save changes' : 'Create Bot'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default BotModal;
