import { Sparkles, Terminal } from 'lucide-react';
import { Badge } from './ui/badge';
import type { UnifiedPickerItem } from '../lib/command-picker';

export {
  DEFAULT_SLASH_COMMANDS,
  applyPickerSelection,
  detectTrigger,
  extractInvokedSkillSlugs,
  filterUnifiedItems,
  type SlashCommandItem,
  type TriggerMatch,
  type UnifiedPickerItem,
} from '../lib/command-picker';

export interface UnifiedCommandPopoverProps {
  open: boolean;
  trigger: '/' | '$' | null;
  items: UnifiedPickerItem[];
  activeIndex: number;
  onSelect: (item: UnifiedPickerItem) => void;
  onActiveIndexChange?: (index: number) => void;
}

export function UnifiedCommandPopover({
  open,
  trigger,
  items,
  activeIndex,
  onSelect,
  onActiveIndexChange,
}: UnifiedCommandPopoverProps) {
  if (!open || !trigger) return null;

  return (
    <div
      role="listbox"
      aria-label={trigger === '/' ? 'Slash commands' : 'Assigned skills'}
      className="absolute right-0 bottom-full left-0 z-50 mb-2 max-h-64 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--card)] p-1 shadow-lg"
    >
      {items.length === 0 ? (
        <div className="px-3 py-2 text-xs text-[var(--muted-foreground)]">
          {trigger === '/'
            ? 'No matching commands.'
            : 'No matching skills assigned to this agent.'}
        </div>
      ) : (
        items.map((item, idx) => {
          const isActive = idx === activeIndex;
          const isCommand = item.kind === 'command';
          return (
            <button
              key={`${item.kind}-${item.id}`}
              type="button"
              role="option"
              aria-selected={isActive}
              onMouseEnter={() => onActiveIndexChange?.(idx)}
              onMouseDown={(e) => {
                // Prevent textarea blur before selection completes
                e.preventDefault();
                onSelect(item);
              }}
              className={`flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                isActive
                  ? 'bg-[var(--side)] text-[var(--text)]'
                  : 'text-[var(--text)] hover:bg-[var(--side)]'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex size-6 shrink-0 items-center justify-center rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--muted-foreground)]">
                  {isCommand ? <Terminal size={13} /> : <Sparkles size={13} />}
                </span>
                <div className="min-w-0">
                  <div className="truncate font-mono font-medium text-[var(--text)]">
                    {item.label}
                  </div>
                  {item.description && (
                    <div className="truncate text-[11px] text-[var(--muted-foreground)]">
                      {item.description}
                    </div>
                  )}
                </div>
              </div>
              <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                {isCommand ? 'Command' : 'Skill'}
              </Badge>
            </button>
          );
        })
      )}
    </div>
  );
}
