import { useState } from 'react';
import { CheckIcon, ChevronDown, GitFork, Star } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverPortal,
  PopoverTrigger,
} from './ui/popover';
import {
  PermissionActionIcon,
  PolicyIcon,
  type PermissionAction,
  type ToolPolicyDraft,
} from './ToolPolicyEditor';

const QUICK_MODES = [
  { id: 'quick:read-only', name: 'Read-Only', action: 'allow' as PermissionAction },
  { id: 'quick:ask', name: 'Ask', action: 'ask' as PermissionAction },
  { id: 'quick:write', name: 'Write', action: 'allow' as PermissionAction },
];

export function ToolPolicySwitcher({
  policies,
  activeValue,
  onSelect,
  showQuickOverrides = true,
}: {
  policies: ToolPolicyDraft[];
  activeValue: string | null;
  onSelect: (value: string) => void;
  showQuickOverrides?: boolean;
}) {
  const [open, setOpen] = useState(false);

  if (policies.length === 0) return null;

  const defaultPolicy = policies.find((p) => p.isDefault) ?? policies[0];
  const otherPolicies = policies.filter((p) => p.id !== defaultPolicy.id);
  const effectiveValue = activeValue ?? defaultPolicy.id;
  const activeQuick = QUICK_MODES.find((m) => m.id === effectiveValue);
  const activePolicy = policies.find((p) => p.id === effectiveValue) ?? defaultPolicy;
  const activeLabel = activeQuick?.name ?? activePolicy.name;
  const activeAction: PermissionAction = activeQuick?.action ?? activePolicy.fallbackAction;
  const activeIcon = activeQuick ? undefined : activePolicy.icon;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="composer-picker-trigger !gap-0.5 !px-1.5"
          aria-label={`Tool Policy: ${activeLabel}`}
          title={`Tool Policy: ${activeLabel}`}
        >
          <PolicyIcon icon={activeIcon} fallbackAction={activeAction} size={14} />
          <ChevronDown size={12} className="composer-picker-chevron" />
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          align="end"
          side="top"
          sideOffset={8}
          className="z-[200] min-w-[210px] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--side)] p-1 shadow-xl"
        >
          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              onClick={() => {
                onSelect(defaultPolicy.id);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                effectiveValue === defaultPolicy.id
                  ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                  : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]'
              }`}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <PolicyIcon
                  icon={defaultPolicy.icon}
                  fallbackAction={defaultPolicy.fallbackAction}
                  size={12}
                />
                <span className="truncate">{defaultPolicy.name}</span>
                <Star size={10} fill="currentColor" className="shrink-0 text-[var(--accent)]" />
              </span>
              {effectiveValue === defaultPolicy.id && (
                <CheckIcon size={12} className="shrink-0 text-[var(--accent)]" />
              )}
            </button>

            {showQuickOverrides && (
              <div className="ml-3 flex flex-col gap-0.5 border-l border-[var(--border)] pl-2">
                {QUICK_MODES.map((m) => {
                  const active = effectiveValue === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        onSelect(m.id);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors ${
                        active
                          ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                          : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <PermissionActionIcon action={m.action} size={11} />
                        <span className="truncate">{m.name}</span>
                      </span>
                      {active && (
                        <CheckIcon size={12} className="shrink-0 text-[var(--accent)]" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {otherPolicies.length > 0 && (
              <>
                <div className="my-1 border-t border-[var(--border)]" />
                {otherPolicies.map((p) => {
                  const active = effectiveValue === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onSelect(p.id);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                        active
                          ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                          : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <PolicyIcon
                          icon={p.icon}
                          fallbackAction={p.fallbackAction}
                          size={12}
                        />
                        <span className="truncate">{p.name}</span>
                        {p.parentPolicyId && (
                          <GitFork size={10} className="shrink-0 opacity-70" />
                        )}
                      </span>
                      {active && (
                        <CheckIcon size={12} className="shrink-0 text-[var(--accent)]" />
                      )}
                    </button>
                  );
                })}
              </>
            )}
          </div>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
