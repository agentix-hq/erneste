import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Globe,
  Play,
  Plus,
  PowerOff,
  Trash2,
  Webhook,
  Zap,
} from 'lucide-react';
import { ProposalShell, type ProposalVariant } from '../../components/ProposalShell';
import { HarnessCardShowcase } from '../../components/HarnessCardShowcase';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';

type HookTrigger = 'on_connect' | 'on_stop' | 'on_model_select';
type HookAction = 'preload_model' | 'unload_model' | 'http_webhook';

interface MockHook {
  id: string;
  name: string;
  enabled: boolean;
  trigger: HookTrigger;
  modelPattern?: string;
  action: HookAction;
  providerName?: string;
  modelName?: string;
  webhookUrl?: string;
  lastStatus?: 'ok' | 'error';
  lastDurationMs?: number;
  lastError?: string;
}

const INITIAL_HOOKS: MockHook[] = [
  {
    id: 'hook-1',
    name: 'Warm up Qwen on select',
    enabled: true,
    trigger: 'on_model_select',
    modelPattern: '*qwen*',
    action: 'preload_model',
    providerName: 'Local Ollama',
    modelName: '{{model}}',
    lastStatus: 'ok',
    lastDurationMs: 184,
  },
  {
    id: 'hook-2',
    name: 'Free VRAM on sandbox stop',
    enabled: true,
    trigger: 'on_stop',
    action: 'unload_model',
    providerName: 'Local Ollama',
    modelName: 'qwen3-14b',
    lastStatus: 'ok',
    lastDurationMs: 92,
  },
  {
    id: 'hook-3',
    name: 'Notify homelab dashboard',
    enabled: false,
    trigger: 'on_connect',
    action: 'http_webhook',
    webhookUrl: 'http://homelab.local:8080/hooks/erneste',
    lastStatus: 'error',
    lastDurationMs: 10002,
    lastError: 'Timeout after 10s (non-blocking)',
  },
];

const TRIGGER_LABELS: Record<HookTrigger, string> = {
  on_connect: 'on_connect',
  on_stop: 'on_stop',
  on_model_select: 'on_model_select',
};

function ActionBadge({ action }: { action: HookAction }) {
  if (action === 'preload_model') {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-500">
        <Cpu className="h-3 w-3" /> Preload
      </span>
    );
  }
  if (action === 'unload_model') {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-500">
        <PowerOff className="h-3 w-3" /> Unload
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-500">
      <Globe className="h-3 w-3" /> Webhook
    </span>
  );
}

function HarnessHooksPanelDemo({ tabbed }: { tabbed: boolean }) {
  const [tab, setTab] = useState<'overview' | 'hooks'>('hooks');
  const [hooks, setHooks] = useState<MockHook[]>(INITIAL_HOOKS);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState<HookTrigger>('on_model_select');
  const [modelPattern, setModelPattern] = useState('local/*');
  const [action, setAction] = useState<HookAction>('preload_model');
  const [webhookUrl, setWebhookUrl] = useState('http://homelab.local/webhook');
  const [testingId, setTestingId] = useState<string | null>(null);

  function handleTest(id: string) {
    setTestingId(id);
    setTimeout(() => {
      setHooks((prev) =>
        prev.map((h) =>
          h.id === id
            ? { ...h, lastStatus: 'ok', lastDurationMs: 118, lastError: undefined }
            : h,
        ),
      );
      setTestingId(null);
    }, 350);
  }

  function handleAdd() {
    if (!name.trim()) return;
    setHooks((prev) => [
      ...prev,
      {
        id: `hook-${Date.now()}`,
        name: name.trim(),
        enabled: true,
        trigger,
        modelPattern: trigger === 'on_model_select' ? modelPattern.trim() || undefined : undefined,
        action,
        providerName: action !== 'http_webhook' ? 'Local Ollama' : undefined,
        modelName: action !== 'http_webhook' ? '{{model}}' : undefined,
        webhookUrl: action === 'http_webhook' ? webhookUrl.trim() : undefined,
      },
    ]);
    setName('');
    setAdding(false);
  }

  const hooksContent = (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Webhook className="h-3.5 w-3.5 text-[#d9622b]" />
          Lifecycle Hooks
          <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
            {hooks.filter((h) => h.enabled).length}/{hooks.length} active
          </span>
        </div>
        <Button type="button" size="sm" variant="secondary" onClick={() => setAdding((v) => !v)}>
          <Plus className="mr-1 h-3 w-3" /> Add Hook
        </Button>
      </div>

      {adding && (
        <div className="space-y-2.5 rounded-lg border border-border bg-muted/25 p-3 text-xs">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Hook name (e.g. Preload local coder)"
          />
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[10px] text-muted-foreground">Trigger</span>
              <select
                value={trigger}
                onChange={(e) => setTrigger(e.target.value as HookTrigger)}
                className="w-full rounded-md border border-border bg-background px-2 py-1 text-[11px]"
              >
                <option value="on_connect">on_connect (Sandbox start)</option>
                <option value="on_stop">on_stop (Sandbox stop)</option>
                <option value="on_model_select">on_model_select (Model chosen)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-muted-foreground">Action</span>
              <select
                value={action}
                onChange={(e) => setAction(e.target.value as HookAction)}
                className="w-full rounded-md border border-border bg-background px-2 py-1 text-[11px]"
              >
                <option value="preload_model">Preload Model (Ollama / LM Studio / Custom)</option>
                <option value="unload_model">Unload Model (Free VRAM)</option>
                <option value="http_webhook">HTTP Webhook (Templated JSON)</option>
              </select>
            </label>
          </div>
          {trigger === 'on_model_select' && (
            <Input
              value={modelPattern}
              onChange={(e) => setModelPattern(e.target.value)}
              placeholder="Model glob/regex filter (e.g. local/* or *qwen*)"
            />
          )}
          {action === 'http_webhook' && (
            <div className="space-y-1">
              <Input
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://..."
              />
              <p className="text-[10px] text-muted-foreground">
                Placeholders: <code>{'{{model}}'}</code>, <code>{'{{harness}}'}</code>,{' '}
                <code>{'{{connectionId}}'}</code>, <code>{'{{event}}'}</code> · 10s non-blocking timeout
              </p>
            </div>
          )}
          <div className="flex justify-end gap-1.5">
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button type="button" size="sm" onClick={handleAdd} disabled={!name.trim()}>
              Save Hook
            </Button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {hooks.map((hook) => (
          <div
            key={hook.id}
            className="rounded-lg border border-border/70 bg-card p-2.5 text-xs transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <input
                  type="checkbox"
                  checked={hook.enabled}
                  onChange={() =>
                    setHooks((prev) =>
                      prev.map((h) => (h.id === hook.id ? { ...h, enabled: !h.enabled } : h)),
                    )
                  }
                  aria-label={`Toggle ${hook.name}`}
                />
                <span className={`truncate font-medium ${hook.enabled ? 'text-foreground' : 'text-muted-foreground line-through'}`}>
                  {hook.name}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 px-1.5 text-[10px]"
                  onClick={() => handleTest(hook.id)}
                  disabled={testingId === hook.id}
                >
                  <Play className="mr-1 h-2.5 w-2.5" />
                  {testingId === hook.id ? 'Running…' : 'Test'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                  onClick={() => setHooks((prev) => prev.filter((h) => h.id !== hook.id))}
                  aria-label={`Delete ${hook.name}`}
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
                <Zap className="h-2.5 w-2.5 text-amber-500" />
                {TRIGGER_LABELS[hook.trigger]}
              </span>
              {hook.modelPattern && (
                <span className="rounded border border-border px-1.5 py-0.5 font-mono text-muted-foreground">
                  match: {hook.modelPattern}
                </span>
              )}
              <ActionBadge action={hook.action} />
              <span className="truncate text-muted-foreground">
                {hook.action === 'http_webhook'
                  ? hook.webhookUrl
                  : `${hook.providerName} → ${hook.modelName}`}
              </span>
            </div>

            {hook.lastStatus && (
              <div className="mt-1.5 flex items-center gap-1.5 text-[10px]">
                {hook.lastStatus === 'ok' ? (
                  <span className="inline-flex items-center gap-1 text-emerald-500">
                    <CheckCircle2 className="h-3 w-3" /> Last run OK ({hook.lastDurationMs}ms)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-500">
                    <AlertCircle className="h-3 w-3" /> {hook.lastError}
                  </span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="rounded-xl border border-border bg-background p-4 text-xs shadow-sm">
      <div className="mb-3 flex items-center justify-between border-b border-border/60 pb-2.5">
        <div>
          <div className="font-semibold text-foreground">Codex Harness</div>
          <div className="text-[10px] text-muted-foreground">Sandbox running · Standard context tier</div>
        </div>
        {tabbed && (
          <div className="flex gap-1 rounded-md bg-muted/60 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setTab('overview')}
              className={`rounded px-2 py-0.5 ${tab === 'overview' ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground'}`}
            >
              Overview &amp; Models
            </button>
            <button
              type="button"
              onClick={() => setTab('hooks')}
              className={`rounded px-2 py-0.5 ${tab === 'hooks' ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground'}`}
            >
              Hooks ({hooks.length})
            </button>
          </div>
        )}
      </div>

      {tabbed && tab === 'overview' ? (
        <p className="py-6 text-center text-[11px] text-muted-foreground">
          Existing Sandbox controls &amp; Models list live here; switch to the <strong>Hooks</strong> tab to configure lifecycle hooks.
        </p>
      ) : (
        hooksContent
      )}
    </div>
  );
}

export function HarnessLifecycleHooksProposalPage() {
  const variants: ProposalVariant[] = [
    {
      id: 'inline-section',
      label: 'Option A · Inline Hooks Section',
      note: 'Renders directly below the Models list inside Settings → Harnesses → <Harness> with inline Add/Test/Toggle controls.',
      preferred: true,
      render: () => <HarnessHooksPanelDemo tabbed={false} />,
    },
    {
      id: 'tabbed-section',
      label: 'Option B · Dedicated Hooks Tab',
      note: 'Separates Overview & Models from Hooks via a top sub-tab inside the Harness Detail Card to keep long model lists uncluttered.',
      render: () => <HarnessHooksPanelDemo tabbed={true} />,
    },
  ];

  return (
    <ProposalShell
      title="Harness Lifecycle Hooks & Model Preloading"
      sourcePath="src/components/SettingsModal.tsx"
      whereUsed="Settings → Harnesses → <Harness> → Hooks"
      summary="Add per-harness lifecycle hooks (on_connect, on_stop, on_model_select) supporting non-blocking model preload/unload and templated HTTP webhooks."
      issues={[
        'Harnesses cannot automatically preload or unload local models when connecting, stopping, or switching models.',
        'No observable last-run status or test-fire action for lifecycle automation.',
      ]}
      before={<HarnessCardShowcase />}
      variants={variants}
    />
  );
}
