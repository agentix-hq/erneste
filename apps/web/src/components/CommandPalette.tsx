import { applyTheme, selectedTheme } from '../lib/themes';
import { useEffect, useState } from 'react';
import {
  Bot,
  MessageSquare,
  Moon,
  Plus,
  Search,
  Settings,
  Wrench,
} from 'lucide-react';
import { ernesteApi } from '../lib/api';
import {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
} from './ui/dialog';
import {
  Command,
  CommandInput,
  CommandList,
  CommandItem,
  CommandEmpty,
  CommandGroup,
} from './ui/command';

type SearchState = {
  query: string;
  results?: Awaited<ReturnType<typeof ernesteApi.search>>;
  failed?: boolean;
};

function openSettings() {
  document
    .querySelector<HTMLButtonElement>('[aria-label="Open settings"]')
    ?.click();
}

const quickActions = [
  {
    label: 'New Session',
    Icon: Plus,
    run: () =>
      document
        .querySelector<HTMLButtonElement>('[aria-label="New session"]')
        ?.click(),
  },
  { label: 'Open Settings', Icon: Settings, run: openSettings },
  {
    label: 'Toggle Theme',
    Icon: Moon,
    run: () => {
      const root = document.documentElement;
      const theme = root.dataset.theme === 'light' ? 'Dark' : 'Light';
      localStorage.setItem('theme', theme);
      applyTheme(theme, selectedTheme());
    },
  },
];

export function CommandPalette({
  onClose,
  onAgent,
  onSession,
}: {
  onClose: () => void;
  onAgent: (id: string) => void;
  onSession: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<SearchState>();
  const normalizedQuery = query.trim().toLowerCase();

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(
      () => {
        void ernesteApi
          .search(normalizedQuery, controller.signal)
          .then((results) => {
            if (!controller.signal.aborted)
              setSearch({ query: normalizedQuery, results });
          })
          .catch(() => {
            if (!controller.signal.aborted)
              setSearch({ query: normalizedQuery, failed: true });
          });
      },
      normalizedQuery ? 120 : 0,
    );

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [normalizedQuery]);

  const currentSearch = search?.query === normalizedQuery ? search : undefined;
  const results = currentSearch?.results;
  const groups = [
    {
      label: 'Sessions',
      Icon: MessageSquare,
      rows: results?.sessions.map((session) => ({
        id: session.id,
        label: session.title,
      })),
      select: onSession,
    },
    {
      label: 'Agent Profiles',
      Icon: Bot,
      rows: results?.agents.map((agent) => ({
        id: agent.id,
        label: agent.name,
      })),
      select: onAgent,
    },
    {
      label: 'Tools',
      Icon: Wrench,
      rows: results?.tools.map((tool) => ({ id: tool.id, label: tool.name })),
      select: openSettings,
    },
  ];
  const actions = quickActions.filter((action) =>
    action.label.toLowerCase().includes(normalizedQuery),
  );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <DialogOverlay className="overlay" />
        <DialogContent
          aria-describedby={undefined}
          className="modal dialogcontent"
        >
          <DialogTitle className="sr-only">Workspace search</DialogTitle>
          <Command label="Workspace search" shouldFilter={false}>
            <div className="searchinput border-b border-[var(--border)] pb-2">
              <Search
                size={18}
                aria-hidden="true"
                className="shrink-0 text-[var(--muted)]"
              />
              <CommandInput
                autoFocus
                placeholder="Search sessions, agents, and tools…"
                value={query}
                onValueChange={setQuery}
              />
              <kbd>ESC</kbd>
            </div>
            <CommandList className="results">
              <CommandEmpty>
                {!currentSearch
                  ? 'Searching…'
                  : currentSearch.failed
                    ? 'Search unavailable.'
                    : 'No results.'}
              </CommandEmpty>
              {groups.map(({ label, Icon, rows, select }) =>
                rows?.length ? (
                  <CommandGroup heading={label} key={label}>
                    {rows.map((row) => (
                      <CommandItem
                        key={row.id}
                        value={`${label}:${row.id}`}
                        onSelect={() => {
                          onClose();
                          select(row.id);
                        }}
                      >
                        <span className="flex items-center gap-2">
                          <Icon size={15} aria-hidden="true" />
                          {row.label}
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ) : null,
              )}
              {actions.length > 0 && (
                <CommandGroup heading="Quick Actions">
                  {actions.map(({ label, Icon, run }) => (
                    <CommandItem
                      key={label}
                      value={label}
                      onSelect={() => {
                        onClose();
                        run();
                      }}
                    >
                      <span className="flex items-center gap-2">
                        <Icon size={15} aria-hidden="true" />
                        {label}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
