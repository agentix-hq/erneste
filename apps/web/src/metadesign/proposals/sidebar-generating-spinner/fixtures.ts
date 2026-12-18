export type SidebarStatus = 'idle' | 'waiting' | 'streaming' | 'error' | 'done';

export interface SidebarSessionFixture {
  id: string;
  title: string;
  status: SidebarStatus;
  archived?: boolean;
}

export const SIDEBAR_SESSION_FIXTURES: SidebarSessionFixture[] = [
  {
    id: 'sess-streaming-active',
    title: 'Refactor MCP gateway egress allowlist',
    status: 'streaming',
  },
  {
    id: 'sess-streaming-bg',
    title: 'Add streaming retry backoff for Claude Code harness',
    status: 'streaming',
  },
  {
    id: 'sess-waiting',
    title: 'Migrate session filter presets to SQLite',
    status: 'waiting',
  },
  {
    id: 'sess-done',
    title: 'Fix sidebar resize handle jitter on narrow viewports',
    status: 'done',
  },
  {
    id: 'sess-error',
    title: 'Verify Docker sandbox socket permissions',
    status: 'error',
  },
  {
    id: 'sess-idle',
    title: 'Draft release notes for v0.4.2',
    status: 'idle',
  },
  {
    id: 'sess-archived',
    title: 'Initial prototype for tool approval cards',
    status: 'idle',
    archived: true,
  },
];

export const DEFAULT_SELECTED_SESSION_ID = 'sess-streaming-active';

export function statusTitle(status: SidebarStatus): string {
  if (status === 'waiting') return 'Waiting for tool approval';
  if (status === 'streaming') return 'Generating...';
  if (status === 'error') return 'Failed';
  if (status === 'done') return 'Done';
  return 'Idle';
}
