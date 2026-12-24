import { useState } from 'react';
import {
  Globe,
  Hand,
  Bot,
  RotateCw,
  ArrowLeft,
  ArrowRight,
  Lock,
  Monitor,
  User,
  ShieldAlert,
  CheckCircle2,
  MousePointerClick,
} from 'lucide-react';
import { ProposalShell } from '../../components/ProposalShell';

function BrowserOptionA() {
  const [owner, setOwner] = useState<'agent' | 'user'>('agent');
  const [streamMode, setStreamMode] = useState<'cdp' | 'novnc'>('cdp');
  const [handoffRequested, setHandoffRequested] = useState(true);

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden text-xs">
      {/* Top browser chrome */}
      <div className="flex items-center gap-1.5 border-b border-[var(--border)] px-2.5 py-2 bg-[var(--bg)]">
        <div className="flex items-center gap-1 text-[var(--muted)]">
          <button className="p-1 rounded hover:bg-[var(--surface)]"><ArrowLeft className="w-3.5 h-3.5" /></button>
          <button className="p-1 rounded hover:bg-[var(--surface)]"><ArrowRight className="w-3.5 h-3.5" /></button>
          <button className="p-1 rounded hover:bg-[var(--surface)]"><RotateCw className="w-3.5 h-3.5" /></button>
        </div>
        <div className="flex-1 flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--text)] truncate">
          <Lock className="w-3 h-3 text-emerald-500 shrink-0" />
          <span className="truncate">https://billing.cloud-provider.example/login</span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] text-[var(--muted)]">
          <User className="w-3 h-3" /> work-bot
        </span>
        <button
          onClick={() => setStreamMode(streamMode === 'cdp' ? 'novnc' : 'cdp')}
          className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--muted)] hover:text-[var(--text)]"
        >
          <Monitor className="w-3 h-3" />
          {streamMode === 'cdp' ? 'CDP' : 'noVNC'}
        </button>
      </div>

      {/* Handoff / ownership bar */}
      {handoffRequested && owner === 'agent' ? (
        <div className="flex items-center justify-between gap-2 bg-amber-500/10 border-b border-amber-500/25 px-3 py-2">
          <div className="flex items-center gap-2 text-amber-400">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span className="text-[11px]">
              <strong>Agent paused (request_handoff):</strong> 2FA login required to continue.
            </span>
          </div>
          <button
            onClick={() => {
              setOwner('user');
              setHandoffRequested(false);
            }}
            className="inline-flex items-center gap-1 rounded-md bg-amber-500 text-black font-medium px-2.5 py-1 text-[11px] hover:bg-amber-400 shrink-0"
          >
            <Hand className="w-3 h-3" /> Take Over
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-1.5 bg-[var(--surface)]">
          <div className="flex items-center gap-1.5 text-[11px]">
            {owner === 'user' ? (
              <>
                <span className="w-2 h-2 rounded-full bg-blue-500" />
                <span className="font-medium text-[var(--text)]">You control this tab</span>
                <span className="text-[var(--muted)]">· Agent can read snapshots only</span>
              </>
            ) : (
              <>
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span className="font-medium text-[var(--text)]">Agent controls this tab</span>
              </>
            )}
          </div>
          <button
            onClick={() => setOwner(owner === 'user' ? 'agent' : 'user')}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--text)] hover:bg-[var(--bg)]"
          >
            {owner === 'user' ? (
              <>
                <Bot className="w-3 h-3" /> Hand Back to Agent
              </>
            ) : (
              <>
                <Hand className="w-3 h-3" /> Take Over
              </>
            )}
          </button>
        </div>
      )}

      {/* Simulated streamed viewport */}
      <div className="p-5 bg-[var(--bg)] min-h-[200px] flex flex-col items-center justify-center">
        <div className="w-full max-w-[260px] rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5 shadow-sm">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[var(--accent)]" />
            <span className="font-semibold text-[var(--text)]">Cloud Billing Portal</span>
          </div>
          <div className="space-y-1.5">
            <div className="h-7 rounded border border-[var(--border)] bg-[var(--bg)] px-2 flex items-center text-[11px] text-[var(--muted)]">
              andrew@example.com
            </div>
            <div className="h-7 rounded border border-amber-500/50 bg-[var(--bg)] px-2 flex items-center text-[11px] text-[var(--text)]">
              2FA Code: • • • • • •
            </div>
          </div>
          <div className="h-7 rounded bg-[var(--accent)]/90 text-white font-medium flex items-center justify-center text-[11px]">
            Verify &amp; Sign In
          </div>
        </div>
        <div className="mt-3 text-[10px] text-[var(--muted)]">
          Live {streamMode.toUpperCase()} stream · Shared Chromium Worker · Profile: work-bot
        </div>
      </div>
    </div>
  );
}

function BrowserOptionB() {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden text-xs">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2 bg-[var(--bg)]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 text-emerald-400 px-1.5 py-0.5 text-[10px] font-medium">
            <Bot className="w-3 h-3" /> Live
          </span>
          <span className="truncate text-[11px] font-medium text-[var(--text)]">
            docs.example.com/pricing
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] text-[var(--muted)]">CDP · default</span>
          <button className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--text)]">
            <Hand className="w-3 h-3" /> Take Over
          </button>
        </div>
      </div>

      {/* Viewport */}
      <div className="p-4 bg-[var(--bg)] border-b border-[var(--border)]">
        <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2">
          <div className="text-[11px] font-semibold text-[var(--text)]">Pricing Plans</div>
          <div className="grid grid-cols-3 gap-2 text-[10px]">
            <div className="rounded border border-[var(--border)] p-2">
              <div className="font-medium text-[var(--text)]">Starter</div>
              <div className="text-[var(--muted)]">$0/mo</div>
            </div>
            <div className="rounded border border-[var(--accent)] bg-[var(--accent)]/5 p-2">
              <div className="font-medium text-[var(--text)]">Pro</div>
              <div className="text-[var(--accent)]">$20/mo</div>
            </div>
            <div className="rounded border border-[var(--border)] p-2">
              <div className="font-medium text-[var(--text)]">Team</div>
              <div className="text-[var(--muted)]">$49/mo</div>
            </div>
          </div>
        </div>
      </div>

      {/* Action timeline */}
      <div className="px-3 py-2 space-y-1.5 bg-[var(--surface)]">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
          Agent Browser Trace
        </div>
        <div className="flex items-center gap-2 text-[11px] text-[var(--muted)]">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          <span className="font-mono text-[10px] text-[var(--text)]">navigate</span>
          <span className="truncate">https://docs.example.com/pricing</span>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-[var(--muted)]">
          <MousePointerClick className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          <span className="font-mono text-[10px] text-[var(--text)]">snapshot</span>
          <span className="truncate">Captured 42 aria-ref nodes (Pro = $20/mo)</span>
        </div>
      </div>
    </div>
  );
}

export function BuiltinServerBrowserProposalPage() {
  return (
    <ProposalShell
      title="Built-in Server Browser (Right Side Panel)"
      sourcePath="src/components/BrowserPanel.tsx"
      whereUsed="Right sidebar tab in ChatWorkspace when an agent or Bot opens a server-side Chromium session."
      summary="Live server-side Chromium streaming (CDP screencast + optional noVNC) with persistent named profiles and explicit Take Over / Hand Back ownership controls."
      issues={[
        'Agents and Bots have no observable, interactive browser surface in the right side panel.',
        'Login walls and 2FA/CAPTCHAs block autonomous runs without a clean human handoff mechanism.',
        'Users need clear visibility into whether the agent or human currently owns the tab.',
      ]}
      before={
        <div className="rounded-md border border-dashed border-[var(--border)] px-3 py-8 text-center text-[11px] text-[var(--muted)]">
          No built-in browser panel exists today. Agents rely on static web fetch only.
        </div>
      }
      variants={[
        {
          id: 'a',
          label: 'Option A: Chrome + Handoff Banner',
          preferred: true,
          note: 'Full browser toolbar (nav, URL, profile badge, CDP/noVNC toggle) with a high-contrast contextual banner when the agent calls request_handoff.',
          render: () => <BrowserOptionA />,
        },
        {
          id: 'b',
          label: 'Option B: Compact Viewport + Action Trace',
          note: 'Minimalist header paired with a live aria-ref action trace below the viewport so users can audit Bot steps.',
          render: () => <BrowserOptionB />,
        },
      ]}
    />
  );
}
