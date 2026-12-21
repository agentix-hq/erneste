import { applyTheme, selectedTheme } from '../lib/themes';
import { useEffect, useState } from 'react';
import {
  Bot,
  FolderPlus,
  MessageSquare,
  Moon,
  Plus,
  Settings,
  UserPlus,
  Wrench,
} from 'lucide-react';
import { ernesteApi } from '../lib/api';
import {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandItem,
  CommandEmpty,
  CommandGroup,
  CommandSeparator,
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
      const themeId = selectedTheme();
      localStorage.setItem('theme', theme);
      applyTheme(theme, themeId);
      void ernesteApi.theme.save({ scheme: theme, themeId }).catch(() => {});
    },
  },
];

export function CommandPalette({
  onClose,
  onAgent,
  onSession,
  onNewProject,
  onNewBot,
  onNewAgent,
}: {
  onClose: () => void;
  onAgent: (id: string) => void;
  onSession: (id: string) => void;
  onNewProject?: () => void;
  onNewBot?: () => void;
  onNewAgent?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<SearchState>();
  const normalizedQuery = query.trim().toLowerCase();

  const resolvedQuickActions = [
    ...quickActions.slice(0, 1),
    {
      label: 'New Project',
      Icon: FolderPlus,
      run: () => {
        if (onNewProject) onNewProject();
        else document.querySelector<HTMLButtonElement>('[aria-label="New project"]')?.click();
      },
    },
    {
      label: 'New Bot',
      Icon: Bot,
      run: () => {
        if (onNewBot) onNewBot();
        else document.querySelector<HTMLButtonElement>('[aria-label="New bot"]')?.click();
      },
    },
    {
      label: 'New Agent',
      Icon: UserPlus,
      run: () => {
        if (onNewAgent) onNewAgent();
        else document.querySelector<HTMLButtonElement>('[aria-label="New agent"]')?.click();
      },
    },
    ...quickActions.slice(1),
  ];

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
  const actions = resolvedQuickActions.filter((action) =>
    action.label.toLowerCase().includes(normalizedQuery),
  );

  const hasGroups = groups.some((g) => g.rows?.length);

  return (
    <CommandDialog
      open
      title="Workspace search"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Command label="Workspace search" shouldFilter={false}>
        <CommandInput
          autoFocus
          placeholder="Search sessions, agents, and tools…"
          value={query}
          onValueChange={setQuery}
        />
        <CommandList>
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
                    <Icon aria-hidden="true" />
                    <span>{row.label}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null,
          )}
          {hasGroups && actions.length > 0 && <CommandSeparator />}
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
                  <Icon aria-hidden="true" />
                  <span>{label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
