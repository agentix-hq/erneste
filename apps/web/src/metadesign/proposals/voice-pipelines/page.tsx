import { useMemo, useState } from 'react';
import {
  AudioLines,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  Ear,
  Maximize2,
  Mic,
  Minus,
  MoreHorizontal,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Route,
  ShieldCheck,
  Sparkles,
  Upload,
  Volume2,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Switch } from '../../../components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '../../../components/ui/tabs';
import {
  AGENTS_MOCK,
  BASE_MODELS_MOCK,
  COMMAND_SETS_MOCK,
  INITIAL_PIPELINES_MOCK,
  ROUTERS_MOCK,
  SATELLITES_MOCK,
  STATIC_COMMAND_RULES_MOCK,
  STT_PROVIDERS_MOCK,
  TTS_PROVIDERS_MOCK,
  WAKE_WORDS_MOCK,
  matchStaticCommand,
  scopeLabel,
  type AgentOverrideMock,
  type PipelineMock,
  type PipelineNodeKind,
  type VoicePermissionScope,
} from './mock-data';

type LeftPaneSelection =
  | { kind: 'pipeline'; id: string }
  | { kind: 'wake_words' }
  | { kind: 'satellites' };

const ACTIVE_EDGE = '#34d399'; // crisp emerald matching "In use" path in reference
const STANDBY_EDGE = 'rgba(245, 240, 232, 0.24)';
const OFFLINE_EDGE = 'rgba(245, 240, 232, 0.14)';

function nodeSubtitle(pipeline: PipelineMock, kind: PipelineNodeKind): string {
  switch (kind) {
    case 'wake_word': {
      const names = pipeline.wakeWordIds
        .map((id) => WAKE_WORDS_MOCK.find((w) => w.id === id)?.name)
        .filter(Boolean);
      return names.length > 0 ? names.join(', ') : pipeline.isDefault ? 'Manual trigger' : 'Unbound';
    }
    case 'stt': {
      const p = STT_PROVIDERS_MOCK.find((s) => s.id === pipeline.sttProviderId) ?? STT_PROVIDERS_MOCK[0];
      return p.label.replace(/^Active default \(|\)$/g, '').replace('AIR Voice · ', '');
    }
    case 'static_commands': {
      if (pipeline.staticCommandSetIds.length === 0) return 'Bypassed';
      const count = STATIC_COMMAND_RULES_MOCK.filter((r) => pipeline.staticCommandSetIds.includes(r.setId)).length;
      return `${count} rule${count === 1 ? '' : 's'} · slots`;
    }
    case 'target': {
      if (pipeline.targetKind === 'agent') {
        const a = AGENTS_MOCK.find((x) => x.id === pipeline.agentProfileId) ?? AGENTS_MOCK[0];
        return a.name;
      }
      const r = ROUTERS_MOCK.find((x) => x.id === pipeline.routerId) ?? ROUTERS_MOCK[0];
      return r.name;
    }
    case 'tts': {
      return pipeline.ttsVoice || 'Default voice';
    }
  }
}

function nodeCaption(pipeline: PipelineMock, kind: PipelineNodeKind): string {
  switch (kind) {
    case 'wake_word':
      return pipeline.wakeWordIds.length > 0
        ? `≥ ${pipeline.wakeThresholdOverride.toFixed(2)}`
        : 'Default';
    case 'stt':
      return `${pipeline.vadSilenceMs}ms VAD`;
    case 'static_commands':
      if (pipeline.staticCommandSetIds.length === 0) return 'Off';
      return pipeline.useDecisionClassifier ? '+ /v1/decision' : 'YAML slots';
    case 'target': {
      if (pipeline.targetKind === 'agent') {
        const scope = pipeline.agentOverride.permissionScope || pipeline.permissionScope;
        return scopeLabel(scope);
      }
      const n = Object.keys(pipeline.agentOverrides).length;
      return `${n} override${n === 1 ? '' : 's'}`;
    }
    case 'tts': {
      const p = TTS_PROVIDERS_MOCK.find((t) => t.id === pipeline.ttsProviderId) ?? TTS_PROVIDERS_MOCK[0];
      return p.streaming ? '24 kHz' : p.kind;
    }
  }
}

/**
 * Top workflow canvas styled after the reference:
 * dark dot-grid canvas, smooth curved SVG connectors (active emerald / standby / dashed off),
 * clean graph nodes, optional fast-path bypass curve, bottom legend + zoom controls.
 */
function PipelineFlowCanvas({
  pipeline,
  selectedNode,
  zoom,
  onZoom,
  onSelectNode,
  onToggleStatic,
}: {
  pipeline: PipelineMock;
  selectedNode: PipelineNodeKind;
  zoom: number;
  onZoom: (next: number) => void;
  onSelectNode: (kind: PipelineNodeKind) => void;
  onToggleStatic: () => void;
}) {
  const staticEnabled = pipeline.staticCommandSetIds.length > 0;
  const activeRouter = ROUTERS_MOCK.find((r) => r.id === pipeline.routerId) ?? ROUTERS_MOCK[0];
  const candidateAgents =
    pipeline.targetKind === 'router'
      ? activeRouter.candidateAgentIds.map((id) => AGENTS_MOCK.find((a) => a.id === id)!).filter(Boolean)
      : [AGENTS_MOCK.find((a) => a.id === pipeline.agentProfileId) ?? AGENTS_MOCK[0]];

  // 2-row branching graph fitting cleanly in a 2fr pane with zero horizontal scroll:
  //   Wake Word -> STT -> Static Rules --(match / emerald)--> TTS
  //                                    \-(miss)-------------> Target (Router/Agent) -> TTS
  const CW = 780;
  const CH = 258;
  const nodes: Array<{
    kind: PipelineNodeKind;
    colLabel: string;
    title: string;
    icon: typeof Ear;
    x: number;
    y: number;
    w: number;
    h: number;
    online: boolean;
    hasPlus?: boolean;
  }> = [
    { kind: 'wake_word', colLabel: 'Trigger', title: 'Wake', icon: Ear, x: 14, y: 94, w: 148, h: 64, online: pipeline.wakeWordIds.length > 0 || pipeline.isDefault },
    { kind: 'stt', colLabel: 'Transcribe', title: 'STT', icon: Mic, x: 186, y: 94, w: 112, h: 64, online: true },
    { kind: 'static_commands', colLabel: 'Static / Target', title: 'Static Rules', icon: Zap, x: 332, y: 38, w: 174, h: 64, online: staticEnabled, hasPlus: true },
    { kind: 'target', colLabel: '', title: nodeSubtitle(pipeline, 'target'), icon: pipeline.targetKind === 'router' ? Route : Bot, x: 332, y: 150, w: 174, h: 64, online: true, hasPlus: pipeline.targetKind === 'router' },
    { kind: 'tts', colLabel: 'Speak', title: 'TTS', icon: Volume2, x: 634, y: 94, w: 132, h: 64, online: true },
  ];

  const isSelected = (kind: PipelineNodeKind) => selectedNode === kind;
  const isFlowActive = pipeline.enabled;
  const strokeFor = (active: boolean, dashed = false) =>
    active ? ACTIVE_EDGE : dashed ? OFFLINE_EDGE : STANDBY_EDGE;

  return (
    <div className="relative overflow-hidden border-b border-[var(--border)] bg-[#111216]">
      {/* Subtle dot grid matching reference */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: 'radial-gradient(rgba(255,255,255,0.085) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      />

      {/* Responsive zoomed canvas stage (all 5 nodes visible with zero horizontal scroll) */}
      <div className="relative flex items-center justify-center px-3 pt-4 pb-3">
        <div
          className="relative w-full transition-transform duration-150"
          style={{
            aspectRatio: `${CW} / ${CH}`,
            transform: `scale(${zoom})`,
            transformOrigin: 'center center',
          }}
        >
          {/* Stage column labels */}
          {[
            { label: 'Trigger', x: 14, w: 148 },
            { label: 'Transcribe', x: 186, w: 112 },
            { label: 'Static / Target', x: 332, w: 174 },
            { label: 'Speak', x: 634, w: 132 },
          ].map((col) => (
            <div
              key={col.label}
              className="pointer-events-none absolute text-center text-[11px] font-medium text-[#8b8e99]"
              style={{
                left: `${(col.x / CW) * 100}%`,
                top: `${(10 / CH) * 100}%`,
                width: `${(col.w / CW) * 100}%`,
              }}
            >
              {col.label}
            </div>
          ))}

          {/* Curved bezier SVG edges matching reference screenshot */}
          <svg
            viewBox={`0 0 ${CW} ${CH}`}
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          >
            {/* Wake Word -> STT */}
            <path
              d="M 162 126 C 174 126, 174 126, 186 126"
              fill="none"
              stroke={strokeFor(isFlowActive)}
              strokeWidth={isFlowActive ? 2 : 1.5}
              strokeDasharray={isFlowActive ? undefined : '4 4'}
            />

            {/* STT -> Static Rules (upper branch) */}
            <path
              d="M 298 126 C 316 126, 312 70, 332 70"
              fill="none"
              stroke={strokeFor(isFlowActive && staticEnabled, !staticEnabled)}
              strokeWidth={isFlowActive && staticEnabled ? 2 : 1.5}
              strokeDasharray={!staticEnabled || !isFlowActive ? '4 4' : undefined}
            />

            {/* STT -> Target (lower fallback / direct branch when Static is off) */}
            <path
              d="M 298 126 C 316 126, 312 182, 332 182"
              fill="none"
              stroke={strokeFor(isFlowActive)}
              strokeWidth={isFlowActive ? (staticEnabled ? 1.5 : 2) : 1.5}
              strokeDasharray={!isFlowActive ? '4 4' : undefined}
            />

            {/* Static Rules -> TTS (emerald fast path) */}
            <path
              d="M 506 70 C 570 70, 570 118, 634 118"
              fill="none"
              stroke={strokeFor(isFlowActive && staticEnabled, !staticEnabled)}
              strokeWidth={isFlowActive && staticEnabled ? 2 : 1.5}
              strokeDasharray={!staticEnabled || !isFlowActive ? '4 4' : undefined}
            />

            {/* Target -> TTS (agent/router reply stream) */}
            <path
              d="M 506 182 C 570 182, 570 134, 634 134"
              fill="none"
              stroke={strokeFor(isFlowActive)}
              strokeWidth={isFlowActive ? 2 : 1.5}
              strokeDasharray={!isFlowActive ? '4 4' : undefined}
            />

            {/* Small arrow ticks entering TTS */}
            {staticEnabled && isFlowActive && (
              <path
                d="M 628 114 L 634 118 L 628 122"
                fill="none"
                stroke={ACTIVE_EDGE}
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {isFlowActive && (
              <path
                d="M 628 130 L 634 134 L 628 138"
                fill="none"
                stroke={ACTIVE_EDGE}
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </svg>

          {/* Edge pill badges matching screenshot ("LAN" / "Tailscale" / "Full access") */}
          <div
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border px-2 py-0.5 text-[9.5px] font-medium"
            style={{
              left: `${(572 / CW) * 100}%`,
              top: `${(76 / CH) * 100}%`,
              background: staticEnabled && isFlowActive ? 'rgba(16, 185, 129, 0.14)' : '#17181d',
              borderColor: staticEnabled && isFlowActive ? 'rgba(52, 211, 153, 0.55)' : 'rgba(255,255,255,0.14)',
              color: staticEnabled && isFlowActive ? '#6ee7b7' : '#8b8e99',
            }}
          >
            {staticEnabled ? 'match' : 'off'}
          </div>
          <div
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border px-2 py-0.5 text-[9.5px] font-medium"
            style={{
              left: `${(572 / CW) * 100}%`,
              top: `${(178 / CH) * 100}%`,
              background: '#17181d',
              borderColor: isFlowActive ? 'rgba(52, 211, 153, 0.45)' : 'rgba(255,255,255,0.14)',
              color: isFlowActive ? '#c9d2e0' : '#8b8e99',
            }}
          >
            {staticEnabled ? 'miss → LLM' : 'stream'}
          </div>

          {/* Candidate agent micro-pills below Router node */}
          {pipeline.targetKind === 'router' && (
            <div
              className="pointer-events-none absolute flex -translate-x-1/2 items-center gap-1"
              style={{
                left: `${(419 / CW) * 100}%`,
                top: `${(224 / CH) * 100}%`,
              }}
            >
              {candidateAgents.slice(0, 3).map((agent) => {
                const hasOverride = Boolean(pipeline.agentOverrides[agent.id]);
                return (
                  <span
                    key={agent.id}
                    className="whitespace-nowrap rounded-full border px-1.5 py-0 text-[9px]"
                    style={{
                      background: hasOverride ? 'rgba(124, 156, 255, 0.14)' : '#17181d',
                      borderColor: hasOverride ? 'rgba(124, 156, 255, 0.5)' : 'rgba(255,255,255,0.12)',
                      color: hasOverride ? '#bfd0ff' : '#8b8e99',
                    }}
                  >
                    {agent.name}
                  </span>
                );
              })}
            </div>
          )}

          {/* Clean graph nodes (edges connect flush to card borders) */}
          {nodes.map((node) => {
            const Icon = node.icon;
            const selected = isSelected(node.kind);
            const isDisabledNode = node.kind === 'static_commands' && !staticEnabled;
            return (
              <div
                key={node.kind}
                className="absolute"
                style={{
                  left: `${(node.x / CW) * 100}%`,
                  top: `${(node.y / CH) * 100}%`,
                  width: `${(node.w / CW) * 100}%`,
                  height: `${(node.h / CH) * 100}%`,
                }}
              >
                <button
                  type="button"
                  onClick={() => onSelectNode(node.kind)}
                  aria-pressed={selected}
                  className="group relative flex h-full w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 text-left transition-all"
                  style={{
                    background: selected ? '#1d2130' : '#18191e',
                    border: `${selected ? 1.5 : 1}px ${isDisabledNode ? 'dashed' : 'solid'} ${
                      selected ? '#7c9cff' : isDisabledNode ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.14)'
                    }`,
                    boxShadow: selected
                      ? '0 0 0 3px rgba(124, 156, 255, 0.18), 0 8px 24px rgba(0,0,0,0.45)'
                      : '0 2px 8px rgba(0,0,0,0.28)',
                    opacity: isDisabledNode && !selected ? 0.65 : 1,
                    borderRadius: 12,
                  }}
                >
                  <span
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
                    style={{
                      background: selected ? 'rgba(124, 156, 255, 0.16)' : 'rgba(255,255,255,0.06)',
                      color: selected ? '#a7bcff' : '#c6c9d2',
                    }}
                  >
                    <Icon size={13} />
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-semibold text-[#eef0f6]">
                      {node.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 text-[9.5px] text-[#9aa0ad]">
                      <span
                        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{
                          background: node.online && isFlowActive ? ACTIVE_EDGE : '#565a66',
                        }}
                      />
                      <span className="truncate">{nodeCaption(pipeline, node.kind)}</span>
                    </div>
                  </div>
                </button>

                {/* Reference-style circular `+` quick action attached to right edge */}
                {node.hasPlus && (
                  <button
                    type="button"
                    title={
                      node.kind === 'static_commands'
                        ? staticEnabled
                          ? 'Inspect / toggle static commands'
                          : 'Enable static commands'
                        : 'Edit router overrides'
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      if (node.kind === 'static_commands' && !staticEnabled) {
                        onToggleStatic();
                      }
                      onSelectNode(node.kind);
                    }}
                    className="absolute top-1/2 -right-3 z-30 flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-0 text-white shadow-md transition-transform hover:scale-110"
                    style={{ background: '#5b76d6' }}
                  >
                    <Plus size={11} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom legend + zoom controls bar matching reference screenshot */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] bg-[#131419]/90 px-4 py-2 text-[10px] text-[#8b8e99]">
        <div className="flex flex-wrap items-center gap-3.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-[2px] w-3 rounded" style={{ background: ACTIVE_EDGE }} />
            Active
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-[1.5px] w-3 rounded" style={{ background: STANDBY_EDGE }} />
            Standby
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0 w-3 border-t border-dashed"
              style={{ borderColor: 'rgba(255,255,255,0.3)' }}
            />
            Off / Skip
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: '#7c9cff' }} />
            Selected (edit below)
          </span>
        </div>

        <div className="inline-flex items-center gap-0.5 rounded-md border border-white/10 bg-[#18191e] p-0.5">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => onZoom(Math.max(0.75, Number((zoom - 0.1).toFixed(2))))}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[#9aa0ad] hover:bg-white/10 hover:text-white"
            style={{ background: 'transparent', border: 'none' }}
          >
            <Minus size={11} />
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => onZoom(Math.min(1.15, Number((zoom + 0.1).toFixed(2))))}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[#9aa0ad] hover:bg-white/10 hover:text-white"
            style={{ background: 'transparent', border: 'none' }}
          >
            <Plus size={11} />
          </button>
          <button
            type="button"
            aria-label="Reset zoom"
            onClick={() => onZoom(1)}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[#9aa0ad] hover:bg-white/10 hover:text-white"
            style={{ background: 'transparent', border: 'none' }}
          >
            <Maximize2 size={11} />
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Flat, calm detail & edit form rendered seamlessly directly beneath the canvas.
 */
function NodeDetailForm({
  pipeline,
  node,
  onChange,
  onSetDefault,
}: {
  pipeline: PipelineMock;
  node: PipelineNodeKind;
  onChange: (patch: Partial<PipelineMock>) => void;
  onSetDefault: () => void;
}) {
  const [testPhrase, setTestPhrase] = useState("What's the weather in Berlin tomorrow?");
  const [expandedAgentId, setExpandedAgentId] = useState<string | null>('agent-calendar');

  const matchResult = useMemo(
    () => matchStaticCommand(testPhrase, pipeline.staticCommandSetIds),
    [testPhrase, pipeline.staticCommandSetIds],
  );

  const activeTts = TTS_PROVIDERS_MOCK.find((p) => p.id === pipeline.ttsProviderId) ?? TTS_PROVIDERS_MOCK[0];
  const activeRouter = ROUTERS_MOCK.find((r) => r.id === pipeline.routerId) ?? ROUTERS_MOCK[0];
  const activeAgent = AGENTS_MOCK.find((a) => a.id === pipeline.agentProfileId) ?? AGENTS_MOCK[0];

  const updateAgentOverride = (agentId: string, patch: Partial<AgentOverrideMock>) => {
    const prev = pipeline.agentOverrides[agentId] ?? {
      toolPolicyId: 'Default',
      permissionScope: '',
      model: '',
      contextTier: '',
      instructionsAppend: '',
    };
    onChange({
      agentOverrides: {
        ...pipeline.agentOverrides,
        [agentId]: { ...prev, ...patch },
      },
    });
  };

  const nodeTitleMap: Record<PipelineNodeKind, { label: string; icon: typeof Ear; meta: string }> = {
    wake_word: {
      label: 'Wake Word',
      icon: Ear,
      meta: `${pipeline.wakeWordIds.length} model${pipeline.wakeWordIds.length === 1 ? '' : 's'} · threshold ${pipeline.wakeThresholdOverride.toFixed(2)}`,
    },
    stt: {
      label: 'Speech-to-Text (STT)',
      icon: Mic,
      meta: `${nodeSubtitle(pipeline, 'stt')} · VAD ${pipeline.vadSilenceMs}ms`,
    },
    static_commands: {
      label: 'Static Commands',
      icon: Zap,
      meta: `${pipeline.staticCommandSetIds.length} YAML set${pipeline.staticCommandSetIds.length === 1 ? '' : 's'} · declarative slot extraction`,
    },
    target: {
      label: pipeline.targetKind === 'router' ? activeRouter.name : activeAgent.name,
      icon: pipeline.targetKind === 'router' ? Route : Bot,
      meta: `${pipeline.targetKind === 'router' ? 'Router' : 'Agent Profile'} · ${scopeLabel(pipeline.permissionScope)}`,
    },
    tts: {
      label: 'Text-to-Speech (TTS)',
      icon: Volume2,
      meta: `${pipeline.ttsVoice || 'Default'} · ${activeTts.streaming ? '24 kHz PCM stream' : activeTts.kind}`,
    },
  };
  const header = nodeTitleMap[node];
  const HeaderIcon = header.icon;

  return (
    <div className="bg-[var(--bg)]">
      {/* Calm flat form header matching screenshot (`andrewmini / via Tailscale · Connected`) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--card)] text-[var(--text)]">
            <HeaderIcon size={15} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <strong className="truncate text-[13px] font-semibold text-[var(--text)]">{header.label}</strong>
              {pipeline.isDefault && (
                <Badge className="border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[9px] text-emerald-400">
                  Default
                </Badge>
              )}
            </div>
            <div className="truncate text-[11px] text-[var(--muted)]">
              {pipeline.name} · {header.meta}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          {!pipeline.isDefault && (
            <button
              type="button"
              onClick={onSetDefault}
              className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] text-[var(--muted)] transition-colors hover:text-[var(--text)]"
              style={{ border: '1px solid var(--border)', background: 'var(--card)' }}
            >
              Set default
            </button>
          )}
          <Switch
            aria-label={`Enable ${pipeline.name}`}
            checked={pipeline.enabled}
            onCheckedChange={(checked) => onChange({ enabled: checked })}
          />
          <button
            type="button"
            aria-label="Pipeline actions"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--text)]"
            style={{ background: 'transparent', border: 'none' }}
          >
            <MoreHorizontal size={15} />
          </button>
        </div>
      </div>

      {/* Form body */}
      <div className="space-y-4 px-5 py-4">
        {/* WAKE WORD */}
        {node === 'wake_word' && (
          <div className="space-y-3">
            <div className="divide-y divide-[var(--border)]">
              {WAKE_WORDS_MOCK.map((ww) => {
                const checked = pipeline.wakeWordIds.includes(ww.id);
                return (
                  <label
                    key={ww.id}
                    className="flex cursor-pointer items-center justify-between py-2.5 text-xs"
                  >
                    <span className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          onChange({
                            wakeWordIds: checked
                              ? pipeline.wakeWordIds.filter((id) => id !== ww.id)
                              : [...pipeline.wakeWordIds, ww.id],
                          })
                        }
                        className="accent-[#7c9cff]"
                      />
                      <span>
                        <span className="flex items-center gap-2">
                          <span className="font-medium text-[var(--text)]">{ww.name}</span>
                          {checked && (
                            <Badge className="border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[9px] text-emerald-400">
                              In use
                            </Badge>
                          )}
                        </span>
                        <span className="block font-mono text-[10px] text-[var(--muted)]">
                          {ww.slug}.onnx · {ww.sizeLabel} · sha256 {ww.sha256}
                        </span>
                      </span>
                    </span>
                    <span className="font-mono text-[11px] text-[var(--muted)]">≥ {ww.threshold.toFixed(2)}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
              <div className="w-full max-w-xs space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--muted)]">Activation threshold</span>
                  <span className="font-mono text-[var(--text)]">{pipeline.wakeThresholdOverride.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={0.95}
                  step={0.01}
                  value={pipeline.wakeThresholdOverride}
                  onChange={(e) => onChange({ wakeThresholdOverride: Number(e.target.value) })}
                  className="w-full accent-[#7c9cff]"
                />
              </div>
              <Button type="button" variant="outline" size="sm" className="h-7 gap-1.5 text-[11px]">
                <Upload size={12} /> Upload .onnx
              </Button>
            </div>
          </div>
        )}

        {/* STT */}
        {node === 'stt' && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <label className="block space-y-1 md:col-span-2">
              <span className="text-[11px] text-[var(--muted)]">Transcription provider</span>
              <select
                value={pipeline.sttProviderId}
                onChange={(e) => onChange({ sttProviderId: e.target.value })}
                className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-2 text-xs text-[var(--text)]"
              >
                {STT_PROVIDERS_MOCK.map((s) => (
                  <option key={s.id || 'default'} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--muted)]">VAD silence (ms)</span>
                <Input
                  type="number"
                  value={pipeline.vadSilenceMs}
                  onChange={(e) => onChange({ vadSilenceMs: Number(e.target.value) || 1200 })}
                  className="h-8 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--muted)]">Max capture (s)</span>
                <Input
                  type="number"
                  value={Math.round(pipeline.maxCaptureMs / 1000)}
                  onChange={(e) => onChange({ maxCaptureMs: (Number(e.target.value) || 15) * 1000 })}
                  className="h-8 text-xs"
                />
              </label>
            </div>
          </div>
        )}

        {/* STATIC COMMANDS */}
        {node === 'static_commands' && (
          <div className="space-y-4">
            {/* Command set toggles row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {COMMAND_SETS_MOCK.map((cs) => {
                  const active = pipeline.staticCommandSetIds.includes(cs.id);
                  return (
                    <button
                      key={cs.id}
                      type="button"
                      onClick={() =>
                        onChange({
                          staticCommandSetIds: active
                            ? pipeline.staticCommandSetIds.filter((id) => id !== cs.id)
                            : [...pipeline.staticCommandSetIds, cs.id],
                        })
                      }
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] transition-colors"
                      style={{
                        border: `1px solid ${active ? 'rgba(52, 211, 153, 0.5)' : 'var(--border)'}`,
                        background: active ? 'rgba(52, 211, 153, 0.1)' : 'var(--card)',
                        color: active ? '#6ee7b7' : 'var(--muted)',
                      }}
                    >
                      <span>{cs.label}</span>
                      <span className="font-mono text-[9px] opacity-75">{cs.file}</span>
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-[11px] text-[var(--muted)]">
                  <Switch
                    checked={pipeline.useDecisionClassifier}
                    onCheckedChange={(checked) => onChange({ useDecisionClassifier: checked })}
                  />
                  <span>AIR /v1/decision</span>
                </label>
                <Button type="button" variant="outline" size="sm" className="h-6 gap-1 px-2 text-[10px]">
                  <RefreshCw size={10} /> Reload YAML
                </Button>
              </div>
            </div>

            {/* Clean flat rule rows (matching screenshot list style) */}
            <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
              {STATIC_COMMAND_RULES_MOCK.filter((r) => pipeline.staticCommandSetIds.includes(r.setId)).map((rule) => {
                const matched = matchResult?.rule.id === rule.id;
                return (
                  <div
                    key={rule.id}
                    className={`flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs ${
                      matched ? 'bg-emerald-500/[0.06] -mx-5 px-5' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[var(--text)]">{rule.displayPattern}</span>
                        {matched && (
                          <Badge className="border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[9px] text-emerald-400">
                            Matched
                          </Badge>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[var(--muted)]">
                        <span>{rule.tool}</span>
                        {rule.slots.map((slot) => (
                          <span
                            key={slot}
                            className="rounded bg-[var(--code-bg)] px-1 py-0 text-[9px] text-[var(--text)]"
                          >
                            ${slot}
                          </span>
                        ))}
                      </div>
                    </div>
                    <Badge className="px-1.5 py-0 text-[9px]">{rule.access}</Badge>
                  </div>
                );
              })}
              {pipeline.staticCommandSetIds.length === 0 && (
                <p className="py-3 text-xs text-[var(--muted)]">
                  Static commands disabled — transcripts go straight to the Target step.
                </p>
              )}
            </div>

            {/* Live slot extraction tester */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text)]">
                  <Sparkles size={12} className="text-emerald-400" /> Test slot extraction
                </span>
                <div className="flex flex-wrap gap-1">
                  {[
                    "What's the weather in Berlin tomorrow?",
                    'Turn on the kitchen lights',
                    'Set a timer for 5 minutes',
                  ].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setTestPhrase(s)}
                      className="cursor-pointer rounded px-2 py-0.5 text-[10px] text-[var(--muted)] hover:text-[var(--text)]"
                      style={{ border: '1px solid var(--border)', background: 'var(--card)' }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
              <Input
                value={testPhrase}
                onChange={(e) => setTestPhrase(e.target.value)}
                placeholder="Type an utterance…"
                className="h-8 text-xs"
              />
              {matchResult ? (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/[0.06] px-3 py-2 text-[11px]">
                  {Object.entries(matchResult.slots).map(([k, v]) => (
                    <span
                      key={k}
                      className="rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-200"
                    >
                      {k} = &quot;{v}&quot;
                    </span>
                  ))}
                  <span className="break-all font-mono text-[10px] text-[var(--muted)]">
                    → {matchResult.rule.tool}({JSON.stringify(matchResult.renderedArgs)})
                  </span>
                  <span className="ml-auto text-[10px] text-[var(--text)]">
                    &ldquo;{matchResult.renderedReply}&rdquo;
                  </span>
                </div>
              ) : (
                <div className="text-[11px] text-[var(--muted)]">
                  No static match → forwards to{' '}
                  <strong className="text-[var(--text)]">
                    {pipeline.targetKind === 'router' ? activeRouter.name : activeAgent.name}
                  </strong>
                  .
                </div>
              )}
            </div>
          </div>
        )}

        {/* TARGET (AGENT | ROUTER + OVERRIDES) */}
        {node === 'target' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex gap-0.5 rounded-md border border-[var(--border)] bg-[var(--card)] p-0.5">
                {(['agent', 'router'] as const).map((kind) => {
                  const active = pipeline.targetKind === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => onChange({ targetKind: kind })}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded px-3 py-1 text-xs"
                      style={{
                        background: active ? '#282d40' : 'transparent',
                        color: active ? '#eef0f6' : 'var(--muted)',
                        border: `1px solid ${active ? 'rgba(124, 156, 255, 0.45)' : 'transparent'}`,
                      }}
                    >
                      {kind === 'agent' ? <Bot size={12} /> : <Route size={12} />}
                      {kind === 'agent' ? 'Agent Profile' : 'Router'}
                    </button>
                  );
                })}
              </div>
              <label className="flex items-center gap-2 text-[11px]">
                <ShieldCheck size={13} className="text-emerald-400" />
                <select
                  value={pipeline.permissionScope}
                  onChange={(e) => onChange({ permissionScope: e.target.value as VoicePermissionScope })}
                  className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-xs text-[var(--text)]"
                >
                  <option value="read_only_ask">Read-only + Ask on phone</option>
                  <option value="read_only_deny">Strict read-only (deny writes)</option>
                  <option value="inherit">Inherit profile policy</option>
                </select>
              </label>
            </div>

            {pipeline.targetKind === 'agent' ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--muted)]">Agent Profile</span>
                  <select
                    value={pipeline.agentProfileId}
                    onChange={(e) => onChange({ agentProfileId: e.target.value })}
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--text)]"
                  >
                    {AGENTS_MOCK.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--muted)]">Tool Policy override</span>
                  <select
                    value={pipeline.agentOverride.toolPolicyId}
                    onChange={(e) =>
                      onChange({ agentOverride: { ...pipeline.agentOverride, toolPolicyId: e.target.value } })
                    }
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--text)]"
                  >
                    {activeAgent.policies.map((pol) => (
                      <option key={pol} value={pol}>
                        {pol}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--muted)]">Context tier</span>
                  <select
                    value={pipeline.agentOverride.contextTier}
                    onChange={(e) =>
                      onChange({
                        agentOverride: {
                          ...pipeline.agentOverride,
                          contextTier: e.target.value as AgentOverrideMock['contextTier'],
                        },
                      })
                    }
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--text)]"
                  >
                    <option value="">Default</option>
                    <option value="compact">Compact</option>
                    <option value="standard">Standard</option>
                    <option value="full">Full</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--muted)]">Model override</span>
                  <Input
                    value={pipeline.agentOverride.model}
                    placeholder={activeAgent.defaultModel}
                    onChange={(e) => onChange({ agentOverride: { ...pipeline.agentOverride, model: e.target.value } })}
                    className="h-8 text-xs"
                  />
                </label>
                <label className="block space-y-1 md:col-span-2">
                  <span className="text-[11px] text-[var(--muted)]">Additive voice instructions</span>
                  <Input
                    value={pipeline.agentOverride.instructionsAppend}
                    placeholder="Reply in 1–2 concise spoken sentences."
                    onChange={(e) =>
                      onChange({ agentOverride: { ...pipeline.agentOverride, instructionsAppend: e.target.value } })
                    }
                    className="h-8 text-xs"
                  />
                </label>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--muted)]">Router</span>
                    <select
                      value={pipeline.routerId}
                      onChange={(e) => onChange({ routerId: e.target.value })}
                      className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-xs text-[var(--text)]"
                    >
                      {ROUTERS_MOCK.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--muted)]">Preset</span>
                    <select
                      value={pipeline.presetId}
                      onChange={(e) => onChange({ presetId: e.target.value })}
                      className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-xs text-[var(--text)]"
                    >
                      {activeRouter.presets.map((pr) => (
                        <option key={pr.id} value={pr.id}>
                          {pr.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--muted)]">Sensitive reads (ask)</span>
                    <Input
                      value={pipeline.sensitiveTools}
                      placeholder="email.read_*"
                      onChange={(e) => onChange({ sensitiveTools: e.target.value })}
                      className="h-8 font-mono text-[11px]"
                    />
                  </label>
                </div>

                {/* Flat per-agent override rows matching screenshot's Tailscale/HTTPS route list */}
                <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
                  {activeRouter.candidateAgentIds.map((agentId) => {
                    const agent = AGENTS_MOCK.find((a) => a.id === agentId);
                    if (!agent) return null;
                    const ov = pipeline.agentOverrides[agentId];
                    const expanded = expandedAgentId === agentId;
                    return (
                      <div key={agentId}>
                        <button
                          type="button"
                          onClick={() => setExpandedAgentId(expanded ? null : agentId)}
                          className="flex w-full cursor-pointer items-center justify-between gap-2 py-2.5 text-left text-xs"
                          style={{ background: 'transparent', border: 'none' }}
                        >
                          <span className="flex items-center gap-2">
                            {expanded ? (
                              <ChevronDown size={13} className="text-[var(--muted)]" />
                            ) : (
                              <ChevronRight size={13} className="text-[var(--muted)]" />
                            )}
                            <span className="font-medium text-[var(--text)]">{agent.name}</span>
                            <span className="font-mono text-[10px] text-[var(--muted)]">{agent.defaultModel}</span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            {ov ? (
                              <>
                                <Badge className="border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[9px] text-emerald-400">
                                  {ov.toolPolicyId || 'Default'}
                                </Badge>
                                {ov.contextTier && <Badge className="px-1.5 py-0 text-[9px]">{ov.contextTier}</Badge>}
                              </>
                            ) : (
                              <span className="text-[10px] text-[var(--muted)]">Default</span>
                            )}
                          </span>
                        </button>
                        {expanded && (
                          <div className="grid grid-cols-2 gap-2.5 pb-3 pl-5 md:grid-cols-4">
                            <select
                              value={ov?.toolPolicyId ?? 'Default'}
                              onChange={(e) => updateAgentOverride(agentId, { toolPolicyId: e.target.value })}
                              className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[11px] text-[var(--text)]"
                            >
                              {agent.policies.map((pol) => (
                                <option key={pol} value={pol}>
                                  {pol}
                                </option>
                              ))}
                            </select>
                            <select
                              value={ov?.permissionScope ?? ''}
                              onChange={(e) =>
                                updateAgentOverride(agentId, {
                                  permissionScope: e.target.value as AgentOverrideMock['permissionScope'],
                                })
                              }
                              className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[11px] text-[var(--text)]"
                            >
                              <option value="">Pipeline scope</option>
                              <option value="read_only_ask">Read-only + Ask</option>
                              <option value="read_only_deny">Strict read-only</option>
                              <option value="inherit">Inherit</option>
                            </select>
                            <select
                              value={ov?.contextTier ?? ''}
                              onChange={(e) =>
                                updateAgentOverride(agentId, {
                                  contextTier: e.target.value as AgentOverrideMock['contextTier'],
                                })
                              }
                              className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[11px] text-[var(--text)]"
                            >
                              <option value="">Default tier</option>
                              <option value="compact">Compact</option>
                              <option value="standard">Standard</option>
                              <option value="full">Full</option>
                            </select>
                            <Input
                              value={ov?.model ?? ''}
                              placeholder={agent.defaultModel}
                              onChange={(e) => updateAgentOverride(agentId, { model: e.target.value })}
                              className="h-7 text-[11px]"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TTS */}
        {node === 'tts' && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <label className="block space-y-1 md:col-span-2">
              <span className="text-[11px] text-[var(--muted)]">Speech output provider</span>
              <select
                value={pipeline.ttsProviderId}
                onChange={(e) => {
                  const nextP = TTS_PROVIDERS_MOCK.find((p) => p.id === e.target.value) ?? TTS_PROVIDERS_MOCK[0];
                  onChange({ ttsProviderId: e.target.value, ttsVoice: nextP.voices[0] });
                }}
                className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--text)]"
              >
                {TTS_PROVIDERS_MOCK.map((t) => (
                  <option key={t.id || 'default'} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-[var(--muted)]">Voice</span>
              <div className="flex gap-1.5">
                <select
                  value={pipeline.ttsVoice}
                  onChange={(e) => onChange({ ttsVoice: e.target.value })}
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-xs text-[var(--text)]"
                >
                  {activeTts.voices.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
                <Button type="button" variant="outline" size="sm" className="shrink-0 px-2" aria-label="Preview">
                  <Play size={12} />
                </Button>
              </div>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--muted)]">Idle (m)</span>
                <Input
                  type="number"
                  value={pipeline.sessionIdleTimeoutMin}
                  onChange={(e) => onChange({ sessionIdleTimeoutMin: Number(e.target.value) || 10 })}
                  className="h-8 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--muted)]">Approve (s)</span>
                <Input
                  type="number"
                  value={pipeline.approvalTimeoutSec}
                  onChange={(e) => onChange({ approvalTimeoutSec: Number(e.target.value) || 90 })}
                  className="h-8 text-xs"
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function VoicePipelinesProposalPage() {
  const [outerTab, setOuterTab] = useState<'pipelines' | 'providers'>('pipelines');
  const [pipelines, setPipelines] = useState<PipelineMock[]>(INITIAL_PIPELINES_MOCK);
  const [leftSel, setLeftSel] = useState<LeftPaneSelection>({ kind: 'pipeline', id: 'pipe-home' });
  const [selectedNode, setSelectedNode] = useState<PipelineNodeKind>('static_commands');
  const [zoom, setZoom] = useState(1);

  const activePipeline =
    leftSel.kind === 'pipeline'
      ? pipelines.find((p) => p.id === leftSel.id) ?? pipelines[0]
      : pipelines[0];

  const updatePipeline = (id: string, patch: Partial<PipelineMock>) => {
    setPipelines((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const addPipeline = () => {
    const id = `pipe-${Date.now().toString(36)}`;
    const next: PipelineMock = {
      ...INITIAL_PIPELINES_MOCK[0],
      id,
      name: 'New Pipeline',
      isDefault: false,
      wakeWordIds: [],
      staticCommandSetIds: ['weather'],
      agentOverrides: {},
    };
    setPipelines((prev) => [...prev, next]);
    setLeftSel({ kind: 'pipeline', id });
    setSelectedNode('wake_word');
  };

  return (
    <div className="w-full space-y-5 p-4 md:p-5">
      {/* Proposal header */}
      <div className="space-y-2 border-b border-[var(--border)] pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
            Voice Pipelines &amp; Settings Tabs
          </h1>
          <span className="rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
            VoiceSettings.tsx · VoicePipelinesTab.tsx
          </span>
        </div>
        <p className="max-w-3xl text-xs text-[var(--muted)]">
          Two-column <strong>1fr / 2fr</strong> master-detail layout: pick one pipeline on the left, inspect its
          node graph on top right (with curved active/standby/off edges and bottom legend), and edit the selected
          step in the calm form directly below.
        </p>
      </div>

      {/* Mocked Settings → Voice Frame */}
      <div className="overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] shadow-2xl">
        <div className="border-b border-[var(--border)] px-5 pt-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AudioLines size={16} className="text-[var(--accent)]" />
              <h2 className="text-sm font-semibold text-[var(--text)]">Settings · Voice</h2>
            </div>
            <span className="text-[10px] text-[var(--muted)]">Interactive preview</span>
          </div>

          <Tabs value={outerTab} onValueChange={(v) => setOuterTab(v as 'pipelines' | 'providers')}>
            <TabsList aria-label="Voice settings tabs" className="flex w-full items-center justify-center gap-1 pb-0">
              {(['pipelines', 'providers'] as const).map((tabKey) => {
                const active = outerTab === tabKey;
                return (
                  <TabsTrigger
                    key={tabKey}
                    value={tabKey}
                    className="cursor-pointer rounded-b-none rounded-t-md px-4 py-2 text-xs font-medium transition-colors"
                    style={{
                      background: active ? 'var(--card)' : 'transparent',
                      color: active ? 'var(--text)' : 'var(--muted)',
                      borderTop: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                      borderLeft: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                      borderRight: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                      borderBottom: `2px solid ${active ? 'var(--accent)' : 'transparent'}`,
                      marginBottom: -1,
                    }}
                  >
                    {tabKey === 'pipelines' ? 'Pipelines' : 'Providers'}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>
        </div>

        {/* ================= PIPELINES TAB: 1fr 2fr MASTER-DETAIL ================= */}
        {outerTab === 'pipelines' ? (
          <div className="grid min-h-[560px] grid-cols-1 lg:grid-cols-[minmax(200px,1fr)_minmax(0,2fr)]">
            {/* LEFT COLUMN (1fr): pipeline list + resources */}
            <aside className="flex flex-col justify-between border-b border-[var(--border)] bg-[var(--side)]/55 lg:border-b-0 lg:border-r">
              <div className="p-3">
                <div className="mb-2 flex items-center justify-between px-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                    Pipelines ({pipelines.length})
                  </span>
                  <button
                    type="button"
                    aria-label="New pipeline"
                    onClick={addPipeline}
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[var(--muted)] hover:text-[var(--text)]"
                    style={{ background: 'transparent', border: 'none' }}
                  >
                    <Plus size={14} />
                  </button>
                </div>

                <div className="space-y-1">
                  {pipelines.map((p) => {
                    const active = leftSel.kind === 'pipeline' && leftSel.id === p.id;
                    const wake = WAKE_WORDS_MOCK.find((w) => p.wakeWordIds.includes(w.id))?.name;
                    const target = nodeSubtitle(p, 'target');
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setLeftSel({ kind: 'pipeline', id: p.id })}
                        className="flex w-full cursor-pointer items-start justify-between gap-2 rounded-lg px-2.5 py-2.5 text-left transition-colors"
                        style={{
                          background: active ? '#1d2130' : 'transparent',
                          border: `1px solid ${active ? 'rgba(124, 156, 255, 0.45)' : 'transparent'}`,
                        }}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{ background: p.enabled ? ACTIVE_EDGE : '#565a66' }}
                            />
                            <span className="truncate text-xs font-medium text-[var(--text)]">{p.name}</span>
                          </div>
                          <div className="mt-0.5 truncate pl-3 text-[10px] text-[var(--muted)]">
                            {wake ?? 'Manual'} → {target}
                          </div>
                        </div>
                        {p.isDefault && (
                          <Badge className="shrink-0 border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0 text-[8px] text-emerald-400">
                            Default
                          </Badge>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Compact resources section at bottom of left column */}
              <div className="space-y-1 border-t border-[var(--border)] p-3">
                <div className="px-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                  Resources
                </div>
                <button
                  type="button"
                  onClick={() => setLeftSel({ kind: 'wake_words' })}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-xs"
                  style={{
                    background: leftSel.kind === 'wake_words' ? '#1d2130' : 'transparent',
                    border: `1px solid ${leftSel.kind === 'wake_words' ? 'rgba(124, 156, 255, 0.45)' : 'transparent'}`,
                    color: leftSel.kind === 'wake_words' ? 'var(--text)' : 'var(--muted)',
                  }}
                >
                  <span className="flex items-center gap-2">
                    <Ear size={13} /> Wake words
                  </span>
                  <span className="font-mono text-[10px]">{WAKE_WORDS_MOCK.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLeftSel({ kind: 'satellites' })}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-xs"
                  style={{
                    background: leftSel.kind === 'satellites' ? '#1d2130' : 'transparent',
                    border: `1px solid ${leftSel.kind === 'satellites' ? 'rgba(124, 156, 255, 0.45)' : 'transparent'}`,
                    color: leftSel.kind === 'satellites' ? 'var(--text)' : 'var(--muted)',
                  }}
                >
                  <span className="flex items-center gap-2">
                    <Radio size={13} /> Satellites
                  </span>
                  <span className="font-mono text-[10px] text-emerald-400">
                    {SATELLITES_MOCK.filter((s) => s.online).length}/{SATELLITES_MOCK.length}
                  </span>
                </button>
              </div>
            </aside>

            {/* RIGHT COLUMN (2fr): single pipeline canvas on top + selected node form below */}
            <div className="flex min-w-0 flex-col">
              {leftSel.kind === 'pipeline' && (
                <>
                  <PipelineFlowCanvas
                    pipeline={activePipeline}
                    selectedNode={selectedNode}
                    zoom={zoom}
                    onZoom={setZoom}
                    onSelectNode={setSelectedNode}
                    onToggleStatic={() =>
                      updatePipeline(activePipeline.id, { staticCommandSetIds: ['weather'] })
                    }
                  />
                  <NodeDetailForm
                    pipeline={activePipeline}
                    node={selectedNode}
                    onChange={(patch) => updatePipeline(activePipeline.id, patch)}
                    onSetDefault={() =>
                      setPipelines((prev) => prev.map((p) => ({ ...p, isDefault: p.id === activePipeline.id })))
                    }
                  />
                </>
              )}

              {leftSel.kind === 'wake_words' && (
                <div className="space-y-4 p-5">
                  <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--text)]">Wake word models</h3>
                      <p className="text-[11px] text-[var(--muted)]">
                        Uploaded openWakeWord .onnx classifiers synced to paired satellites over WebSocket.
                      </p>
                    </div>
                    <Button type="button" size="sm" className="h-7 gap-1.5 text-[11px]">
                      <Upload size={12} /> Upload .onnx
                    </Button>
                  </div>
                  <div className="divide-y divide-[var(--border)]">
                    {WAKE_WORDS_MOCK.map((ww) => (
                      <div key={ww.id} className="flex items-center justify-between py-2.5 text-xs">
                        <div>
                          <div className="font-medium text-[var(--text)]">{ww.name}</div>
                          <div className="font-mono text-[10px] text-[var(--muted)]">
                            {ww.slug}.onnx · {ww.sizeLabel} · sha256 {ww.sha256}
                          </div>
                        </div>
                        <span className="font-mono text-[10px] text-[var(--muted)]">default ≥ {ww.threshold.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-[11px]">
                    <div className="mb-1.5 flex items-center gap-1.5 font-medium text-[var(--text)]">
                      <Check size={12} className="text-emerald-400" /> Shared base models
                    </div>
                    {BASE_MODELS_MOCK.map((bm) => (
                      <div key={bm.kind} className="flex items-center justify-between py-0.5 text-[10px] text-[var(--muted)]">
                        <span className="font-mono">{bm.file}</span>
                        <span>
                          {bm.size} · {bm.sha256}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {leftSel.kind === 'satellites' && (
                <div className="space-y-4 p-5">
                  <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--text)]">Voice satellites</h3>
                      <p className="text-[11px] text-[var(--muted)]">
                        Paired room satellites connected via <code>/api/voice/satellites/ws</code>.
                      </p>
                    </div>
                    <Button type="button" size="sm" className="h-7 gap-1.5 text-[11px]">
                      <Plus size={12} /> Pair satellite
                    </Button>
                  </div>
                  <div className="divide-y divide-[var(--border)]">
                    {SATELLITES_MOCK.map((sat) => (
                      <div key={sat.id} className="flex items-center justify-between py-3 text-xs">
                        <div className="flex items-center gap-2.5">
                          {sat.online ? (
                            <Wifi size={14} className="text-emerald-400" />
                          ) : (
                            <WifiOff size={14} className="text-[var(--muted)]" />
                          )}
                          <div>
                            <div className="font-medium text-[var(--text)]">{sat.name}</div>
                            <div className="text-[10px] text-[var(--muted)]">
                              {sat.detail} · {sat.pipelines}
                            </div>
                          </div>
                        </div>
                        <Badge
                          className={`px-1.5 py-0 text-[9px] ${
                            sat.online
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                              : 'text-[var(--muted)]'
                          }`}
                        >
                          {sat.online ? 'Online' : sat.lastSeen}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* ================= PROVIDERS TAB ================= */
          <div className="space-y-4 p-5">
            <p className="text-xs text-[var(--muted)]">
              All existing Voice Settings sections move here unchanged: <strong>Voice input</strong>,{' '}
              <strong>Voice output</strong>, <strong>Voice provider plugins</strong> (AIR Voice), and{' '}
              <strong>Voice Playground</strong>.
            </p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {[
                {
                  title: 'Voice input (STT)',
                  icon: Mic,
                  rows: ['AIR Voice · parakeet-ultra (Active)', 'Local Wyoming Whisper', 'Browser Web Speech'],
                },
                {
                  title: 'Voice output (TTS)',
                  icon: Volume2,
                  rows: ['AIR Voice · phonon-40m (Active)', 'Gemini TTS', 'Browser Speech Synthesis'],
                },
                {
                  title: 'Voice provider plugins',
                  icon: Cpu,
                  rows: ['AIR Voice · Connected · 1 input, 1 output · Synced 2m ago'],
                },
                {
                  title: 'Voice Playground',
                  icon: Sparkles,
                  rows: ['STT Compare (record/upload clip across providers)', 'TTS Compare (side-by-side voice preview)'],
                },
              ].map((section) => {
                const Icon = section.icon;
                return (
                  <div key={section.title} className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
                    <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                      <Icon size={14} className="text-[var(--accent)]" />
                      {section.title}
                    </div>
                    <ul className="space-y-1.5 text-[11px] text-[var(--muted)]">
                      {section.rows.map((r) => (
                        <li key={r} className="rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5">
                          {r}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
