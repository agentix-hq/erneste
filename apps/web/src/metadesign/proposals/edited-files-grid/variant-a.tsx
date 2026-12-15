import { useState } from 'react';
import { FileCode2, FileMinus2, FilePlus2 } from 'lucide-react';
import { AssistantMessage } from '../../../components/AssistantMessage';
import {
  ASSISTANT_AGENT_FIXTURE,
  ASSISTANT_MESSAGE_FIXTURE,
  ASSISTANT_USAGE_FIXTURE,
  EDITED_FILES_FIXTURE,
  type FileOp,
} from './fixtures';

function opMeta(op: FileOp) {
  if (op === 'new') return { label: 'Created', colorClass: 'text-emerald-400', Icon: FilePlus2 };
  if (op === 'delete') return { label: 'Deleted', colorClass: 'text-rose-400', Icon: FileMinus2 };
  return { label: 'Edited', colorClass: 'text-amber-400', Icon: FileCode2 };
}

/**
 * Option A (Preferred): Compact 2-column file card grid directly below the assistant response.
 */
export function EditedFilesGridVariantA() {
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

      <div className="space-y-2">
        <div className="flex items-center justify-between px-0.5 text-[11px] font-medium text-[var(--muted)]">
          <span>Edited files ({EDITED_FILES_FIXTURE.length})</span>
          {selectedPath && (
            <span className="font-mono text-[10px]">
              Opens tab: {selectedPath}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {EDITED_FILES_FIXTURE.map((file) => {
            const { label, colorClass, Icon } = opMeta(file.operation);
            const isSelected = selectedPath === file.path;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors ${
                  isSelected
                    ? 'border-[var(--accent)] bg-[var(--card)]'
                    : 'border-[var(--border)] bg-[var(--side)] hover:border-[var(--text)]/25 hover:bg-[var(--card)]'
                }`}
              >
                <Icon size={14} className={`mt-0.5 shrink-0 ${colorClass}`} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-xs font-medium text-[var(--text)]">
                    {file.name}
                  </div>
                  <div className="truncate font-mono text-[10px] text-[var(--muted)]">
                    {file.dir}
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 text-[10px]">
                    <span className={colorClass}>{label}</span>
                    <span className="font-mono text-emerald-400">+{file.addedLines}</span>
                    <span className="font-mono text-rose-400">-{file.removedLines}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
