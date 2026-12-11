import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { HatIcon } from './HatIcon';
import type { Bot, HarnessType } from './BotWorkspace';
import type { Project } from '../lib/api';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';

export interface BotModalProps {
  open: boolean;
  bot?: Bot | null;
  projects?: Project[];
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

export function BotModal({ open, bot, projects = [], onClose, onSaved }: BotModalProps) {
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
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !saving) onClose();
      }}
    >
      <DialogPortal>
        <DialogOverlay />
        <DialogContent
          aria-describedby={undefined}
          className="w-[min(92vw,540px)] p-0 overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <HatIcon color={hatColor} glyph="bot" size={24} />
              <DialogTitle>{bot ? 'Edit Bot' : 'New Bot'}</DialogTitle>
            </div>
            <DialogClose asChild>
              <button
                type="button"
                disabled={saving}
                aria-label="Close modal"
                className="rounded-md p-1 text-[var(--muted)] transition-colors hover:bg-[var(--card)] hover:text-[var(--text)]"
              >
                <X size={16} />
              </button>
            </DialogClose>
          </div>

          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="max-h-[80dvh] space-y-3.5 overflow-y-auto p-5"
          >
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-500 dark:text-red-300"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-xs text-[var(--muted)]">
                <span>Name</span>
                <Input
                  required
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Release Monitor"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs text-[var(--muted)]">
                <span>Project</span>
                <select
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                >
                  <option value="">Standalone (no project)</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                  {projectId && !projects.some((p) => p.id === projectId) && (
                    <option value={projectId}>{projectId}</option>
                  )}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1.5 text-xs text-[var(--muted)]">
              <span>Description</span>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Watches CI builds and summarizes failures"
              />
            </label>

            <div className="flex flex-col gap-1.5 text-xs text-[var(--muted)]">
              <span>Hat color</span>
              <div className="flex items-center gap-2">
                {HAT_COLOR_PRESETS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setHatColor(color)}
                    aria-label={`Select color ${color}`}
                    aria-pressed={hatColor === color}
                    className={`size-6 rounded-full transition-transform ${
                      hatColor === color
                        ? 'scale-110 ring-2 ring-[var(--text)] ring-offset-2 ring-offset-[var(--side)]'
                        : 'opacity-80 hover:opacity-100'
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
              <label className="flex flex-col gap-1.5 text-xs text-[var(--muted)]">
                <span>Default harness</span>
                <select
                  value={defaultHarness}
                  onChange={(e) => setDefaultHarness(e.target.value as HarnessType)}
                  className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[13px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
                >
                  {HARNESS_OPTIONS.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-xs text-[var(--muted)]">
                <span>Default model</span>
                <Input
                  value={defaultModel}
                  onChange={(e) => setDefaultModel(e.target.value)}
                  placeholder="gemini-4-neon"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1.5 text-xs text-[var(--muted)] sm:col-span-2">
                <span>Allowed tools (comma-separated)</span>
                <Input
                  value={allowedToolsText}
                  onChange={(e) => setAllowedToolsText(e.target.value)}
                  placeholder="github.list_prs, slack.post_message"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs text-[var(--muted)]">
                <span>Max subagents</span>
                <Input
                  type="number"
                  min={1}
                  max={32}
                  value={maxConcurrentSubagents}
                  onChange={(e) => setMaxConcurrentSubagents(Number(e.target.value))}
                />
              </label>
            </div>

            <label className="flex flex-col gap-1.5 text-xs text-[var(--muted)]">
              <span>Instructions</span>
              <Textarea
                rows={4}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Persistent instructions for this Bot…"
              />
            </label>

            <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-3.5">
              <Button type="button" variant="secondary" size="sm" disabled={saving} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={saving || !name.trim()}>
                {saving ? 'Saving…' : bot ? 'Save changes' : 'Create Bot'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

export default BotModal;
