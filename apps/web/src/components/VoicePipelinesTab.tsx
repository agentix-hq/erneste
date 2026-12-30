import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Ear,
  Maximize2,
  Mic,
  Minus,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Route,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Dialog, DialogContent, DialogOverlay, DialogPortal, DialogTitle } from './ui/dialog';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from './ui/popover';
import { Switch } from './ui/switch';
import type { VoiceInputProvider, VoiceOutputProvider } from '../lib/voice';
import {
  createPipeline,
  createSatellitePairing,
  deletePipelineApi,
  deleteSatelliteApi,
  deleteWakeWordApi,
  downloadDefaultWakeWords,
  fetchAgents,
  fetchAgentToolPolicies,
  fetchRouterPresets,
  fetchRouters,
  formatBytes,
  listPipelines,
  listSatellites,
  listStaticCommands,
  listWakeWords,
  matchStaticCommandApi,
  reloadStaticCommands,
  revokeSatelliteApi,
  scopeLabel,
  shortSha,
  testPipelineApi,
  updatePipelineApi,
  uploadBaseModel,
  uploadWakeWord,
  type AgentSummary,
  type BaseModelStatus,
  type PipelineNodeKind,
  type PipelineTestResult,
  type RouterPresetSummary,
  type RouterSummary,
  type StaticCommandMatchResult,
  type StaticCommandSet,
  type ToolPolicySummary,
  type VoiceAgentOverride,
  type VoicePermissionScope,
  type VoicePipeline,
  type VoiceSatellite,
  type WakeWordModel,
} from '../lib/voice-pipelines';

type LeftPaneSelection =
  | { kind: 'pipeline'; id: string }
  | { kind: 'wake_words' }
  | { kind: 'satellites' };

const ACTIVE_EDGE = '#34d399';
const STANDBY_EDGE = 'rgba(245, 240, 232, 0.24)';
const OFFLINE_EDGE = 'rgba(245, 240, 232, 0.14)';

function nodeSubtitle(
  pipeline: VoicePipeline,
  kind: PipelineNodeKind,
  wakeWords: WakeWordModel[],
  inputProviders: VoiceInputProvider[],
  commandSets: StaticCommandSet[],
  agents: AgentSummary[],
  routers: RouterSummary[],
): string {
  switch (kind) {
    case 'wake_word': {
      const names = pipeline.wakeWordIds
        .map((id) => wakeWords.find((w) => w.id === id)?.name)
        .filter(Boolean);
      return names.length > 0 ? names.join(', ') : pipeline.isDefault ? 'Manual trigger' : 'Unbound';
    }
    case 'stt': {
      if (!pipeline.sttProviderId) {
        const active = inputProviders.find((s) => s.active);
        return active ? active.name : 'Active default';
      }
      return inputProviders.find((s) => s.id === pipeline.sttProviderId)?.name ?? 'Custom STT';
    }
    case 'static_commands': {
      if (pipeline.staticCommandSetIds.length === 0) return 'Bypassed';
      const count = commandSets
        .filter((s) => pipeline.staticCommandSetIds.includes(s.id))
        .reduce((acc, s) => acc + s.rules.length, 0);
      return `${count} rule${count === 1 ? '' : 's'} · slots`;
    }
    case 'target': {
      if (pipeline.target.kind === 'agent') {
        const target = pipeline.target;
        return agents.find((a) => a.id === target.agentProfileId)?.name ?? (target.agentProfileId || 'Select agent');
      }
      const target = pipeline.target;
      return routers.find((r) => r.id === target.routerId)?.name ?? (target.routerId || 'Select router');
    }
    case 'tts': {
      return pipeline.ttsVoice || 'Default voice';
    }
  }
}

function nodeCaption(
  pipeline: VoicePipeline,
  kind: PipelineNodeKind,
  outputProviders: VoiceOutputProvider[],
): string {
  switch (kind) {
    case 'wake_word':
      return pipeline.wakeWordIds.length > 0
        ? `≥ ${(pipeline.wakeThresholdOverride ?? 0.5).toFixed(2)}`
        : 'Default';
    case 'stt':
      return `${pipeline.vadSilenceMs}ms`;
    case 'static_commands':
      if (pipeline.staticCommandSetIds.length === 0) return 'Off';
      return pipeline.useDecisionClassifier ? '+ /v1/decision' : 'YAML slots';
    case 'target': {
      if (pipeline.target.kind === 'agent') {
        const scope = pipeline.target.override?.permissionScope || pipeline.permissionScope;
        return scopeLabel(scope);
      }
      const n = Object.keys(pipeline.target.agentOverrides ?? {}).length;
      return `${n} override${n === 1 ? '' : 's'}`;
    }
    case 'tts': {
      const p = pipeline.ttsProviderId
        ? outputProviders.find((t) => t.id === pipeline.ttsProviderId)
        : outputProviders.find((t) => t.active);
      if (p?.provider === 'openai') return '24 kHz';
      return p?.provider ?? 'Default';
    }
  }
}

function PipelineFlowCanvas({
  pipeline,
  selectedNode,
  zoom,
  wakeWords,
  inputProviders,
  outputProviders,
  commandSets,
  agents,
  routers,
  onZoom,
  onSelectNode,
  onToggleStatic,
}: {
  pipeline: VoicePipeline;
  selectedNode: PipelineNodeKind;
  zoom: number;
  wakeWords: WakeWordModel[];
  inputProviders: VoiceInputProvider[];
  outputProviders: VoiceOutputProvider[];
  commandSets: StaticCommandSet[];
  agents: AgentSummary[];
  routers: RouterSummary[];
  onZoom: (next: number) => void;
  onSelectNode: (kind: PipelineNodeKind) => void;
  onToggleStatic: () => void;
}) {
  const staticEnabled = pipeline.staticCommandSetIds.length > 0;
  const activeRouter =
    pipeline.target.kind === 'router'
      ? routers.find((r) => r.id === (pipeline.target as { routerId: string }).routerId)
      : undefined;
  const candidateAgents = useMemo(() => {
    if (!activeRouter) return [];
    const bl = new Set(activeRouter.blacklistAgentIds);
    return activeRouter.whitelistAgentIds
      .filter((id) => !bl.has(id))
      .map((id) => agents.find((a) => a.id === id))
      .filter((a): a is AgentSummary => Boolean(a));
  }, [activeRouter, agents]);

  const CW = 780;
  const CH = 258;
  const nodes: Array<{
    kind: PipelineNodeKind;
    title: string;
    icon: typeof Ear;
    x: number;
    y: number;
    w: number;
    h: number;
    online: boolean;
    hasPlus?: boolean;
  }> = [
    {
      kind: 'wake_word',
      title: 'Wake',
      icon: Ear,
      x: 14,
      y: 94,
      w: 148,
      h: 64,
      online: pipeline.wakeWordIds.length > 0 || pipeline.isDefault,
    },
    { kind: 'stt', title: 'STT', icon: Mic, x: 180, y: 94, w: 126, h: 64, online: true },
    {
      kind: 'static_commands',
      title: 'Static Rules',
      icon: Zap,
      x: 332,
      y: 38,
      w: 174,
      h: 64,
      online: staticEnabled,
      hasPlus: true,
    },
    {
      kind: 'target',
      title: nodeSubtitle(pipeline, 'target', wakeWords, inputProviders, commandSets, agents, routers),
      icon: pipeline.target.kind === 'router' ? Route : Bot,
      x: 332,
      y: 150,
      w: 174,
      h: 64,
      online: true,
      hasPlus: pipeline.target.kind === 'router',
    },
    { kind: 'tts', title: 'TTS', icon: Volume2, x: 634, y: 94, w: 132, h: 64, online: true },
  ];

  const isFlowActive = pipeline.enabled;
  const strokeFor = (active: boolean, dashed = false) =>
    active ? ACTIVE_EDGE : dashed ? OFFLINE_EDGE : STANDBY_EDGE;

  const routerOverrides =
    pipeline.target.kind === 'router' ? (pipeline.target.agentOverrides ?? {}) : {};

  return (
    <div className="relative overflow-hidden border-b border-[var(--border)] bg-[#111216]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: 'radial-gradient(rgba(255,255,255,0.085) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      />

      <div className="relative flex items-center justify-center px-3 pt-4 pb-3">
        <div
          className="relative w-full transition-transform duration-150"
          style={{
            aspectRatio: `${CW} / ${CH}`,
            transform: `scale(${zoom})`,
            transformOrigin: 'center center',
          }}
        >
          {[
            { label: 'Trigger', x: 14, w: 148 },
            { label: 'Transcribe', x: 180, w: 126 },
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

          <svg
            viewBox={`0 0 ${CW} ${CH}`}
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          >
            <path
              d="M 162 126 C 171 126, 171 126, 180 126"
              fill="none"
              stroke={strokeFor(isFlowActive)}
              strokeWidth={isFlowActive ? 2 : 1.5}
              strokeDasharray={isFlowActive ? undefined : '4 4'}
            />
            <path
              d="M 306 126 C 320 126, 316 70, 332 70"
              fill="none"
              stroke={strokeFor(isFlowActive && staticEnabled, !staticEnabled)}
              strokeWidth={isFlowActive && staticEnabled ? 2 : 1.5}
              strokeDasharray={!staticEnabled || !isFlowActive ? '4 4' : undefined}
            />
            <path
              d="M 306 126 C 320 126, 316 182, 332 182"
              fill="none"
              stroke={strokeFor(isFlowActive)}
              strokeWidth={isFlowActive ? (staticEnabled ? 1.5 : 2) : 1.5}
              strokeDasharray={!isFlowActive ? '4 4' : undefined}
            />
            <path
              d="M 506 70 C 570 70, 570 118, 634 118"
              fill="none"
              stroke={strokeFor(isFlowActive && staticEnabled, !staticEnabled)}
              strokeWidth={isFlowActive && staticEnabled ? 2 : 1.5}
              strokeDasharray={!staticEnabled || !isFlowActive ? '4 4' : undefined}
            />
            <path
              d="M 506 182 C 570 182, 570 134, 634 134"
              fill="none"
              stroke={strokeFor(isFlowActive)}
              strokeWidth={isFlowActive ? 2 : 1.5}
              strokeDasharray={!isFlowActive ? '4 4' : undefined}
            />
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

          <div
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border px-2 py-0.5 text-[9.5px] font-medium"
            style={{
              left: `${(572 / CW) * 100}%`,
              top: `${(76 / CH) * 100}%`,
              background: staticEnabled && isFlowActive ? 'rgba(16, 185, 129, 0.14)' : '#17181d',
              borderColor:
                staticEnabled && isFlowActive ? 'rgba(52, 211, 153, 0.55)' : 'rgba(255,255,255,0.14)',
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

          {pipeline.target.kind === 'router' && candidateAgents.length > 0 && (
            <div
              className="pointer-events-none absolute flex -translate-x-1/2 items-center gap-1"
              style={{
                left: `${(419 / CW) * 100}%`,
                top: `${(224 / CH) * 100}%`,
              }}
            >
              {candidateAgents.slice(0, 3).map((agent) => {
                const hasOverride = Boolean(routerOverrides[agent.id]);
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

          {nodes.map((node) => {
            const Icon = node.icon;
            const selected = selectedNode === node.kind;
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
                  className="vp-node-btn group relative flex h-full w-full cursor-pointer items-center gap-2 rounded-xl text-left transition-all"
                  style={{
                    background: selected ? '#1d2130' : '#18191e',
                    border: `${selected ? 1.5 : 1}px ${isDisabledNode ? 'dashed' : 'solid'} ${
                      selected
                        ? '#7c9cff'
                        : isDisabledNode
                          ? 'rgba(255,255,255,0.16)'
                          : 'rgba(255,255,255,0.14)'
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
                    <div className="truncate text-[11px] font-semibold text-[#eef0f6]">{node.title}</div>
                    <div className="mt-0.5 flex items-center gap-1 text-[9.5px] text-[#9aa0ad]">
                      <span
                        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{
                          background: node.online && isFlowActive ? ACTIVE_EDGE : '#565a66',
                        }}
                      />
                      <span className="truncate">{nodeCaption(pipeline, node.kind, outputProviders)}</span>
                    </div>
                  </div>
                </button>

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
                    className="vp-icon-btn absolute top-1/2 -right-3 z-30 flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-0 text-white shadow-md transition-transform hover:scale-110"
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

export function VoicePipelinesTab({
  section = 'pipelines',
  canConfigure,
  inputProviders,
  outputProviders,
}: {
  section?: 'pipelines' | 'wake_words' | 'satellites';
  canConfigure: boolean;
  inputProviders: VoiceInputProvider[];
  outputProviders: VoiceOutputProvider[];
}) {
  const [pipelines, setPipelines] = useState<VoicePipeline[]>([]);
  const [wakeWords, setWakeWords] = useState<WakeWordModel[]>([]);
  const [baseModels, setBaseModels] = useState<BaseModelStatus[]>([]);
  const [commandSets, setCommandSets] = useState<StaticCommandSet[]>([]);
  const [commandDiagnostics, setCommandDiagnostics] = useState<Array<{ file: string; error: string }>>([]);
  const [satellites, setSatellites] = useState<VoiceSatellite[]>([]);
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [routers, setRouters] = useState<RouterSummary[]>([]);
  const [routerPresets, setRouterPresets] = useState<Record<string, RouterPresetSummary[]>>({});
  const [agentPolicies, setAgentPolicies] = useState<Record<string, ToolPolicySummary[]>>({});

  const [leftSel, setLeftSel] = useState<LeftPaneSelection | null>(
    section === 'wake_words'
      ? { kind: 'wake_words' }
      : section === 'satellites'
        ? { kind: 'satellites' }
        : null,
  );
  const [selectedNode, setSelectedNode] = useState<PipelineNodeKind>('static_commands');
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [downloadingDefaults, setDownloadingDefaults] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState('');

  // Draft state for currently selected pipeline
  const [draft, setDraft] = useState<VoicePipeline | null>(null);

  // Static command match tester
  const [testPhrase, setTestPhrase] = useState("What's the weather in Berlin tomorrow?");
  const [matchResult, setMatchResult] = useState<StaticCommandMatchResult | null>(null);

  // Full pipeline tester
  const [pipelineTestOpen, setPipelineTestOpen] = useState(false);
  const [pipelineTestInput, setPipelineTestInput] = useState('Turn on the living room lights');
  const [pipelineTestBusy, setPipelineTestBusy] = useState(false);
  const [pipelineTestResult, setPipelineTestResult] = useState<PipelineTestResult | null>(null);
  const [pipelineTestError, setPipelineTestError] = useState('');

  async function handleTestPipeline() {
    if (!draft || !pipelineTestInput.trim()) return;
    setPipelineTestBusy(true);
    setPipelineTestError('');
    try {
      const res = await testPipelineApi(draft.id, pipelineTestInput.trim());
      setPipelineTestResult(res);
    } catch (err) {
      setPipelineTestResult(null);
      setPipelineTestError(err instanceof Error ? err.message : 'Pipeline test failed.');
    } finally {
      setPipelineTestBusy(false);
    }
  }

  // Target panel expanded router agent row
  const [expandedAgentId, setExpandedAgentId] = useState<string | null>(null);

  // Satellite pairing state
  const [pairingName, setPairingName] = useState('');
  const [pairingInfo, setPairingInfo] = useState<{ code: string; expiresAt: string } | null>(null);
  const [pairingFormOpen, setPairingFormOpen] = useState(false);
  const [baseModelsOpen, setBaseModelsOpen] = useState(false);
  const [commandSetSearch, setCommandSetSearch] = useState('');
  const [commandSetPickerOpen, setCommandSetPickerOpen] = useState(false);
  const [wakeWordSearch, setWakeWordSearch] = useState('');
  const [wakeWordPickerOpen, setWakeWordPickerOpen] = useState(false);
  const [expandedCommandSets, setExpandedCommandSets] = useState<Record<string, boolean>>({});
  const [editingCommandSetPropsId, setEditingCommandSetPropsId] = useState<string | null>(null);
  const [editingWakeWordThresholdId, setEditingWakeWordThresholdId] = useState<string | null>(null);

  const wakeUploadRef = useRef<HTMLInputElement | null>(null);
  const baseUploadRef = useRef<{ kind: 'melspectrogram' | 'embedding_model' } | null>(null);
  const baseFileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, wRes, cRes, sRes, agList, rtList] = await Promise.all([
        listPipelines(),
        listWakeWords(),
        listStaticCommands(),
        listSatellites(),
        fetchAgents(),
        fetchRouters(),
      ]);
      setPipelines(pRes.pipelines);
      setWakeWords(wRes.models);
      setBaseModels(wRes.baseModels);
      setCommandSets(cRes.sets);
      setCommandDiagnostics(cRes.diagnostics);
      setSatellites(sRes.satellites);
      setAgents(agList);
      setRouters(rtList);
      setLeftSel((prev) => {
        if (prev?.kind === 'wake_words' || prev?.kind === 'satellites') return prev;
        if (prev?.kind === 'pipeline' && pRes.pipelines.some((p) => p.id === prev.id)) return prev;
        return pRes.pipelines[0] ? { kind: 'pipeline', id: pRes.pipelines[0].id } : null;
      });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to load voice pipelines.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activePipeline =
    leftSel?.kind === 'pipeline' ? pipelines.find((p) => p.id === leftSel.id) ?? null : null;

  useEffect(() => {
    setDraft(activePipeline ? structuredClone(activePipeline) : null);
    setDirty(false);
  }, [activePipeline?.id]);

  // Load presets for the active router
  useEffect(() => {
    if (!draft || draft.target.kind !== 'router') return;
    const routerId = draft.target.routerId;
    if (!routerId || routerPresets[routerId]) return;
    void fetchRouterPresets(routerId).then((presets) => {
      setRouterPresets((prev) => ({ ...prev, [routerId]: presets }));
    });
  }, [draft?.target.kind, draft?.target.kind === 'router' ? draft.target.routerId : '', routerPresets]);

  // Load tool policies for active agent (or router candidate agents)
  useEffect(() => {
    if (!draft) return;
    const ids: string[] = [];
    if (draft.target.kind === 'agent' && draft.target.agentProfileId) {
      ids.push(draft.target.agentProfileId);
    } else if (draft.target.kind === 'router') {
      const targetRouterId = draft.target.routerId;
      const r = routers.find((x) => x.id === targetRouterId);
      if (r) {
        const bl = new Set(r.blacklistAgentIds);
        ids.push(...r.whitelistAgentIds.filter((id) => !bl.has(id)));
      }
    }
    for (const id of ids) {
      if (agentPolicies[id]) continue;
      void fetchAgentToolPolicies(id).then((policies) => {
        setAgentPolicies((prev) => ({ ...prev, [id]: policies }));
      });
    }
  }, [draft?.target, routers, agentPolicies]);

  // Debounced server-backed static command match test
  useEffect(() => {
    if (selectedNode !== 'static_commands' || !draft) return;
    const timer = setTimeout(() => {
      void matchStaticCommandApi(testPhrase, draft.staticCommandSetIds)
        .then((res) => setMatchResult(res.result))
        .catch(() => setMatchResult(null));
    }, 120);
    return () => clearTimeout(timer);
  }, [testPhrase, draft?.staticCommandSetIds, selectedNode]);

  function patchDraft(patch: Partial<VoicePipeline>) {
    if (!canConfigure) return;
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    setDirty(true);
  }

  async function saveDraft() {
    if (!draft || !canConfigure) return;
    setSaving(true);
    setNotice('');
    try {
      const res = await updatePipelineApi(draft.id, {
        name: draft.name,
        enabled: draft.enabled,
        isDefault: draft.isDefault,
        wakeWordIds: draft.wakeWordIds,
        wakeThresholdOverride: draft.wakeThresholdOverride,
        sttProviderId: draft.sttProviderId,
        ttsProviderId: draft.ttsProviderId,
        ttsVoice: draft.ttsVoice,
        staticCommandSetIds: draft.staticCommandSetIds,
        useDecisionClassifier: draft.useDecisionClassifier,
        target: draft.target,
        permissionScope: draft.permissionScope,
        sensitiveTools: draft.sensitiveTools,
        instructionsAppend: draft.instructionsAppend,
        sessionIdleTimeoutMs: draft.sessionIdleTimeoutMs,
        approvalTimeoutMs: draft.approvalTimeoutMs,
        vadSilenceMs: draft.vadSilenceMs,
        maxCaptureMs: draft.maxCaptureMs,
      });
      setPipelines((prev) =>
        prev.map((p) => {
          if (p.id === res.pipeline.id) return res.pipeline;
          return res.pipeline.isDefault ? { ...p, isDefault: false } : p;
        }),
      );
      setDraft(structuredClone(res.pipeline));
      setDirty(false);
      setNotice(`Saved "${res.pipeline.name}".`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to save pipeline.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddPipeline() {
    if (!canConfigure) return;
    setSaving(true);
    setNotice('');
    try {
      const defaultAgentId = agents[0]?.id ?? '';
      const defaultRouter = routers[0];
      const target = defaultRouter
        ? { kind: 'router' as const, routerId: defaultRouter.id, presetId: null, agentOverrides: {} }
        : { kind: 'agent' as const, agentProfileId: defaultAgentId };
      const res = await createPipeline({
        name: `Pipeline ${pipelines.length + 1}`,
        enabled: true,
        isDefault: pipelines.length === 0,
        staticCommandSetIds: [],
        target,
        permissionScope: 'read_only_ask',
      });
      setPipelines((prev) => [...prev, res.pipeline]);
      setLeftSel({ kind: 'pipeline', id: res.pipeline.id });
      setSelectedNode('wake_word');
      setNotice(`Created "${res.pipeline.name}".`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to create pipeline.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePipeline(id: string) {
    if (!canConfigure) return;
    setSaving(true);
    setNotice('');
    try {
      await deletePipelineApi(id);
      setPipelines((prev) => {
        const next = prev.filter((p) => p.id !== id);
        if (leftSel?.kind === 'pipeline' && leftSel.id === id) {
          setLeftSel(next[0] ? { kind: 'pipeline', id: next[0].id } : null);
        }
        return next;
      });
      setNotice('Pipeline deleted.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to delete pipeline.');
    } finally {
      setSaving(false);
    }
  }

  async function handleWakeUpload(file: File | null) {
    if (!file || !canConfigure) return;
    setNotice('');
    try {
      const res = await uploadWakeWord(file);
      setWakeWords((prev) => [...prev, res.model]);
      setNotice(`Uploaded wake word "${res.model.name}".`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Wake word upload failed.');
    }
  }

  async function handleBaseUpload(file: File | null) {
    const kind = baseUploadRef.current?.kind;
    if (!file || !kind || !canConfigure) return;
    setNotice('');
    try {
      const res = await uploadBaseModel(kind, file);
      setBaseModels(res.baseModels);
      setNotice(`Updated base model ${kind}.onnx.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Base model upload failed.');
    }
  }

  async function handleDownloadDefaults() {
    if (!canConfigure) return;
    setDownloadingDefaults(true);
    setNotice('');
    try {
      const res = await downloadDefaultWakeWords();
      setWakeWords(res.models);
      setBaseModels(res.baseModels);
      if (res.errors.length > 0) {
        setNotice(`Downloaded ${res.downloadedCount} model(s) (${res.errors.length} failed: ${res.errors[0].id}).`);
      } else {
        setNotice(
          res.downloadedCount > 0
            ? `Downloaded ${res.downloadedCount} default wake word model(s).`
            : 'All default wake word and base models are already cached.',
        );
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to download default wake words.');
    } finally {
      setDownloadingDefaults(false);
    }
  }

  async function handleReloadCommands() {
    if (!canConfigure) return;
    setNotice('');
    try {
      const res = await reloadStaticCommands();
      setCommandSets(res.sets);
      setCommandDiagnostics(res.diagnostics);
      setNotice(`Reloaded ${res.sets.length} static command set(s).`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to reload static commands.');
    }
  }

  async function handleCreatePairing() {
    if (!canConfigure) return;
    setNotice('');
    try {
      const res = await createSatellitePairing(pairingName.trim() || 'Room Satellite');
      setSatellites((prev) => [...prev, res.satellite]);
      setPairingInfo({ code: res.pairingCode, expiresAt: res.expiresAt });
      setPairingName('');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to create pairing code.');
    }
  }

  const updateRouterAgentOverride = (agentId: string, patch: Partial<VoiceAgentOverride>) => {
    if (!draft || draft.target.kind !== 'router') return;
    const prevMap = draft.target.agentOverrides ?? {};
    const prev = prevMap[agentId] ?? {};
    patchDraft({
      target: {
        ...draft.target,
        agentOverrides: {
          ...prevMap,
          [agentId]: { ...prev, ...patch },
        },
      },
    });
  };

  const activeRouter =
    draft?.target.kind === 'router'
      ? routers.find((r) => r.id === (draft.target as { routerId: string }).routerId)
      : undefined;
  const activeAgent =
    draft?.target.kind === 'agent'
      ? agents.find((a) => a.id === (draft.target as { agentProfileId: string }).agentProfileId)
      : undefined;

  const selectedOutputProvider = useMemo(() => {
    if (!draft) return undefined;
    return draft.ttsProviderId
      ? outputProviders.find((p) => p.id === draft.ttsProviderId)
      : outputProviders.find((p) => p.active);
  }, [draft?.ttsProviderId, outputProviders]);

  const availableVoices = useMemo(() => {
    if (selectedOutputProvider?.provider === 'openai' && selectedOutputProvider.voices?.length) {
      return selectedOutputProvider.voices;
    }
    if (selectedOutputProvider?.provider === 'openai' && selectedOutputProvider.voice) {
      return [selectedOutputProvider.voice];
    }
    if (selectedOutputProvider?.provider === 'gemini' && selectedOutputProvider.voice) {
      return [selectedOutputProvider.voice];
    }
    return [];
  }, [selectedOutputProvider]);

  const nodeHeader = useMemo(() => {
    if (!draft) return null;
    const map: Record<PipelineNodeKind, { label: string; icon: typeof Ear; meta: string }> = {
      wake_word: {
        label: 'Wake Word',
        icon: Ear,
        meta: `${draft.wakeWordIds.length} model${draft.wakeWordIds.length === 1 ? '' : 's'} · threshold ${(draft.wakeThresholdOverride ?? 0.5).toFixed(2)}`,
      },
      stt: {
        label: 'Speech-to-Text (STT)',
        icon: Mic,
        meta: `${nodeSubtitle(draft, 'stt', wakeWords, inputProviders, commandSets, agents, routers)} · VAD ${draft.vadSilenceMs}ms`,
      },
      static_commands: {
        label: 'Static Commands',
        icon: Zap,
        meta: `${draft.staticCommandSetIds.length} YAML set${draft.staticCommandSetIds.length === 1 ? '' : 's'} · declarative slot extraction`,
      },
      target: {
        label:
          draft.target.kind === 'router'
            ? activeRouter?.name ?? 'Router'
            : activeAgent?.name ?? 'Agent Profile',
        icon: draft.target.kind === 'router' ? Route : Bot,
        meta: `${draft.target.kind === 'router' ? 'Router' : 'Agent Profile'} · ${scopeLabel(draft.permissionScope)}`,
      },
      tts: {
        label: 'Text-to-Speech (TTS)',
        icon: Volume2,
        meta: `${draft.ttsVoice || 'Default'} · ${selectedOutputProvider?.provider === 'openai' ? '24 kHz PCM stream' : selectedOutputProvider?.provider ?? 'Default provider'}`,
      },
    };
    return map[selectedNode];
  }, [draft, selectedNode, wakeWords, inputProviders, commandSets, agents, routers, activeRouter, activeAgent, selectedOutputProvider]);

  return (
    <div className="voice-pipelines-root space-y-2">
      <input
        ref={wakeUploadRef}
        type="file"
        accept=".onnx"
        className="hidden"
        onChange={(e) => {
          void handleWakeUpload(e.target.files?.[0] ?? null);
          e.target.value = '';
        }}
      />
      <input
        ref={baseFileInputRef}
        type="file"
        accept=".onnx"
        className="hidden"
        onChange={(e) => {
          void handleBaseUpload(e.target.files?.[0] ?? null);
          e.target.value = '';
        }}
      />

      {notice && (
        <div className="rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-xs text-[var(--text)]">
          {notice}
        </div>
      )}

      <div>
        <div className="flex flex-col space-y-4">
          {section === 'pipelines' && (
            <section className="space-y-1">
              <div className="tools-section-heading">
                <h3>Pipelines</h3>
                {canConfigure && (
                  <button
                    type="button"
                    aria-label="New pipeline"
                    title="New pipeline"
                    disabled={saving}
                    onClick={() => void handleAddPipeline()}
                  >
                    <Plus size={18} />
                  </button>
                )}
              </div>

              {loading ? (
                <p className="py-2 text-xs text-[var(--muted)]">Loading pipelines…</p>
              ) : pipelines.length === 0 ? (
                <p className="py-2 text-xs text-[var(--muted)]">
                  No pipelines configured. Click + to build one.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border)]">
                  {pipelines.map((p) => {
                    const active = leftSel?.kind === 'pipeline' && leftSel.id === p.id;
                    const wake = wakeWords.find((w) => p.wakeWordIds.includes(w.id))?.name ?? 'Manual';
                    const target = nodeSubtitle(p, 'target', wakeWords, inputProviders, commandSets, agents, routers);
                    return (
                      <div key={p.id} className="group flex items-center justify-between gap-3 py-2.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <Switch
                            aria-label={`Enable ${p.name}`}
                            checked={active && draft ? draft.enabled : p.enabled}
                            disabled={!canConfigure || saving}
                            onCheckedChange={(checked) => {
                              if (active && draft) {
                                patchDraft({ enabled: checked });
                              } else {
                                void updatePipelineApi(p.id, { enabled: checked })
                                  .then((res) =>
                                    setPipelines((prev) => prev.map((x) => (x.id === p.id ? res.pipeline : x))),
                                  )
                                  .catch((e) => setNotice(e instanceof Error ? e.message : String(e)));
                              }
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => setLeftSel(active ? null : { kind: 'pipeline', id: p.id })}
                            className="min-w-0 cursor-pointer text-left"
                            style={{ background: 'transparent', border: 'none' }}
                          >
                            <div className="flex items-center gap-2 text-sm">
                              <span className="truncate font-medium text-[var(--text)]">{p.name}</span>
                              {p.isDefault && (
                                <span className="text-[11px] text-emerald-400">Default</span>
                              )}
                            </div>
                            <div className="truncate text-xs text-[var(--muted)]">
                              {wake} → {target}
                            </div>
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (!active) setLeftSel({ kind: 'pipeline', id: p.id });
                              setPipelineTestOpen((v) => (active ? !v : true));
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)]"
                            style={{ background: 'transparent', border: 'none' }}
                          >
                            <Play size={12} /> Test
                          </button>
                          {canConfigure && (
                            <Popover>
                              <PopoverTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={`Actions for ${p.name}`}
                                  className="flex size-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] opacity-0 transition-opacity group-hover:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5 hover:text-[var(--text)]"
                                  style={{ background: 'transparent', border: 'none' }}
                                >
                                  <MoreHorizontal size={15} />
                                </button>
                              </PopoverTrigger>
                              <PopoverPortal>
                                <PopoverContent align="end" className="session-action-menu z-[200]">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextName = window.prompt('Rename pipeline', p.name)?.trim();
                                      if (!nextName || nextName === p.name) return;
                                      void updatePipelineApi(p.id, { name: nextName })
                                        .then((res) => {
                                          setPipelines((prev) =>
                                            prev.map((x) => (x.id === p.id ? res.pipeline : x)),
                                          );
                                          if (active && draft) {
                                            setDraft((d) => (d ? { ...d, name: res.pipeline.name } : d));
                                          }
                                        })
                                        .catch((e) => setNotice(e instanceof Error ? e.message : String(e)));
                                    }}
                                  >
                                    Rename
                                  </button>
                                  {!p.isDefault && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (active && draft) {
                                          patchDraft({ isDefault: true });
                                        } else {
                                          void updatePipelineApi(p.id, { isDefault: true })
                                            .then((res) =>
                                              setPipelines((prev) =>
                                                prev.map((x) => ({
                                                  ...x,
                                                  isDefault: x.id === res.pipeline.id,
                                                })),
                                              ),
                                            )
                                            .catch((e) => setNotice(e instanceof Error ? e.message : String(e)));
                                        }
                                      }}
                                    >
                                      Set default
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="session-action-delete"
                                    onClick={() => void handleDeletePipeline(p.id)}
                                  >
                                    Delete
                                  </button>
                                </PopoverContent>
                              </PopoverPortal>
                            </Popover>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Selected pipeline canvas + node editor (or wake_words / satellites section) */}
          <div className="flex min-w-0 flex-col">
            {leftSel?.kind === 'pipeline' && draft && nodeHeader && (
              <>
                <div className="overflow-hidden rounded-lg border border-[var(--border)]">
                <PipelineFlowCanvas
                  pipeline={draft}
                  selectedNode={selectedNode}
                  zoom={zoom}
                  wakeWords={wakeWords}
                  inputProviders={inputProviders}
                  outputProviders={outputProviders}
                  commandSets={commandSets}
                  agents={agents}
                  routers={routers}
                  onZoom={setZoom}
                  onSelectNode={setSelectedNode}
                  onToggleStatic={() => {
                    if (!canConfigure) return;
                    const firstSet = commandSets[0]?.id;
                    if (firstSet) patchDraft({ staticCommandSetIds: [firstSet] });
                  }}
                />
                </div>

                <div className="bg-[var(--bg)]">
                  <div className="flex flex-nowrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3.5">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--card)] text-[var(--text)]">
                        <nodeHeader.icon size={15} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <strong className="truncate text-[13px] font-semibold text-[var(--text)]">
                            {nodeHeader.label}
                          </strong>
                        </div>
                      </div>
                    </div>

                    {canConfigure && (
                      <div className="flex shrink-0 items-center gap-2">
                        {dirty && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={saving}
                            aria-label="Save pipeline"
                            title="Save"
                            onClick={() => void saveDraft()}
                            className="h-7 w-7 p-0"
                          >
                            <Save size={13} />
                          </Button>
                        )}
                        {!draft.isDefault && (
                          <button
                            type="button"
                            onClick={() => patchDraft({ isDefault: true })}
                            className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] text-[var(--muted)] transition-colors hover:text-[var(--text)]"
                            style={{ border: '1px solid var(--border)', background: 'var(--card)' }}
                          >
                            Set default
                          </button>
                        )}
                        <Switch
                          aria-label={`Enable ${draft.name}`}
                          checked={draft.enabled}
                          onCheckedChange={(checked) => patchDraft({ enabled: checked })}
                        />
                        <Popover>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              aria-label="Pipeline actions"
                              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--text)]"
                              style={{ background: 'transparent', border: 'none' }}
                            >
                              <MoreHorizontal size={15} />
                            </button>
                          </PopoverTrigger>
                          <PopoverPortal>
                            <PopoverContent align="end" className="w-40 p-1">
                              <button
                                type="button"
                                onClick={() => setPipelineTestOpen((v) => !v)}
                                className="flex w-full cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-[var(--text)] hover:bg-white/5"
                                style={{ background: 'transparent', border: 'none' }}
                              >
                                <Play size={12} /> {pipelineTestOpen ? 'Hide test' : 'Test pipeline'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeletePipeline(draft.id)}
                                className="flex w-full cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-red-400 hover:bg-white/5"
                                style={{ background: 'transparent', border: 'none' }}
                              >
                                <Trash2 size={12} /> Delete pipeline
                              </button>
                            </PopoverContent>
                          </PopoverPortal>
                        </Popover>
                      </div>
                    )}
                  </div>

                  {pipelineTestOpen && (
                    <div className="border-b border-[var(--border)] bg-[var(--card)]/50 px-5 py-3.5 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <Input
                          value={pipelineTestInput}
                          onChange={(e) => setPipelineTestInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleTestPipeline();
                          }}
                          placeholder="Type a test utterance (e.g. Turn on the living room lights)..."
                          className="h-8 flex-1 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={pipelineTestBusy || !pipelineTestInput.trim()}
                          onClick={() => void handleTestPipeline()}
                          className="h-8 gap-1.5 text-xs"
                        >
                          <Play size={12} /> {pipelineTestBusy ? 'Testing…' : 'Run test'}
                        </Button>
                      </div>
                      {pipelineTestError && (
                        <div className="text-xs text-red-400">{pipelineTestError}</div>
                      )}
                      {pipelineTestResult && (
                        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3 text-xs space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge className="border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[10px] text-emerald-400">
                              {pipelineTestResult.stage === 'static_command' ? 'Static Command Match' : 'Routed to Target'}
                            </Badge>
                            {pipelineTestResult.agentName && (
                              <span className="text-[var(--text)] font-medium">
                                Agent: {pipelineTestResult.agentName}
                              </span>
                            )}
                            {pipelineTestResult.effectiveHarness && (
                              <span className="text-[var(--muted)]">
                                {pipelineTestResult.effectiveHarness}
                                {pipelineTestResult.effectiveModel ? ` / ${pipelineTestResult.effectiveModel}` : ''}
                              </span>
                            )}
                            {pipelineTestResult.effectiveScope && (
                              <span className="text-[var(--muted)]">
                                Scope: {scopeLabel(pipelineTestResult.effectiveScope)}
                              </span>
                            )}
                          </div>
                          {pipelineTestResult.matchedCommand && (
                            <div className="text-[var(--muted)]">
                              Rule: <span className="text-[var(--text)]">{pipelineTestResult.matchedCommand.rule.id}</span>
                              {pipelineTestResult.replyText && (
                                <> · Reply: <span className="text-[var(--text)]">"{pipelineTestResult.replyText}"</span></>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-4 px-5 py-4">
                    {/* WAKE WORD */}
                    {selectedNode === 'wake_word' && (
                      <div className="space-y-3">
                        <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2">
                          {draft.wakeWordIds.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {wakeWords
                                .filter((ww) => draft.wakeWordIds.includes(ww.id))
                                .map((ww) => (
                                  <span
                                    key={ww.id}
                                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-xs text-[var(--text)]"
                                  >
                                    <span className="rounded bg-white/10 px-1 py-0 font-mono text-[9px] uppercase text-[var(--muted)]">
                                      {ww.name.slice(0, 2)}
                                    </span>
                                    <span className="font-mono text-[11px]">{ww.name}</span>
                                    {canConfigure && (
                                      <button
                                        type="button"
                                        aria-label={`Remove ${ww.name}`}
                                        onClick={() =>
                                          patchDraft({
                                            wakeWordIds: draft.wakeWordIds.filter((id) => id !== ww.id),
                                          })
                                        }
                                        className="ml-0.5 inline-flex h-3.5 w-3.5 cursor-pointer items-center justify-center rounded-full border border-[var(--border)] text-[10px] leading-none text-[var(--muted)] hover:text-[var(--text)]"
                                        style={{ background: 'transparent' }}
                                      >
                                        ×
                                      </button>
                                    )}
                                  </span>
                                ))}
                            </div>
                          )}
                          <Input
                            disabled={!canConfigure}
                            value={wakeWordSearch}
                            onFocus={() => setWakeWordPickerOpen(true)}
                            onChange={(e) => {
                              setWakeWordSearch(e.target.value);
                              setWakeWordPickerOpen(true);
                            }}
                            placeholder="Search wake words (e.g. Hey Jarvis)..."
                            className="h-8 text-xs"
                          />
                          {canConfigure && wakeWordPickerOpen && (
                            <div className="max-h-44 space-y-0.5 overflow-y-auto border-t border-[var(--border)] pt-1.5">
                              {wakeWords
                                .filter((ww) => {
                                  if (draft.wakeWordIds.includes(ww.id)) return false;
                                  const q = wakeWordSearch.trim().toLowerCase();
                                  if (!q) return true;
                                  return (
                                    ww.name.toLowerCase().includes(q) ||
                                    ww.slug.toLowerCase().includes(q)
                                  );
                                })
                                .map((ww) => (
                                  <button
                                    key={ww.id}
                                    type="button"
                                    onClick={() => {
                                      patchDraft({
                                        wakeWordIds: [...draft.wakeWordIds, ww.id],
                                      });
                                      setWakeWordSearch('');
                                      setWakeWordPickerOpen(false);
                                    }}
                                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-white/5"
                                    style={{ background: 'transparent', border: 'none' }}
                                  >
                                    <span className="flex items-center gap-2">
                                      <span className="rounded bg-white/10 px-1 py-0 font-mono text-[9px] uppercase text-[var(--muted)]">
                                        {ww.name.slice(0, 2)}
                                      </span>
                                      <span className="font-medium text-[var(--text)]">{ww.name}</span>
                                    </span>
                                    <span className="font-mono text-[10px] text-[var(--muted)]">
                                      {ww.slug}.onnx
                                    </span>
                                  </button>
                                ))}
                              {wakeWords.filter(
                                (ww) =>
                                  !draft.wakeWordIds.includes(ww.id) &&
                                  (!wakeWordSearch.trim() ||
                                    ww.name.toLowerCase().includes(wakeWordSearch.trim().toLowerCase()) ||
                                    ww.slug.toLowerCase().includes(wakeWordSearch.trim().toLowerCase())),
                              ).length === 0 && (
                                <p className="px-2 py-1 text-[11px] text-[var(--muted)]">
                                  {wakeWords.length === 0
                                    ? 'No wake word models uploaded yet.'
                                    : 'All matching wake words are selected.'}
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        {draft.wakeWordIds.length > 0 && (
                          <div className="space-y-2">
                            {wakeWords
                              .filter((ww) => draft.wakeWordIds.includes(ww.id))
                              .map((ww) => {
                                const effectiveThreshold = draft.wakeThresholdOverride ?? ww.defaultThreshold;
                                return (
                                  <div
                                    key={ww.id}
                                    className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)]/50 px-5 py-4"
                                  >
                                    <div className="flex min-w-0 items-center gap-3">
                                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] text-[var(--accent)]">
                                        <Ear size={13} />
                                      </span>
                                      <span className="truncate text-sm font-medium text-[var(--text)]">
                                        {ww.name}
                                      </span>
                                    </div>
                                    <span className="flex shrink-0 items-center gap-1.5">
                                      {canConfigure && (
                                        <button
                                          type="button"
                                          aria-label={`Edit ${ww.name} threshold`}
                                          title={`Edit ${ww.name} threshold`}
                                          onClick={() => setEditingWakeWordThresholdId(ww.id)}
                                          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[var(--muted)] hover:bg-white/10 hover:text-[var(--text)]"
                                          style={{ background: 'transparent', border: 'none' }}
                                        >
                                          <Pencil size={12} />
                                        </button>
                                      )}
                                      <Badge className="px-1.5 py-0 font-mono text-[10px]">
                                        ≥ {effectiveThreshold.toFixed(2)}
                                      </Badge>
                                    </span>
                                  </div>
                                );
                              })}
                          </div>
                        )}

                        {(() => {
                          const editingWw = editingWakeWordThresholdId
                            ? wakeWords.find((w) => w.id === editingWakeWordThresholdId)
                            : undefined;
                          const val = draft.wakeThresholdOverride ?? editingWw?.defaultThreshold ?? 0.5;
                          return (
                            <Dialog
                              open={Boolean(editingWw)}
                              onOpenChange={(isOpen) => {
                                if (!isOpen) setEditingWakeWordThresholdId(null);
                              }}
                            >
                              <DialogPortal>
                                <DialogOverlay className="overlay nested-overlay" />
                                <DialogContent
                                  className="modal nested-dialog space-y-4"
                                  aria-describedby={undefined}
                                >
                                  <DialogTitle>
                                    {editingWw ? `${editingWw.name} threshold` : 'Wake word threshold'}
                                  </DialogTitle>
                                  <div className="space-y-2">
                                    <div className="flex items-center justify-between text-xs">
                                      <span className="text-[var(--muted)]">Activation threshold</span>
                                      <span className="font-mono text-[var(--text)]">{val.toFixed(2)}</span>
                                    </div>
                                    <input
                                      type="range"
                                      min={0.2}
                                      max={0.95}
                                      step={0.01}
                                      value={val}
                                      onChange={(e) =>
                                        patchDraft({ wakeThresholdOverride: Number(e.target.value) })
                                      }
                                      className="w-full accent-[var(--accent)]"
                                    />
                                  </div>
                                  <div className="flex justify-end gap-2">
                                    {draft.wakeThresholdOverride !== null && (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => patchDraft({ wakeThresholdOverride: null })}
                                      >
                                        Reset default
                                      </Button>
                                    )}
                                    <Button
                                      type="button"
                                      size="sm"
                                      onClick={() => setEditingWakeWordThresholdId(null)}
                                    >
                                      Done
                                    </Button>
                                  </div>
                                </DialogContent>
                              </DialogPortal>
                            </Dialog>
                          );
                        })()}
                      </div>
                    )}

                    {/* STT */}
                    {selectedNode === 'stt' && (
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                        <label className="block space-y-1 md:col-span-2">
                          <span className="text-[11px] text-[var(--muted)]">Transcription provider</span>
                          <select
                            disabled={!canConfigure}
                            value={draft.sttProviderId ?? ''}
                            onChange={(e) => patchDraft({ sttProviderId: e.target.value || null })}
                            className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-2 text-xs text-[var(--text)]"
                          >
                            <option value="">
                              Active default
                              {inputProviders.find((p) => p.active)
                                ? ` (${inputProviders.find((p) => p.active)!.name})`
                                : ''}
                            </option>
                            {inputProviders.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block space-y-1">
                            <span className="text-[11px] text-[var(--muted)]">VAD silence (ms)</span>
                            <Input
                              type="number"
                              disabled={!canConfigure}
                              value={draft.vadSilenceMs}
                              onChange={(e) => patchDraft({ vadSilenceMs: Number(e.target.value) || 1200 })}
                              className="h-8 text-xs"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] text-[var(--muted)]">Max capture (s)</span>
                            <Input
                              type="number"
                              disabled={!canConfigure}
                              value={Math.round(draft.maxCaptureMs / 1000)}
                              onChange={(e) => patchDraft({ maxCaptureMs: (Number(e.target.value) || 15) * 1000 })}
                              className="h-8 text-xs"
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    {/* STATIC COMMANDS */}
                    {selectedNode === 'static_commands' && (
                      <div className="space-y-3">
                        <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2">
                          {draft.staticCommandSetIds.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {commandSets
                                .filter((cs) => draft.staticCommandSetIds.includes(cs.id))
                                .map((cs) => (
                                  <span
                                    key={cs.id}
                                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-xs text-[var(--text)]"
                                  >
                                    <span className="rounded bg-white/10 px-1 py-0 font-mono text-[9px] uppercase text-[var(--muted)]">
                                      {cs.label.slice(0, 2)}
                                    </span>
                                    <span className="font-mono text-[11px]">{cs.label}</span>
                                    {canConfigure && (
                                      <button
                                        type="button"
                                        aria-label={`Remove ${cs.label}`}
                                        onClick={() =>
                                          patchDraft({
                                            staticCommandSetIds: draft.staticCommandSetIds.filter((id) => id !== cs.id),
                                          })
                                        }
                                        className="ml-0.5 inline-flex h-3.5 w-3.5 cursor-pointer items-center justify-center rounded-full border border-[var(--border)] text-[10px] leading-none text-[var(--muted)] hover:text-[var(--text)]"
                                        style={{ background: 'transparent' }}
                                      >
                                        ×
                                      </button>
                                    )}
                                  </span>
                                ))}
                            </div>
                          )}
                          <div className="flex items-center gap-2">
                            <Input
                              disabled={!canConfigure}
                              value={commandSetSearch}
                              onFocus={() => setCommandSetPickerOpen(true)}
                              onChange={(e) => {
                                setCommandSetSearch(e.target.value);
                                setCommandSetPickerOpen(true);
                              }}
                              placeholder="Search command sets (e.g. Home Assistant)..."
                              className="h-8 flex-1 text-xs"
                            />
                            {canConfigure && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="vp-btn h-8 shrink-0 gap-1.5 text-[11px]"
                                onClick={() => void handleReloadCommands()}
                              >
                                <RefreshCw size={11} /> Reload YAML
                              </Button>
                            )}
                          </div>
                          {canConfigure && commandSetPickerOpen && (
                            <div className="max-h-44 space-y-0.5 overflow-y-auto border-t border-[var(--border)] pt-1.5">
                              {commandSets
                                .filter((cs) => {
                                  if (draft.staticCommandSetIds.includes(cs.id)) return false;
                                  const q = commandSetSearch.trim().toLowerCase();
                                  if (!q) return true;
                                  return (
                                    cs.label.toLowerCase().includes(q) ||
                                    cs.id.toLowerCase().includes(q) ||
                                    cs.file.toLowerCase().includes(q)
                                  );
                                })
                                .map((cs) => (
                                  <button
                                    key={cs.id}
                                    type="button"
                                    onClick={() => {
                                      patchDraft({
                                        staticCommandSetIds: [...draft.staticCommandSetIds, cs.id],
                                      });
                                      setCommandSetSearch('');
                                      setCommandSetPickerOpen(false);
                                    }}
                                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-white/5"
                                    style={{ background: 'transparent', border: 'none' }}
                                  >
                                    <span className="flex items-center gap-2">
                                      <span className="rounded bg-white/10 px-1 py-0 font-mono text-[9px] uppercase text-[var(--muted)]">
                                        {cs.label.slice(0, 2)}
                                      </span>
                                      <span className="font-medium text-[var(--text)]">{cs.label}</span>
                                      <span className="text-[11px] text-[var(--muted)]">
                                        ({cs.rules.length})
                                      </span>
                                    </span>
                                    <span className="font-mono text-[10px] text-[var(--muted)]">{cs.file}</span>
                                  </button>
                                ))}
                              {commandSets.filter(
                                (cs) =>
                                  !draft.staticCommandSetIds.includes(cs.id) &&
                                  (!commandSetSearch.trim() ||
                                    cs.label.toLowerCase().includes(commandSetSearch.trim().toLowerCase()) ||
                                    cs.id.toLowerCase().includes(commandSetSearch.trim().toLowerCase()) ||
                                    cs.file.toLowerCase().includes(commandSetSearch.trim().toLowerCase())),
                              ).length === 0 && (
                                <p className="px-2 py-1 text-[11px] text-[var(--muted)]">
                                  All matching command sets are selected.
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        {commandDiagnostics.length > 0 && (
                          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                            {commandDiagnostics.map((d) => (
                              <div key={d.file}>
                                <strong>{d.file}:</strong> {d.error}
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="space-y-2">
                          {commandSets
                            .filter((cs) => draft.staticCommandSetIds.includes(cs.id))
                            .map((cs) => {
                              const open = Boolean(expandedCommandSets[cs.id]);
                              return (
                                <div
                                  key={cs.id}
                                  className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)]/50"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedCommandSets((prev) => ({ ...prev, [cs.id]: !prev[cs.id] }))
                                    }
                                    className="flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-white/[0.03]"
                                    style={{ background: 'transparent', border: 'none' }}
                                  >
                                    <div className="flex min-w-0 items-center gap-3">
                                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] text-[var(--accent)]">
                                        <Zap size={13} />
                                      </span>
                                      <span className="truncate text-sm font-medium text-[var(--text)]">
                                        {cs.label}
                                      </span>
                                    </div>
                                    <span className="flex shrink-0 items-center gap-1.5">
                                      {canConfigure && cs.defaultProperties && cs.defaultProperties.length > 0 && (
                                        <span
                                          role="button"
                                          tabIndex={0}
                                          aria-label={`Edit ${cs.label} properties`}
                                          title={`Edit ${cs.label} properties`}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setEditingCommandSetPropsId(cs.id);
                                          }}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              setEditingCommandSetPropsId(cs.id);
                                            }
                                          }}
                                          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[var(--muted)] hover:bg-white/10 hover:text-[var(--text)]"
                                        >
                                          <Pencil size={12} />
                                        </span>
                                      )}
                                      <Badge className="px-1.5 py-0 font-mono text-[10px]">
                                        {cs.rules.length}
                                      </Badge>
                                      {open ? (
                                        <ChevronDown size={15} className="text-[var(--muted)]" />
                                      ) : (
                                        <ChevronRight size={15} className="text-[var(--muted)]" />
                                      )}
                                    </span>
                                  </button>
                                  {open && (
                                    <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]/60 px-5 py-2.5">
                                      {cs.rules.map((rule) => {
                                        const matched = matchResult?.rule.id === rule.id;
                                        return (
                                          <div
                                            key={rule.id}
                                            className={`flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs ${
                                              matched ? 'bg-emerald-500/[0.06]' : ''
                                            }`}
                                          >
                                            <div className="min-w-0">
                                              <div className="flex items-center gap-2">
                                                <span className="font-medium text-[var(--text)]">
                                                  {rule.displayPattern}
                                                </span>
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
                                              {rule.examples && rule.examples.length > 0 && (
                                                <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-[var(--muted)]">
                                                  {rule.examples.map((ex) => (
                                                    <span
                                                      key={ex}
                                                      className="rounded border border-[var(--border)] bg-[var(--card)]/60 px-1.5 py-0.5 text-[10px] text-[var(--muted)]"
                                                    >
                                                      &ldquo;{ex}&rdquo;
                                                    </span>
                                                  ))}
                                                </div>
                                              )}
                                            </div>
                                            <Badge className="px-1.5 py-0 text-[9px]">{rule.access}</Badge>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          {draft.staticCommandSetIds.length === 0 && (
                            <p className="py-3 text-xs text-[var(--muted)]">
                              Static commands disabled — transcripts go straight to the Target step.
                            </p>
                          )}
                        </div>

                        {(() => {
                          const editingSet = editingCommandSetPropsId
                            ? commandSets.find((cs) => cs.id === editingCommandSetPropsId)
                            : undefined;
                          return (
                            <Dialog
                              open={Boolean(editingSet)}
                              onOpenChange={(isOpen) => {
                                if (!isOpen) setEditingCommandSetPropsId(null);
                              }}
                            >
                              <DialogPortal>
                                <DialogOverlay className="overlay nested-overlay" />
                                <DialogContent
                                  className="modal nested-dialog space-y-4"
                                  aria-describedby={undefined}
                                >
                                  <DialogTitle>
                                    {editingSet ? `${editingSet.label} properties` : 'Command set properties'}
                                  </DialogTitle>
                                  <div className="space-y-3">
                                    {(editingSet?.defaultProperties ?? []).map((prop) => (
                                      <label key={prop.name} className="block space-y-1">
                                        <span className="text-xs text-[var(--muted)]">{prop.label}</span>
                                        <Input
                                          value={
                                            (editingSet && draft.staticCommandSetProps?.[editingSet.id]?.[prop.name]) ??
                                            ''
                                          }
                                          placeholder={prop.placeholder || prop.name}
                                          onChange={(e) => {
                                            if (!editingSet) return;
                                            const curProps = draft.staticCommandSetProps ?? {};
                                            const curSet = curProps[editingSet.id] ?? {};
                                            patchDraft({
                                              staticCommandSetProps: {
                                                ...curProps,
                                                [editingSet.id]: {
                                                  ...curSet,
                                                  [prop.name]: e.target.value,
                                                },
                                              },
                                            });
                                          }}
                                          className="h-8 text-xs"
                                        />
                                      </label>
                                    ))}
                                  </div>
                                  <div className="flex justify-end">
                                    <Button
                                      type="button"
                                      size="sm"
                                      onClick={() => setEditingCommandSetPropsId(null)}
                                    >
                                      Done
                                    </Button>
                                  </div>
                                </DialogContent>
                              </DialogPortal>
                            </Dialog>
                          );
                        })()}
                      </div>
                    )}

                    {/* TARGET (AGENT | ROUTER + OVERRIDES) */}
                    {selectedNode === 'target' && (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="inline-flex gap-0.5 rounded-md border border-[var(--border)] bg-[var(--card)] p-0.5">
                            {(['agent', 'router'] as const).map((kind) => {
                              const active = draft.target.kind === kind;
                              return (
                                <button
                                  key={kind}
                                  type="button"
                                  disabled={!canConfigure}
                                  onClick={() => {
                                    if (kind === draft.target.kind) return;
                                    if (kind === 'agent') {
                                      patchDraft({
                                        targetKind: 'agent',
                                        target: { kind: 'agent', agentProfileId: agents[0]?.id ?? '' },
                                      });
                                    } else {
                                      patchDraft({
                                        targetKind: 'router',
                                        target: {
                                          kind: 'router',
                                          routerId: routers[0]?.id ?? '',
                                          presetId: null,
                                          agentOverrides: {},
                                        },
                                      });
                                    }
                                  }}
                                  className="vp-seg-btn inline-flex cursor-pointer items-center gap-1.5 rounded text-xs"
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
                          <div className="flex items-center gap-2 text-[11px]">
                            <ShieldCheck size={14} className="shrink-0 text-emerald-400" />
                            <select
                              aria-label="Permission scope"
                              disabled={!canConfigure}
                              value={draft.permissionScope}
                              onChange={(e) =>
                                patchDraft({ permissionScope: e.target.value as VoicePermissionScope })
                              }
                              className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-xs text-[var(--text)]"
                            >
                              <option value="read_only_ask">Read-only + Ask on phone</option>
                              <option value="read_only_deny">Strict read-only (deny writes)</option>
                              <option value="inherit">Inherit profile policy</option>
                            </select>
                          </div>
                        </div>

                        {draft.target.kind === 'agent' ? (
                          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                            <label className="block space-y-1">
                              <span className="text-[11px] text-[var(--muted)]">Agent Profile</span>
                              <select
                                disabled={!canConfigure}
                                value={draft.target.agentProfileId}
                                onChange={(e) =>
                                  patchDraft({
                                    target: {
                                      kind: 'agent',
                                      agentProfileId: e.target.value,
                                      override: draft.target.kind === 'agent' ? draft.target.override : undefined,
                                    },
                                  })
                                }
                                className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--text)]"
                              >
                                {agents.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="block space-y-1">
                              <span className="text-[11px] text-[var(--muted)]">Tool Policy override</span>
                              <select
                                disabled={!canConfigure}
                                value={draft.target.override?.toolPolicyId ?? ''}
                                onChange={(e) => {
                                  if (draft.target.kind !== 'agent') return;
                                  patchDraft({
                                    target: {
                                      ...draft.target,
                                      override: {
                                        ...draft.target.override,
                                        toolPolicyId: e.target.value || null,
                                      },
                                    },
                                  });
                                }}
                                className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--text)]"
                              >
                                <option value="">Default policy</option>
                                {(agentPolicies[draft.target.agentProfileId] ?? []).map((pol) => (
                                  <option key={pol.id} value={pol.id}>
                                    {pol.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="block space-y-1">
                              <span className="text-[11px] text-[var(--muted)]">Context tier</span>
                              <select
                                disabled={!canConfigure}
                                value={draft.target.override?.contextTier ?? ''}
                                onChange={(e) => {
                                  if (draft.target.kind !== 'agent') return;
                                  patchDraft({
                                    target: {
                                      ...draft.target,
                                      override: {
                                        ...draft.target.override,
                                        contextTier: (e.target.value || null) as VoiceAgentOverride['contextTier'],
                                      },
                                    },
                                  });
                                }}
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
                                disabled={!canConfigure}
                                value={draft.target.override?.model ?? ''}
                                placeholder={activeAgent?.defaultModel ?? 'Profile default'}
                                onChange={(e) => {
                                  if (draft.target.kind !== 'agent') return;
                                  patchDraft({
                                    target: {
                                      ...draft.target,
                                      override: {
                                        ...draft.target.override,
                                        model: e.target.value || null,
                                      },
                                    },
                                  });
                                }}
                                className="h-8 text-xs"
                              />
                            </label>
                            <label className="block space-y-1 md:col-span-2">
                              <span className="text-[11px] text-[var(--muted)]">Additive voice instructions</span>
                              <Input
                                disabled={!canConfigure}
                                value={draft.target.override?.instructionsAppend ?? ''}
                                placeholder="Reply in 1–2 concise spoken sentences."
                                onChange={(e) => {
                                  if (draft.target.kind !== 'agent') return;
                                  patchDraft({
                                    target: {
                                      ...draft.target,
                                      override: {
                                        ...draft.target.override,
                                        instructionsAppend: e.target.value || null,
                                      },
                                    },
                                  });
                                }}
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
                                  disabled={!canConfigure}
                                  value={draft.target.routerId}
                                  onChange={(e) =>
                                    patchDraft({
                                      target: {
                                        kind: 'router',
                                        routerId: e.target.value,
                                        presetId: null,
                                        agentOverrides: {},
                                      },
                                    })
                                  }
                                  className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-xs text-[var(--text)]"
                                >
                                  {routers.map((r) => (
                                    <option key={r.id} value={r.id}>
                                      {r.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="block space-y-1">
                                <span className="text-[11px] text-[var(--muted)]">Preset</span>
                                <select
                                  disabled={!canConfigure}
                                  value={draft.target.presetId ?? ''}
                                  onChange={(e) => {
                                    if (draft.target.kind !== 'router') return;
                                    patchDraft({
                                      target: { ...draft.target, presetId: e.target.value || null },
                                    });
                                  }}
                                  className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-xs text-[var(--text)]"
                                >
                                  <option value="">Router default</option>
                                  {(routerPresets[draft.target.routerId] ?? []).map((pr) => (
                                    <option key={pr.id} value={pr.id}>
                                      {pr.name} ({pr.policy})
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="block space-y-1">
                                <span className="text-[11px] text-[var(--muted)]">Sensitive reads (ask)</span>
                                <Input
                                  disabled={!canConfigure}
                                  value={draft.sensitiveTools.join(', ')}
                                  placeholder="email.read_*"
                                  onChange={(e) =>
                                    patchDraft({
                                      sensitiveTools: e.target.value
                                        .split(',')
                                        .map((s) => s.trim())
                                        .filter(Boolean),
                                    })
                                  }
                                  className="h-8 font-mono text-[11px]"
                                />
                              </label>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* TTS */}
                    {selectedNode === 'tts' && (
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                        <label className="block space-y-1 md:col-span-2">
                          <span className="text-[11px] text-[var(--muted)]">Speech output provider</span>
                          <select
                            disabled={!canConfigure}
                            value={draft.ttsProviderId ?? ''}
                            onChange={(e) =>
                              patchDraft({ ttsProviderId: e.target.value || null, ttsVoice: null })
                            }
                            className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--text)]"
                          >
                            <option value="">
                              Active default
                              {outputProviders.find((p) => p.active)
                                ? ` (${outputProviders.find((p) => p.active)!.name})`
                                : ''}
                            </option>
                            {outputProviders.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[11px] text-[var(--muted)]">Voice</span>
                          <div className="flex gap-1.5">
                            {availableVoices.length > 0 ? (
                              <select
                                disabled={!canConfigure}
                                value={draft.ttsVoice ?? ''}
                                onChange={(e) => patchDraft({ ttsVoice: e.target.value || null })}
                                className="w-full rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-xs text-[var(--text)]"
                              >
                                <option value="">Provider default</option>
                                {availableVoices.map((v) => (
                                  <option key={v} value={v}>
                                    {v}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <Input
                                disabled={!canConfigure}
                                value={draft.ttsVoice ?? ''}
                                placeholder="Default voice"
                                onChange={(e) => patchDraft({ ttsVoice: e.target.value || null })}
                                className="h-8 text-xs"
                              />
                            )}
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="shrink-0 px-2"
                              aria-label="Preview voice"
                            >
                              <Play size={12} />
                            </Button>
                          </div>
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block space-y-1">
                            <span className="text-[11px] text-[var(--muted)]">Idle (m)</span>
                            <Input
                              type="number"
                              disabled={!canConfigure}
                              value={Math.round(draft.sessionIdleTimeoutMs / 60_000)}
                              onChange={(e) =>
                                patchDraft({ sessionIdleTimeoutMs: (Number(e.target.value) || 10) * 60_000 })
                              }
                              className="h-8 text-xs"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] text-[var(--muted)]">Approve (s)</span>
                            <Input
                              type="number"
                              disabled={!canConfigure}
                              value={Math.round(draft.approvalTimeoutMs / 1000)}
                              onChange={(e) =>
                                patchDraft({ approvalTimeoutMs: (Number(e.target.value) || 90) * 1000 })
                              }
                              className="h-8 text-xs"
                            />
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            {leftSel?.kind === 'wake_words' && (
              <section className="space-y-1">
                <div className="tools-section-heading">
                  <h3>Wake words</h3>
                  {canConfigure && (
                    <div className="flex items-center gap-2">
                      {(wakeWords.some((w) => w.isDefault && !w.downloaded) ||
                        baseModels.some((b) => b.status === 'missing')) && (
                        <button
                          type="button"
                          disabled={downloadingDefaults}
                          onClick={() => void handleDownloadDefaults()}
                          className="cursor-pointer whitespace-nowrap text-xs text-[var(--muted)] hover:text-[var(--text)]"
                          style={{
                            background: 'transparent',
                            border: 'none',
                            width: 'auto',
                            height: 'auto',
                            padding: '2px 6px',
                            fontSize: '12px',
                            lineHeight: '1.2',
                          }}
                        >
                          {downloadingDefaults ? 'Downloading…' : 'Download defaults'}
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="Upload wake word (.onnx)"
                        title="Upload .onnx wake word"
                        onClick={() => wakeUploadRef.current?.click()}
                      >
                        <Plus size={18} />
                      </button>
                    </div>
                  )}
                </div>

                <div className="divide-y divide-[var(--border)]">
                  {wakeWords.length === 0 ? (
                    <p className="py-2 text-xs text-[var(--muted)]">No wake words configured.</p>
                  ) : (
                    wakeWords.map((ww) => (
                      <div key={ww.id} className="group flex items-center justify-between gap-3 py-2.5 text-sm">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-medium text-[var(--text)]">{ww.name}</span>
                            {!ww.isDefault && (
                              <span className="text-[11px] text-[var(--muted)]">Custom</span>
                            )}
                          </div>
                          <div className="truncate font-mono text-[11px] text-[var(--muted)]">
                            {ww.slug}.onnx · {formatBytes(ww.sizeBytes)} · ≥ {ww.defaultThreshold.toFixed(2)}
                          </div>
                        </div>
                        {canConfigure && (
                          <Popover>
                            <PopoverTrigger asChild>
                              <button
                                type="button"
                                aria-label={`Actions for ${ww.name}`}
                                className="flex size-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] opacity-0 transition-opacity group-hover:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5 hover:text-[var(--text)]"
                                style={{ background: 'transparent', border: 'none' }}
                              >
                                <MoreHorizontal size={15} />
                              </button>
                            </PopoverTrigger>
                            <PopoverPortal>
                              <PopoverContent align="end" className="session-action-menu z-[200]">
                                <button
                                  type="button"
                                  className="session-action-delete"
                                  onClick={() =>
                                    void deleteWakeWordApi(ww.id)
                                      .then(() => {
                                        setWakeWords((prev) => prev.filter((x) => x.id !== ww.id));
                                        setNotice(`Deleted "${ww.name}".`);
                                      })
                                      .catch((e) => setNotice(e.message))
                                  }
                                >
                                  Delete
                                </button>
                              </PopoverContent>
                            </PopoverPortal>
                          </Popover>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setBaseModelsOpen((v) => !v)}
                    className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--muted)] hover:text-[var(--text)]"
                    style={{ background: 'transparent', border: 'none' }}
                  >
                    {baseModelsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    <span>
                      Base models ({baseModels.filter((b) => b.status === 'ready').length}/{baseModels.length} ready)
                    </span>
                  </button>
                  {baseModelsOpen && (
                    <div className="mt-1.5 divide-y divide-[var(--border)] pl-5">
                      {baseModels.map((bm) => (
                        <div
                          key={bm.kind}
                          className="flex items-center justify-between py-1.5 text-xs text-[var(--muted)]"
                        >
                          <span className="font-mono">{bm.file}</span>
                          <div className="flex items-center gap-3">
                            <span>{bm.status === 'ready' ? formatBytes(bm.sizeBytes) : 'Missing'}</span>
                            {canConfigure && (
                              <button
                                type="button"
                                onClick={() => {
                                  baseUploadRef.current = { kind: bm.kind };
                                  baseFileInputRef.current?.click();
                                }}
                                className="cursor-pointer text-[var(--text)] underline-offset-2 hover:underline"
                                style={{ background: 'transparent', border: 'none' }}
                              >
                                {bm.status === 'ready' ? 'Replace' : 'Upload'}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}

            {leftSel?.kind === 'satellites' && (
              <section className="space-y-1">
                <div className="tools-section-heading">
                  <h3>Satellites</h3>
                  {canConfigure && (
                    <button
                      type="button"
                      aria-label="Pair satellite"
                      title="Pair satellite"
                      onClick={() => setPairingFormOpen((v) => !v)}
                    >
                      <Plus size={18} />
                    </button>
                  )}
                </div>

                {canConfigure && pairingFormOpen && (
                  <div className="flex items-center gap-2 py-2">
                    <Input
                      value={pairingName}
                      onChange={(e) => setPairingName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleCreatePairing();
                      }}
                      placeholder="Room or device name"
                      className="h-8 flex-1 text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => void handleCreatePairing()}
                    >
                      Pair
                    </Button>
                  </div>
                )}

                {pairingInfo && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs">
                    <span>
                      Pairing code:{' '}
                      <strong className="ml-1 font-mono text-sm tracking-widest text-emerald-300">
                        {pairingInfo.code}
                      </strong>
                    </span>
                    <span className="text-[11px] text-[var(--muted)]">
                      Expires {new Date(pairingInfo.expiresAt).toLocaleTimeString()}
                    </span>
                  </div>
                )}

                <div className="divide-y divide-[var(--border)]">
                  {satellites.length === 0 ? (
                    <p className="py-2 text-xs text-[var(--muted)]">No satellites paired yet.</p>
                  ) : (
                    satellites.map((sat) => (
                      <div key={sat.id} className="group flex items-center justify-between gap-3 py-2.5 text-sm">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-block h-1.5 w-1.5 rounded-full ${
                                sat.online ? 'bg-emerald-400' : 'bg-[var(--muted)]/50'
                              }`}
                            />
                            <span className="truncate font-medium text-[var(--text)]">{sat.name}</span>
                          </div>
                          <div className="truncate text-[11px] text-[var(--muted)]">
                            {sat.online ? 'Online' : sat.status === 'revoked' ? 'Revoked' : 'Offline'} ·{' '}
                            {sat.enabledPipelineIds ? `${sat.enabledPipelineIds.length} pipelines` : 'All enabled'}
                          </div>
                        </div>
                        {canConfigure && (
                          <Popover>
                            <PopoverTrigger asChild>
                              <button
                                type="button"
                                aria-label={`Actions for ${sat.name}`}
                                className="flex size-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] opacity-0 transition-opacity group-hover:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5 hover:text-[var(--text)]"
                                style={{ background: 'transparent', border: 'none' }}
                              >
                                <MoreHorizontal size={15} />
                              </button>
                            </PopoverTrigger>
                            <PopoverPortal>
                              <PopoverContent align="end" className="session-action-menu z-[200]">
                                {sat.status === 'paired' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void revokeSatelliteApi(sat.id)
                                        .then((res) =>
                                          setSatellites((prev) =>
                                            prev.map((x) => (x.id === res.satellite.id ? res.satellite : x)),
                                          ),
                                        )
                                        .catch((e) => setNotice(e.message))
                                    }
                                  >
                                    Revoke
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="session-action-delete"
                                  onClick={() =>
                                    void deleteSatelliteApi(sat.id)
                                      .then(() => setSatellites((prev) => prev.filter((x) => x.id !== sat.id)))
                                      .catch((e) => setNotice(e.message))
                                  }
                                >
                                  Delete
                                </button>
                              </PopoverContent>
                            </PopoverPortal>
                          </Popover>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
