import type { Message, RunUsageRecord } from '../../../lib/api';

export type FileOp = 'new' | 'edit' | 'delete';

export interface DiffLine {
  type: 'context' | 'add' | 'remove';
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export interface FileVersionFixture {
  version: number;
  operation: FileOp;
  addedLines: number;
  removedLines: number;
  timestamp: string;
  summary: string;
  hunks: DiffHunk[];
  content: string | null;
}

export interface EditedFileFixture {
  path: string;
  name: string;
  dir: string;
  operation: FileOp;
  addedLines: number;
  removedLines: number;
  latestVersion: number;
  versions: FileVersionFixture[];
}

export const ASSISTANT_MESSAGE_PREVIEW =
  'I updated the workspace architecture doc to remove Docker volume mounts, added the session-scoped `workspace_file` MCP tool handler, and removed the deprecated mount note.';

export const ASSISTANT_AGENT_FIXTURE = {
  name: 'Erneste Architect',
  hatColor: '#d9622b',
  hatGlyph: 'code',
};

export const ASSISTANT_MESSAGE_FIXTURE: Message = {
  id: 'msg_edited_files_demo',
  sessionId: 'sess_demo',
  role: 'assistant',
  content: ASSISTANT_MESSAGE_PREVIEW,
  thinkingText: 'Replaced container /workspace mounts with session-scoped workspace_file MCP calls.',
  toolCallsJson: JSON.stringify([
    {
      toolCallId: 'tc_demo_1',
      toolName: 'workspace_file',
      status: 'completed',
      rawInput: { operationType: 'edit', path: 'docs/architecture.md' },
      rawOutput: { path: 'docs/architecture.md', versionNumber: 3 },
    },
    {
      toolCallId: 'tc_demo_2',
      toolName: 'workspace_file',
      status: 'completed',
      rawInput: { operationType: 'new', path: 'src/workspace-file-tool.ts' },
      rawOutput: { path: 'src/workspace-file-tool.ts', versionNumber: 2 },
    },
    {
      toolCallId: 'tc_demo_3',
      toolName: 'workspace_file',
      status: 'completed',
      rawInput: { operationType: 'delete', path: 'notes/deprecated-mount.md' },
      rawOutput: { path: 'notes/deprecated-mount.md', versionNumber: 2 },
    },
  ]),
  createdAt: new Date(Date.now() - 120_000).toISOString(),
};

export const ASSISTANT_USAGE_FIXTURE: RunUsageRecord = {
  id: 'usage_demo',
  sessionId: 'sess_demo',
  messageId: 'msg_edited_files_demo',
  harness: 'claude',
  model: 'claude-sonnet-4-5',
  inputTokens: 12_400,
  outputTokens: 480,
  cacheReadTokens: 6_200,
  cacheWriteTokens: 0,
  rawUsageJson: '{}',
  createdAt: new Date(Date.now() - 120_000).toISOString(),
};

export const EDITED_FILES_FIXTURE: EditedFileFixture[] = [
  {
    path: 'docs/architecture.md',
    name: 'architecture.md',
    dir: 'docs/',
    operation: 'edit',
    addedLines: 14,
    removedLines: 4,
    latestVersion: 3,
    versions: [
      {
        version: 3,
        operation: 'edit',
        addedLines: 6,
        removedLines: 2,
        timestamp: '2m ago',
        summary: 'Documented session-scoped MCP tokens and compact diff hunks',
        hunks: [
          {
            header: '@@ -12,6 +12,10 @@',
            lines: [
              { type: 'context', oldLine: 12, newLine: 12, text: '## Workspace Access' },
              { type: 'remove', oldLine: 13, text: 'Containers mount /workspace via docker run.' },
              { type: 'remove', oldLine: 14, text: 'MCP tokens are scoped per Agent Profile.' },
              { type: 'add', newLine: 13, text: 'Containers never mount session workspaces.' },
              { type: 'add', newLine: 14, text: 'All harnesses call the top-level `workspace_file` MCP tool.' },
              { type: 'add', newLine: 15, text: 'MCP tokens are scoped per chat session (`chat_sessions.id`).' },
              { type: 'add', newLine: 16, text: 'Every mutation stores 3-line-context diff hunks in SQLite.' },
              { type: 'context', oldLine: 15, newLine: 17, text: '' },
              { type: 'context', oldLine: 16, newLine: 18, text: '## Security Boundaries' },
            ],
          },
        ],
        content: `# Erneste Architecture

## Overview
Erneste is a unified, harness-agnostic meta-harness and MCP Gateway.

## Sandboxes
Each harness runs inside an isolated Docker container with:
- Read-only Identity Layer at \`/agents/<agentId>:ro\`
- Persistent auth volume at \`/home/agent\`
- Allowlist egress proxy for model APIs and Erneste MCP

## Workspace Access
Containers never mount session workspaces.
All harnesses call the top-level \`workspace_file\` MCP tool.
MCP tokens are scoped per chat session (\`chat_sessions.id\`).
Every mutation stores 3-line-context diff hunks in SQLite.

## Security Boundaries
1. Path containment enforced by \`WorkspaceManager\`.
2. Per-profile Permission Layer rules can override defaults.`,
      },
      {
        version: 2,
        operation: 'edit',
        addedLines: 8,
        removedLines: 2,
        timestamp: '9m ago',
        summary: 'Added Sandboxes section clarifying read-only Identity Layer',
        hunks: [
          {
            header: '@@ -4,5 +4,11 @@',
            lines: [
              { type: 'context', oldLine: 4, newLine: 4, text: 'Erneste is a unified, harness-agnostic meta-harness and MCP Gateway.' },
              { type: 'context', oldLine: 5, newLine: 5, text: '' },
              { type: 'remove', oldLine: 6, text: '## Runtime' },
              { type: 'remove', oldLine: 7, text: 'Harnesses run in Docker.' },
              { type: 'add', newLine: 6, text: '## Sandboxes' },
              { type: 'add', newLine: 7, text: 'Each harness runs inside an isolated Docker container with:' },
              { type: 'add', newLine: 8, text: '- Read-only Identity Layer at `/agents/<agentId>:ro`' },
              { type: 'add', newLine: 9, text: '- Persistent auth volume at `/home/agent`' },
              { type: 'add', newLine: 10, text: '- Allowlist egress proxy for model APIs and Erneste MCP' },
              { type: 'context', oldLine: 8, newLine: 11, text: '' },
            ],
          },
        ],
        content: `# Erneste Architecture

## Overview
Erneste is a unified, harness-agnostic meta-harness and MCP Gateway.

## Sandboxes
Each harness runs inside an isolated Docker container with:
- Read-only Identity Layer at \`/agents/<agentId>:ro\`
- Persistent auth volume at \`/home/agent\`
- Allowlist egress proxy for model APIs and Erneste MCP

## Workspace Access
Containers mount /workspace via docker run.
MCP tokens are scoped per Agent Profile.

## Security Boundaries
1. Path containment enforced by \`WorkspaceManager\`.
2. Per-profile Permission Layer rules can override defaults.`,
      },
      {
        version: 1,
        operation: 'new',
        addedLines: 14,
        removedLines: 0,
        timestamp: '16m ago',
        summary: 'Initial architecture draft',
        hunks: [
          {
            header: '@@ -0,0 +1,14 @@',
            lines: [
              { type: 'add', newLine: 1, text: '# Erneste Architecture' },
              { type: 'add', newLine: 2, text: '' },
              { type: 'add', newLine: 3, text: '## Overview' },
              { type: 'add', newLine: 4, text: 'Erneste is a unified, harness-agnostic meta-harness and MCP Gateway.' },
              { type: 'add', newLine: 5, text: '' },
              { type: 'add', newLine: 6, text: '## Runtime' },
              { type: 'add', newLine: 7, text: 'Harnesses run in Docker.' },
            ],
          },
        ],
        content: `# Erneste Architecture

## Overview
Erneste is a unified, harness-agnostic meta-harness and MCP Gateway.

## Runtime
Harnesses run in Docker.`,
      },
    ],
  },
  {
    path: 'src/workspace-file-tool.ts',
    name: 'workspace-file-tool.ts',
    dir: 'src/',
    operation: 'new',
    addedLines: 26,
    removedLines: 0,
    latestVersion: 2,
    versions: [
      {
        version: 2,
        operation: 'edit',
        addedLines: 6,
        removedLines: 1,
        timestamp: '2m ago',
        summary: 'Added searchFilename and searchFileContents operation types',
        hunks: [
          {
            header: '@@ -1,6 +1,11 @@',
            lines: [
              { type: 'context', oldLine: 1, newLine: 1, text: 'export type WorkspaceFileOp =' },
              { type: 'context', oldLine: 2, newLine: 2, text: "  | 'read'" },
              { type: 'context', oldLine: 3, newLine: 3, text: "  | 'edit'" },
              { type: 'context', oldLine: 4, newLine: 4, text: "  | 'new'" },
              { type: 'remove', oldLine: 5, text: "  | 'delete';" },
              { type: 'add', newLine: 5, text: "  | 'delete'" },
              { type: 'add', newLine: 6, text: "  | 'searchFilename'" },
              { type: 'add', newLine: 7, text: "  | 'searchFileContents';" },
            ],
          },
        ],
        content: `export type WorkspaceFileOp =
  | 'read'
  | 'edit'
  | 'new'
  | 'delete'
  | 'searchFilename'
  | 'searchFileContents';

export interface WorkspaceFileInput {
  operationType: WorkspaceFileOp;
  path?: string;
  content?: string;
  oldText?: string;
  newText?: string;
  replaceAll?: boolean;
  query?: string;
}`,
      },
      {
        version: 1,
        operation: 'new',
        addedLines: 21,
        removedLines: 0,
        timestamp: '5m ago',
        summary: 'Created workspace_file tool types',
        hunks: [
          {
            header: '@@ -0,0 +1,12 @@',
            lines: [
              { type: 'add', newLine: 1, text: 'export type WorkspaceFileOp =' },
              { type: 'add', newLine: 2, text: "  | 'read'" },
              { type: 'add', newLine: 3, text: "  | 'edit'" },
              { type: 'add', newLine: 4, text: "  | 'new'" },
              { type: 'add', newLine: 5, text: "  | 'delete';" },
            ],
          },
        ],
        content: `export type WorkspaceFileOp =
  | 'read'
  | 'edit'
  | 'new'
  | 'delete';`,
      },
    ],
  },
  {
    path: 'notes/deprecated-mount.md',
    name: 'deprecated-mount.md',
    dir: 'notes/',
    operation: 'delete',
    addedLines: 0,
    removedLines: 5,
    latestVersion: 2,
    versions: [
      {
        version: 2,
        operation: 'delete',
        addedLines: 0,
        removedLines: 5,
        timestamp: '2m ago',
        summary: 'Removed obsolete Docker /workspace bind-mount notes',
        hunks: [
          {
            header: '@@ -1,5 +0,0 @@',
            lines: [
              { type: 'remove', oldLine: 1, text: '# Docker /workspace Mount' },
              { type: 'remove', oldLine: 2, text: '' },
              { type: 'remove', oldLine: 3, text: 'Pass workspaceDir to docker run to mount /workspace:rw.' },
              { type: 'remove', oldLine: 4, text: 'Note: requires recreating container on project switch.' },
              { type: 'remove', oldLine: 5, text: 'Deprecated in favor of workspace_file MCP tool.' },
            ],
          },
        ],
        content: null,
      },
      {
        version: 1,
        operation: 'new',
        addedLines: 5,
        removedLines: 0,
        timestamp: '24m ago',
        summary: 'Initial notes on Docker mount',
        hunks: [
          {
            header: '@@ -0,0 +1,5 @@',
            lines: [
              { type: 'add', newLine: 1, text: '# Docker /workspace Mount' },
              { type: 'add', newLine: 2, text: '' },
              { type: 'add', newLine: 3, text: 'Pass workspaceDir to docker run to mount /workspace:rw.' },
              { type: 'add', newLine: 4, text: 'Note: requires recreating container on project switch.' },
              { type: 'add', newLine: 5, text: 'Deprecated in favor of workspace_file MCP tool.' },
            ],
          },
        ],
        content: `# Docker /workspace Mount

Pass workspaceDir to docker run to mount /workspace:rw.
Note: requires recreating container on project switch.
Deprecated in favor of workspace_file MCP tool.`,
      },
    ],
  },
];
