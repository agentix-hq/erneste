import { useState } from 'react';
import { AssistantMessage } from '../../components/AssistantMessage';
import type { Message, RunUsageRecord } from '../../lib/api';

const SAMPLE_AGENT = {
  name: 'Erneste Architect',
  hatColor: '#d9622b',
  hatGlyph: 'code',
};

const SAMPLE_TOOL_CALLS = JSON.stringify([
  {
    toolCallId: 'tc_1',
    toolName: 'workspace_file',
    status: 'completed',
    rawInput: {
      operationType: 'edit',
      path: 'docs/architecture.md',
      oldText: 'Containers mount /workspace via docker run.',
      newText: 'Containers never mount session workspaces.',
    },
    rawOutput: { path: 'docs/architecture.md', versionNumber: 3, addedLines: 4, removedLines: 2 },
  },
  {
    toolCallId: 'tc_2',
    toolName: 'workspace_file',
    status: 'completed',
    rawInput: {
      operationType: 'new',
      path: 'src/workspace-file-tool.ts',
    },
    rawOutput: { path: 'src/workspace-file-tool.ts', versionNumber: 1, addedLines: 21, removedLines: 0 },
  },
]);

const SAMPLE_USAGE: RunUsageRecord = {
  id: 'usage_1',
  sessionId: 'sess_demo',
  messageId: 'msg_1',
  harness: 'claude',
  model: 'claude-sonnet-4-5',
  inputTokens: 14_200,
  outputTokens: 640,
  cacheReadTokens: 8_400,
  cacheWriteTokens: 0,
  rawUsageJson: '{}',
  createdAt: new Date().toISOString(),
};

const STATES: Record<
  string,
  {
    message: Message;
    busy?: boolean;
    sending?: boolean;
    routing?: boolean;
    usage?: RunUsageRecord;
    duration?: number;
  }
> = {
  standard: {
    message: {
      id: 'msg_std',
      sessionId: 'sess_demo',
      role: 'assistant',
      content:
        'I updated `docs/architecture.md` to remove Docker `/workspace` bind-mounts, created `src/workspace-file-tool.ts`, and removed the deprecated mount notes.',
      thinkingText:
        'Checked workspace isolation invariants in ARCHITECTURE.md and aligned MCP session identity with chat_sessions.id.',
      toolCallsJson: SAMPLE_TOOL_CALLS,
      createdAt: new Date(Date.now() - 120_000).toISOString(),
    },
    duration: 4,
    usage: SAMPLE_USAGE,
  },
  streaming: {
    message: {
      id: 'msg_stream',
      sessionId: 'sess_demo',
      role: 'assistant',
      content: 'Updating the workspace file handler to compute compact 3-line-context diff hunks...',
      thinkingText: 'Inspecting WorkspaceManager path containment rules...',
      toolCallsJson: JSON.stringify([
        {
          toolCallId: 'tc_live',
          toolName: 'workspace_file',
          status: 'running',
          rawInput: { operationType: 'read', path: 'packages/sandbox/src/workspace-manager.ts' },
        },
      ]),
      createdAt: new Date().toISOString(),
    },
    busy: true,
    sending: true,
  },
  waiting: {
    message: {
      id: 'msg_wait',
      sessionId: 'sess_demo',
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
    },
    busy: true,
    sending: false,
  },
  routing: {
    message: {
      id: 'msg_route',
      sessionId: 'sess_demo',
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
    },
    busy: true,
    routing: true,
  },
};

export function AssistantMessageShowcase() {
  const [stateKey, setStateKey] = useState<keyof typeof STATES>('standard');
  const current = STATES[stateKey];

  return (
    <div className="space-y-6">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-5">
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
          AssistantMessage
        </h1>
        <p className="text-xs text-[var(--muted)]">
          Actual agent message component rendered in session view (`ChatWorkspace`), including HatIcon header, collapsible `WorkProcessBlock`, Markdown `AssistantSpeech`, and action bar.
        </p>
      </header>

      <div className="flex flex-wrap gap-1.5">
        {Object.keys(STATES).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setStateKey(key)}
            className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
              stateKey === key
                ? 'border-[var(--accent)] bg-[var(--card)] font-medium text-[var(--text)]'
                : 'border-[var(--border)] bg-[var(--side)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {key}
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-6">
        <div className="mx-auto max-w-[760px]">
          <AssistantMessage
            key={stateKey}
            message={current.message}
            agent={SAMPLE_AGENT}
            isLastMessage
            isLastAssistant
            busy={current.busy}
            sending={current.sending}
            routingState={
              current.routing
                ? { phase: 'routing', routerName: 'Auto Router' }
                : undefined
            }
            durationSeconds={current.duration}
            runUsage={current.usage}
            onRegenerate={() => {}}
            onFork={() => {}}
          />
        </div>
      </div>
    </div>
  );
}
