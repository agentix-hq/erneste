import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { Switch } from '../../components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { Marker } from '../../components/ui/marker';
import { builtInThemes } from '../../lib/themes';

const TOKEN_SWATCHES = [
  { name: '--bg', role: 'Canvas background' },
  { name: '--side', role: 'Sidebar & chrome surface' },
  { name: '--card', role: 'Elevated card & input surface' },
  { name: '--border', role: 'Hairline borders & dividers' },
  { name: '--text', role: 'Primary foreground text' },
  { name: '--muted', role: 'Secondary & metadata text' },
  { name: '--accent', role: 'Primary interactive accent' },
];

const RADII = [
  { label: 'rounded-sm (4px)', className: 'rounded-sm' },
  { label: 'rounded-md (6px)', className: 'rounded-md' },
  { label: 'rounded-lg (8px)', className: 'rounded-lg' },
  { label: 'rounded-xl (12px)', className: 'rounded-xl' },
  { label: 'rounded-full', className: 'rounded-full' },
];

export function DesignSystemPage() {
  const [switchOn, setSwitchOn] = useState(true);

  return (
    <div className="space-y-10">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-6">
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
          Design System
        </h1>
        <p className="text-xs text-[var(--muted)]">
          Live CSS custom properties, typography scales, spacing rhythm, and base UI primitives.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          Color Tokens
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {TOKEN_SWATCHES.map((token) => (
            <div
              key={token.name}
              className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)]"
            >
              <div
                className="h-14 w-full border-b border-[var(--border)]"
                style={{ background: `var(${token.name})` }}
              />
              <div className="p-2">
                <div className="font-mono text-[11px] font-medium text-[var(--text)]">
                  {token.name}
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--muted)]">{token.role}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          Built-in Theme Presets ({builtInThemes.length})
        </h2>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          {builtInThemes.map((theme) => (
            <div
              key={theme.id}
              className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2.5"
            >
              <div className="mb-2 text-xs font-medium text-[var(--text)]">{theme.name}</div>
              <div className="flex gap-1">
                {['canvas', 'sidebar', 'surface', 'border', 'text', 'accent'].map((k) => (
                  <span
                    key={k}
                    title={`${k}: ${theme.colors[k]}`}
                    className="h-4 flex-1 rounded-sm border border-black/20"
                    style={{ background: theme.colors[k] }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          Typography
        </h2>
        <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--card)]">
          <div className="flex items-baseline justify-between gap-4 px-4 py-3">
            <span style={{ fontFamily: "'Instrument Serif', serif", fontSize: '28px' }}>
              Erneste — Instrument Serif
            </span>
            <span className="font-mono text-[10px] text-[var(--muted)]">Brand / Display</span>
          </div>
          <div className="flex items-baseline justify-between gap-4 px-4 py-3">
            <span className="text-base font-semibold">Inter Semibold 16px — Section Heading</span>
            <span className="font-mono text-[10px] text-[var(--muted)]">UI Heading</span>
          </div>
          <div className="flex items-baseline justify-between gap-4 px-4 py-3">
            <span className="text-[13px]">
              Inter Regular 13px — Default body copy for chat, lists, and settings controls.
            </span>
            <span className="font-mono text-[10px] text-[var(--muted)]">Body (13px base)</span>
          </div>
          <div className="flex items-baseline justify-between gap-4 px-4 py-3">
            <span className="font-mono text-xs text-[var(--muted)]">
              JetBrains Mono 12px — execute → github.create_pull_request
            </span>
            <span className="font-mono text-[10px] text-[var(--muted)]">Code / Tool IDs</span>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          Radii & Density
        </h2>
        <div className="flex flex-wrap gap-3">
          {RADII.map((r) => (
            <div
              key={r.label}
              className="flex flex-col items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3"
            >
              <div
                className={`h-10 w-16 border border-[var(--border)] bg-[var(--bg)] ${r.className}`}
              />
              <span className="font-mono text-[10px] text-[var(--muted)]">{r.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          Base Primitives
        </h2>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
            <div className="text-xs font-medium text-[var(--muted)]">Buttons</div>
            <div className="flex flex-wrap items-center gap-2">
              <Button>Default</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="destructive">Destructive</Button>
              <Button size="sm">Small</Button>
            </div>
          </div>

          <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
            <div className="text-xs font-medium text-[var(--muted)]">Badges & Markers</div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge>Default</Badge>
              <Badge className="border border-[var(--border)] bg-[var(--bg)]">Outlined</Badge>
              <Badge className="bg-[var(--accent)] text-white">Accent</Badge>
              <span className="mx-1 h-4 w-px bg-[var(--border)]" />
              <Marker status="streaming" />
              <Marker status="waiting" />
              <Marker status="done" />
              <Marker status="error" />
              <Marker status="idle" />
            </div>
          </div>

          <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
            <div className="text-xs font-medium text-[var(--muted)]">Inputs & Switch</div>
            <div className="space-y-2.5">
              <Input placeholder="Filter sessions or tools…" />
              <Textarea rows={2} placeholder="Agent instructions…" />
              <label className="flex items-center gap-2 text-xs text-[var(--text)]">
                <Switch checked={switchOn} onCheckedChange={setSwitchOn} />
                <span>Guardian review {switchOn ? 'enabled' : 'disabled'}</span>
              </label>
            </div>
          </div>

          <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
            <div className="text-xs font-medium text-[var(--muted)]">Tabs</div>
            <Tabs defaultValue="general">
              <TabsList>
                <TabsTrigger value="general">General</TabsTrigger>
                <TabsTrigger value="permissions">Permissions</TabsTrigger>
                <TabsTrigger value="usage">Usage</TabsTrigger>
              </TabsList>
              <TabsContent value="general" className="mt-2 text-xs text-[var(--muted)]">
                Default harness and model preferences for this session.
              </TabsContent>
              <TabsContent value="permissions" className="mt-2 text-xs text-[var(--muted)]">
                Fail-closed MCP permission policy (allow / ask / deny).
              </TabsContent>
              <TabsContent value="usage" className="mt-2 text-xs text-[var(--muted)]">
                Token and quota telemetry per harness run.
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </section>
    </div>
  );
}
