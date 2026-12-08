import * as React from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { CheckIcon, ChevronDown, XCircle, XIcon } from 'lucide-react';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from './popover';
import { Badge } from './badge';

export interface MultiSelectOption {
  label: string;
  value: string;
  hint?: string;
}

export interface MultiSelectGroup {
  heading: string;
  badge?: string;
  options: MultiSelectOption[];
}

interface MultiSelectProps {
  groups: MultiSelectGroup[];
  value: string[];
  onValueChange: (value: string[]) => void;
  placeholder?: string;
  maxCount?: number;
  className?: string;
}

export function MultiSelect({
  groups,
  value,
  onValueChange,
  placeholder = 'Select options...',
  maxCount = 4,
  className = '',
}: MultiSelectProps) {
  const [open, setOpen] = React.useState(false);

  const optionMap = React.useMemo(() => {
    const map = new Map<string, MultiSelectOption>();
    for (const group of groups) {
      for (const opt of group.options) {
        map.set(opt.value, opt);
      }
    }
    return map;
  }, [groups]);

  const toggleOption = (optionValue: string) => {
    if (value.includes(optionValue)) {
      onValueChange(value.filter((v) => v !== optionValue));
    } else {
      onValueChange([...value, optionValue]);
    }
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onValueChange([]);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          className={
            'flex min-h-10 w-full items-center justify-between rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-left text-xs text-[var(--text)] hover:border-[var(--accent)]/60 ' +
            className
          }
        >
          {value.length > 0 ? (
            <div className="flex flex-1 flex-wrap items-center gap-1.5 pr-2">
              {value.slice(0, maxCount).map((val) => {
                const opt = optionMap.get(val);
                return (
                  <Badge
                    key={val}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11px] font-normal text-[var(--text)]"
                  >
                    <span className="max-w-[180px] truncate">{opt?.label ?? val}</span>
                    <XCircle
                      size={13}
                      className="shrink-0 cursor-pointer text-[var(--muted-foreground)] hover:text-[var(--text)]"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleOption(val);
                      }}
                    />
                  </Badge>
                );
              })}
              {value.length > maxCount && (
                <Badge className="rounded-md border border-[var(--border)] bg-transparent px-2 py-0.5 text-[11px] text-[var(--muted-foreground)]">
                  + {value.length - maxCount} more
                </Badge>
              )}
            </div>
          ) : (
            <span className="text-[var(--muted-foreground)]">{placeholder}</span>
          )}
          <div className="flex shrink-0 items-center gap-1.5">
            {value.length > 0 && (
              <>
                <XIcon
                  size={14}
                  className="cursor-pointer text-[var(--muted-foreground)] hover:text-[var(--text)]"
                  onClick={handleClear}
                />
                <span className="h-4 w-px bg-[var(--border)]" />
              </>
            )}
            <ChevronDown size={14} className="text-[var(--muted-foreground)]" />
          </div>
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          align="start"
          sideOffset={6}
          className="z-[200] w-[var(--radix-popover-trigger-width)] min-w-[300px] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--side)] p-0 shadow-2xl"
        >
          <CommandPrimitive className="flex flex-col">
            <div className="border-b border-[var(--border)] px-3 py-2">
              <CommandPrimitive.Input
                placeholder="Search servers, plugins, or tools..."
                className="w-full bg-transparent text-xs text-[var(--text)] outline-none placeholder:text-[var(--muted-foreground)]"
              />
            </div>
            <CommandPrimitive.List className="max-h-64 overflow-y-auto p-1.5">
              <CommandPrimitive.Empty className="py-6 text-center text-xs text-[var(--muted-foreground)]">
                No matching servers or tools.
              </CommandPrimitive.Empty>
              {groups.map((group) => (
                <CommandPrimitive.Group
                  key={group.heading}
                  heading={
                    <div className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                      <span>{group.heading}</span>
                      {group.badge && <span className="opacity-75">{group.badge}</span>}
                    </div>
                  }
                >
                  {group.options.map((option) => {
                    const isSelected = value.includes(option.value);
                    return (
                      <CommandPrimitive.Item
                        key={option.value}
                        value={`${group.heading} ${option.label} ${option.value}`}
                        onSelect={() => toggleOption(option.value)}
                        className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs text-[var(--text)] aria-selected:bg-white/10"
                      >
                        <div
                          className={
                            'flex size-4 shrink-0 items-center justify-center rounded border ' +
                            (isSelected
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-[var(--border)] opacity-60')
                          }
                        >
                          {isSelected && <CheckIcon size={12} />}
                        </div>
                        <span className="min-w-0 flex-1 truncate">{option.label}</span>
                        {option.hint && (
                          <span className="shrink-0 font-mono text-[10px] text-[var(--muted-foreground)]">
                            {option.hint}
                          </span>
                        )}
                      </CommandPrimitive.Item>
                    );
                  })}
                </CommandPrimitive.Group>
              ))}
            </CommandPrimitive.List>
            <div className="flex items-center justify-between border-t border-[var(--border)] p-1.5 text-xs">
              {value.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onValueChange([])}
                  className="flex-1 rounded py-1 text-center text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]"
                >
                  Clear
                </button>
              ) : (
                <span className="flex-1" />
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex-1 rounded py-1 text-center text-[var(--text)] hover:bg-white/5"
              >
                Close
              </button>
            </div>
          </CommandPrimitive>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
