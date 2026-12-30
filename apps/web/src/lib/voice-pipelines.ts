import { voiceRequest } from './voice';

export type VoicePermissionScope = 'read_only_ask' | 'read_only_deny' | 'inherit';
export type PipelineNodeKind = 'wake_word' | 'stt' | 'static_commands' | 'target' | 'tts';

export interface VoiceAgentOverride {
  toolPolicyId?: string | null;
  permissionScope?: VoicePermissionScope | null;
  harness?: string | null;
  model?: string | null;
  contextTier?: 'compact' | 'standard' | 'full' | null;
  instructionsAppend?: string | null;
}

export type VoicePipelineTarget =
  | {
      kind: 'agent';
      agentProfileId: string;
      override?: VoiceAgentOverride;
    }
  | {
      kind: 'router';
      routerId: string;
      presetId?: string | null;
      agentOverrides?: Record<string, VoiceAgentOverride>;
    };

export interface VoicePipeline {
  id: string;
  name: string;
  enabled: boolean;
  isDefault: boolean;
  wakeWordIds: string[];
  wakeThresholdOverride: number | null;
  sttProviderId: string | null;
  ttsProviderId: string | null;
  ttsVoice: string | null;
  staticCommandSetIds: string[];
  staticCommandSetProps?: Record<string, Record<string, string>>;
  useDecisionClassifier: boolean;
  targetKind: 'agent' | 'router';
  target: VoicePipelineTarget;
  permissionScope: VoicePermissionScope;
  sensitiveTools: string[];
  instructionsAppend: string | null;
  sessionIdleTimeoutMs: number;
  approvalTimeoutMs: number;
  vadSilenceMs: number;
  maxCaptureMs: number;
  createdAt: string;
  updatedAt: string;
}

export interface WakeWordModel {
  id: string;
  name: string;
  slug: string;
  sha256: string;
  sizeBytes: number;
  defaultThreshold: number;
  engine: string;
  isDefault?: boolean;
  downloaded?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BaseModelStatus {
  kind: 'melspectrogram' | 'embedding_model';
  file: string;
  status: 'ready' | 'missing';
  sha256: string | null;
  sizeBytes: number;
}

export interface StaticCommandRule {
  id: string;
  setId: string;
  description: string;
  pattern: string;
  displayPattern: string;
  examples?: string[];
  slots: string[];
  tool: string;
  argsTemplate: Record<string, string>;
  responseTemplate: string;
  access: 'read' | 'write' | 'destructive';
  pluginId?: string;
  pipelineId?: string;
}

export interface StaticCommandSetProperty {
  name: string;
  label: string;
  placeholder?: string;
}

export interface StaticCommandSet {
  id: string;
  label: string;
  file: string;
  source: 'builtin' | 'file' | 'plugin';
  defaultProperties?: StaticCommandSetProperty[];
  rules: StaticCommandRule[];
}

export interface StaticCommandMatchResult {
  rule: StaticCommandRule;
  slots: Record<string, string>;
  renderedArgs: Record<string, string>;
  renderedReply: string;
}

export interface VoiceSatellite {
  id: string;
  name: string;
  status: 'pending' | 'paired' | 'revoked';
  online: boolean;
  enabledPipelineIds: string[] | null;
  capabilities: Record<string, unknown>;
  lastSeenAt: string | null;
  pairingExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentSummary {
  id: string;
  name: string;
  defaultModel: string;
  defaultHarness: string;
}

export interface RouterSummary {
  id: string;
  name: string;
  whitelistAgentIds: string[];
  blacklistAgentIds: string[];
  fallbackAgentId: string | null;
  enabled: boolean;
}

export interface RouterPresetSummary {
  id: string;
  routerId: string;
  name: string;
  policy: string;
}

export interface ToolPolicySummary {
  id: string;
  name: string;
  isDefault: boolean;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function shortSha(sha: string | null | undefined): string {
  if (!sha) return '—';
  if (sha.length <= 12) return sha;
  return `${sha.slice(0, 6)}…${sha.slice(-4)}`;
}

export function scopeLabel(scope: VoicePermissionScope): string {
  if (scope === 'read_only_ask') return 'Read-only + Ask';
  if (scope === 'read_only_deny') return 'Strict read-only';
  return 'Inherit policy';
}

export function listPipelines() {
  return voiceRequest<{ pipelines: VoicePipeline[] }>('pipelines');
}

export function createPipeline(payload: Partial<VoicePipeline> & { name: string; target: VoicePipelineTarget }) {
  return voiceRequest<{ pipeline: VoicePipeline }>('pipelines', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function updatePipelineApi(id: string, patch: Partial<VoicePipeline>) {
  return voiceRequest<{ pipeline: VoicePipeline }>(`pipelines/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export function deletePipelineApi(id: string) {
  return voiceRequest<{ deleted: boolean }>(`pipelines/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function listWakeWords() {
  return voiceRequest<{ models: WakeWordModel[]; baseModels: BaseModelStatus[] }>('wake-words');
}

export async function uploadWakeWord(file: File, name?: string, defaultThreshold?: number) {
  const form = new FormData();
  form.append('file', file);
  if (name) form.append('name', name);
  if (defaultThreshold !== undefined) form.append('defaultThreshold', String(defaultThreshold));
  const res = await fetch('/api/voice/wake-words', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Erneste-Voice': '1' },
    body: form,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to upload wake word model');
  return data as { model: WakeWordModel };
}

export async function uploadBaseModel(kind: 'melspectrogram' | 'embedding_model', file: File) {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`/api/voice/wake-words/base/${kind}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'X-Erneste-Voice': '1' },
    body: form,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to upload base model');
  return data as { baseModels: BaseModelStatus[] };
}

export function deleteWakeWordApi(id: string) {
  return voiceRequest<{ deleted: boolean }>(`wake-words/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function downloadDefaultWakeWords() {
  return voiceRequest<{
    models: WakeWordModel[];
    baseModels: BaseModelStatus[];
    downloadedCount: number;
    errors: Array<{ id: string; error: string }>;
  }>('wake-words/defaults/download', {
    method: 'POST',
  });
}

export function listStaticCommands() {
  return voiceRequest<{ sets: StaticCommandSet[]; diagnostics: Array<{ file: string; error: string }> }>('commands');
}

export function reloadStaticCommands() {
  return voiceRequest<{ sets: StaticCommandSet[]; diagnostics: Array<{ file: string; error: string }> }>('commands/reload', {
    method: 'POST',
  });
}

export function matchStaticCommandApi(transcript: string, setIds?: string[]) {
  return voiceRequest<{ matched: boolean; result: StaticCommandMatchResult | null }>('commands/match', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transcript, setIds }),
  });
}

export function listSatellites() {
  return voiceRequest<{ satellites: VoiceSatellite[] }>('satellites');
}

export function createSatellitePairing(name: string) {
  return voiceRequest<{ satellite: VoiceSatellite; pairingCode: string; expiresAt: string }>('satellites/pairing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}

export function revokeSatelliteApi(id: string) {
  return voiceRequest<{ satellite: VoiceSatellite }>(`satellites/${encodeURIComponent(id)}/revoke`, {
    method: 'POST',
  });
}

export function deleteSatelliteApi(id: string) {
  return voiceRequest<{ deleted: boolean }>(`satellites/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function fetchAgents(): Promise<AgentSummary[]> {
  try {
    const res = await fetch('/api/agents', { credentials: 'same-origin' });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.agents) ? data.agents : [];
  } catch {
    return [];
  }
}

export async function fetchRouters(): Promise<RouterSummary[]> {
  try {
    const res = await fetch('/api/routers', { credentials: 'same-origin' });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.routers) ? data.routers : [];
  } catch {
    return [];
  }
}

export async function fetchRouterPresets(routerId: string): Promise<RouterPresetSummary[]> {
  try {
    const res = await fetch(`/api/routers/${encodeURIComponent(routerId)}/presets`, { credentials: 'same-origin' });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.presets) ? data.presets : [];
  } catch {
    return [];
  }
}

export async function fetchAgentToolPolicies(agentId: string): Promise<ToolPolicySummary[]> {
  try {
    const res = await fetch(`/api/agents/${encodeURIComponent(agentId)}/tool-policies`, { credentials: 'same-origin' });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.policies) ? data.policies : [];
  } catch {
    return [];
  }
}

export interface PipelineTestResult {
  pipelineId: string;
  transcript: string;
  stage: 'static_command' | 'target';
  matchedCommand: StaticCommandMatchResult | null;
  resolvedAgentId: string | null;
  agentName: string | null;
  effectiveHarness: string | null;
  effectiveModel: string | null;
  effectiveScope: VoicePermissionScope | null;
  effectiveContextTier: string | null;
  presetPolicy: string | null;
  replyText: string | null;
}

export async function testPipelineApi(id: string, transcript: string): Promise<PipelineTestResult> {
  const res = await fetch(`/api/voice/pipelines/${encodeURIComponent(id)}/test`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ transcript }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Test failed (${res.status})`);
  }
  return data as PipelineTestResult;
}
