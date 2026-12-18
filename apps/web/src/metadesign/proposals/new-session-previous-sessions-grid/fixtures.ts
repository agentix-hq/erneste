export type MockSessionStatus = 'running' | 'waiting' | 'idle' | 'completed';

export interface MockAgent {
  id: string;
  name: string;
  description: string;
  hatColor: string;
  hatGlyph: string;
}

export interface MockPreviousSession {
  id: string;
  agentProfileId: string;
  title: string;
  lastSnippet: string;
  status: MockSessionStatus;
  harness: string;
  model: string;
  updatedAgo: string;
  messageCount: number;
  archived?: boolean;
  pinned?: boolean;
  timeGroup?: 'today' | 'earlier';
  projectName?: string;
  attachmentName?: string;
  automationName?: string;
}

export const MOCK_AGENTS: MockAgent[] = [
  {
    id: 'agent-erneste',
    name: 'Erneste',
    description: 'General-purpose engineering & homelab coordinator with full tool access.',
    hatColor: '#6366f1',
    hatGlyph: 'sparkles',
  },
  {
    id: 'agent-ops',
    name: 'Homelab Ops',
    description: 'Docker Compose, Caddy reverse proxy, and container health diagnostics.',
    hatColor: '#10b981',
    hatGlyph: 'terminal',
  },
  {
    id: 'agent-design',
    name: 'UI Craft',
    description: 'Frontend architecture, React components, and /metadesign proposals.',
    hatColor: '#f59e0b',
    hatGlyph: 'palette',
  },
  {
    id: 'agent-fresh',
    name: 'Research Scout',
    description: 'Read-only codebase exploration and technical literature synthesis.',
    hatColor: '#06b6d4',
    hatGlyph: 'compass',
  },
];

export const MOCK_PREVIOUS_SESSIONS: MockPreviousSession[] = [
  {
    id: 'sess-1',
    agentProfileId: 'agent-erneste',
    title: 'Fix sandbox network startup race condition',
    lastSnippet: 'Verified docker network create is idempotent on runtime boot and added regression test.',
    status: 'completed',
    harness: 'claude-code',
    model: 'claude-sonnet-4-6',
    updatedAgo: '14m ago',
    messageCount: 18,
    pinned: true,
    timeGroup: 'today',
    projectName: 'erneste-core',
    attachmentName: 'docker-compose.yml',
  },
  {
    id: 'sess-2',
    agentProfileId: 'agent-erneste',
    title: 'Wire per-agent Tool Policy context tier',
    lastSnippet: 'Waiting for approval to run bun test across packages/core and apps/server.',
    status: 'waiting',
    harness: 'codex',
    model: 'gpt-5.4',
    updatedAgo: '42m ago',
    messageCount: 11,
    timeGroup: 'today',
    projectName: 'tool-policies',
  },
  {
    id: 'sess-3',
    agentProfileId: 'agent-erneste',
    title: 'Audit MCP gateway fail-closed timeout handling',
    lastSnippet: 'Running integration suite against mock approval gate...',
    status: 'running',
    harness: 'claude-code',
    model: 'claude-opus-4-6',
    updatedAgo: '2h ago',
    messageCount: 24,
    timeGroup: 'today',
    automationName: 'Nightly MCP audit',
  },
  {
    id: 'sess-4',
    agentProfileId: 'agent-erneste',
    title: 'Server-side TTS playback & voice picker modal',
    lastSnippet: 'Merged PR #63 after verifying /api/voice/speak streaming headers.',
    status: 'idle',
    harness: 'gemini',
    model: 'gemini-2.5-pro',
    updatedAgo: 'Yesterday',
    messageCount: 31,
    timeGroup: 'earlier',
    attachmentName: 'voice-picker.png',
  },
  {
    id: 'sess-5',
    agentProfileId: 'agent-erneste',
    title: 'Refactor SessionFiltersBar preset pill rail',
    lastSnippet: 'Cleaned up scroll overflow fade masks and keyboard navigation.',
    status: 'completed',
    harness: 'claude-code',
    model: 'claude-sonnet-4-6',
    updatedAgo: '2d ago',
    messageCount: 9,
    timeGroup: 'earlier',
    projectName: 'web-ui',
  },
  {
    id: 'sess-6',
    agentProfileId: 'agent-erneste',
    title: 'Investigate Parakeet dictation latency spikes',
    lastSnippet: 'Captured websocket chunk timings; bottleneck is cold model load on first utterance.',
    status: 'idle',
    harness: 'codex',
    model: 'gpt-5.4',
    updatedAgo: '4d ago',
    messageCount: 15,
  },
  {
    id: 'sess-7',
    agentProfileId: 'agent-erneste',
    title: 'Archive old Q1 deployment notes',
    lastSnippet: 'Moved 4 stale plans to plans/archive/ and updated ARCHITECTURE.md.',
    status: 'completed',
    harness: 'claude-code',
    model: 'claude-sonnet-4-6',
    updatedAgo: '1w ago',
    messageCount: 6,
    archived: true,
  },
  {
    id: 'sess-8',
    agentProfileId: 'agent-ops',
    title: 'Caddy TLS renewal check for homelab wildcard',
    lastSnippet: 'All 12 internal routes renewed cleanly via Cloudflare DNS-01 challenge.',
    status: 'completed',
    harness: 'claude-code',
    model: 'claude-sonnet-4-6',
    updatedAgo: '1h ago',
    messageCount: 8,
    pinned: true,
    timeGroup: 'today',
    projectName: 'homelab',
    automationName: 'TLS renewal check',
  },
  {
    id: 'sess-9',
    agentProfileId: 'agent-ops',
    title: 'Trim dangling Docker buildx cache on nas-01',
    lastSnippet: 'Reclaimed 18.4 GB from unused build layers without touching active volumes.',
    status: 'idle',
    harness: 'codex',
    model: 'gpt-5.4',
    updatedAgo: '3d ago',
    messageCount: 12,
  },
  {
    id: 'sess-10',
    agentProfileId: 'agent-ops',
    title: 'Prometheus scrape config for MCP daemon',
    lastSnippet: 'Added /metrics endpoint scrape job with 15s interval.',
    status: 'completed',
    harness: 'claude-code',
    model: 'claude-sonnet-4-6',
    updatedAgo: '5d ago',
    messageCount: 7,
  },
  {
    id: 'sess-11',
    agentProfileId: 'agent-design',
    title: 'EditedFilesGrid metadesign proposal',
    lastSnippet: 'Option B pill strip selected; shipped to ChatWorkspace.',
    status: 'completed',
    harness: 'claude-code',
    model: 'claude-sonnet-4-6',
    updatedAgo: '3h ago',
    messageCount: 14,
    timeGroup: 'today',
    projectName: 'metadesign',
    attachmentName: 'grid-mockup.png',
  },
  {
    id: 'sess-12',
    agentProfileId: 'agent-design',
    title: 'Tighten ComposerPicker popover spacing',
    lastSnippet: 'Aligned thinking level pills with model list rows.',
    status: 'idle',
    harness: 'gemini',
    model: 'gemini-2.5-pro',
    updatedAgo: '2d ago',
    messageCount: 10,
  },
];
