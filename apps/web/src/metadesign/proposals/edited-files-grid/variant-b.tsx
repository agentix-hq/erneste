import { useState } from 'react';
import { AssistantMessage } from '../../../components/AssistantMessage';
import {
  ASSISTANT_AGENT_FIXTURE,
  ASSISTANT_MESSAGE_FIXTURE,
  ASSISTANT_USAGE_FIXTURE,
  EDITED_FILES_FIXTURE,
  type FileOp,
} from './fixtures';

function opDot(op: FileOp) {
  if (op === 'new') return 'bg-emerald-400';
  if (op === 'delete') return 'bg-rose-400';
  return 'bg-amber-400';
}

/**
 * Option B: Minimal-footprint wrapping pill strip below the assistant response.
 */
export function EditedFilesGridVariantB() {
  const [selectedPath, setSelectedPath] = useState<string | null>('docs/architecture.md');

  return (
    <div className="space-y-3">
      <AssistantMessage
        message={ASSISTANT_MESSAGE_FIXTURE}
        agent={ASSISTANT_AGENT_FIXTURE}
        isLastAssistant
        durationSeconds={3}
        runUsage={ASSISTANT_USAGE_FIXTURE}
        onRegenerate={() => {}}
        onFork={() => {}}
      />

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
          <span>Edited files</span>
          {selectedPath && <span className="font-mono normal-case">{selectedPath}</span>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {EDITED_FILES_FIXTURE.map((file) => {
            const active = file.path === selectedPath;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--card)] text-[var(--text)]'
                    : 'border-[var(--border)] bg-[var(--side)] text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${opDot(file.operation)}`} />
                <span className="font-mono">{file.path}</span>
                <span className="font-mono text-[10px] text-emerald-400">+{file.addedLines}</span>
                <span className="font-mono text-[10px] text-rose-400">-{file.removedLines}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
