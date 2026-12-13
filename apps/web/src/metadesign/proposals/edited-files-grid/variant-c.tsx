import { useState } from 'react';
import { ChevronRight, FileText } from 'lucide-react';
import { AssistantMessage } from '../../../components/AssistantMessage';
import {
  ASSISTANT_AGENT_FIXTURE,
  ASSISTANT_MESSAGE_FIXTURE,
  ASSISTANT_USAGE_FIXTURE,
  EDITED_FILES_FIXTURE,
} from './fixtures';

/**
 * Option C: Structured single-column mini-table below the assistant response.
 */
export function EditedFilesGridVariantC() {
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

      <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--side)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-1.5 text-[11px] font-medium text-[var(--muted)]">
          <span>Edited files</span>
          <span className="font-mono text-[10px]">{EDITED_FILES_FIXTURE.length} files</span>
        </div>
        <div className="divide-y divide-[var(--border)]">
          {EDITED_FILES_FIXTURE.map((file) => {
            const isSelected = file.path === selectedPath;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition-colors ${
                  isSelected ? 'bg-[var(--card)]' : 'hover:bg-[var(--card)]/60'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <FileText size={13} className="shrink-0 text-[var(--muted)]" />
                  <span className="truncate font-mono text-[11px] text-[var(--text)]">
                    {file.path}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2.5 text-[10px]">
                  <span className="uppercase tracking-wide text-[var(--muted)]">
                    {file.operation === 'new'
                      ? 'created'
                      : file.operation === 'delete'
                        ? 'deleted'
                        : 'edited'}
                  </span>
                  <span className="font-mono text-emerald-400">+{file.addedLines}</span>
                  <span className="font-mono text-rose-400">-{file.removedLines}</span>
                  <ChevronRight size={12} className="text-[var(--muted)]" />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
