export interface MockMultiSelectOption {
  label: string;
  value: string;
  hint?: string;
}

export interface MockMultiSelectGroup {
  heading: string;
  badge?: string;
  options: MockMultiSelectOption[];
}

export type ToolAccessKind = 'read' | 'write' | 'destructive';

export interface MockToolItem {
  name: string;
  description: string;
  access: ToolAccessKind;
}

export type ProviderIconKey = 'home' | 'github' | 'globe' | 'folder' | 'terminal' | 'database';

export interface MockToolCatalogSource {
  id: string;
  name: string;
  kind: 'MCP' | 'Plugin';
  icon?: ProviderIconKey;
  wildcard: string;
  tools: MockToolItem[];
}

export const MOCK_TOOL_CATALOG_SOURCES: MockToolCatalogSource[] = [
  {
    id: 'home-assistant',
    name: 'Home Assistant',
    kind: 'MCP',
    icon: 'home',
    wildcard: 'Home Assistant.*',
    tools: [
      { name: 'Home Assistant.ha_get_app', description: 'Get details for an installed add-on', access: 'read' },
      { name: 'Home Assistant.ha_manage_app', description: 'Start, stop, or configure an add-on', access: 'write' },
      { name: 'Home Assistant.ha_list_floors_areas', description: 'List all configured floors and areas', access: 'read' },
      { name: 'Home Assistant.ha_remove_area_or_floor', description: 'Delete an area or floor from registry', access: 'destructive' },
      { name: 'Home Assistant.ha_set_area_or_floor', description: 'Create or rename an area or floor', access: 'write' },
      { name: 'Home Assistant.ha_call_service', description: 'Invoke any Home Assistant domain service', access: 'write' },
      { name: 'Home Assistant.ha_get_state', description: 'Read current state and attributes of an entity', access: 'read' },
      { name: 'Home Assistant.ha_search_entities', description: 'Search entities by name, domain, or area', access: 'read' },
      { name: 'Home Assistant.ha_list_automations', description: 'List automations and their enabled status', access: 'read' },
      { name: 'Home Assistant.ha_trigger_automation', description: 'Manually trigger an automation run', access: 'write' },
      { name: 'Home Assistant.ha_get_history', description: 'Fetch historical state changes for entities', access: 'read' },
      { name: 'Home Assistant.ha_restart_core', description: 'Restart the Home Assistant Core server', access: 'destructive' },
    ],
  },
  {
    id: 'github',
    name: 'GitHub',
    kind: 'MCP',
    icon: 'github',
    wildcard: 'GitHub.*',
    tools: [
      { name: 'GitHub.list_issues', description: 'List issues in a repository with filters', access: 'read' },
      { name: 'GitHub.create_issue', description: 'Open a new issue with title and labels', access: 'write' },
      { name: 'GitHub.get_pull_request', description: 'Fetch PR metadata, status, and diff summary', access: 'read' },
      { name: 'GitHub.list_pull_requests', description: 'List open or closed pull requests', access: 'read' },
      { name: 'GitHub.create_pull_request', description: 'Create a pull request between branches', access: 'write' },
      { name: 'GitHub.get_file_contents', description: 'Read a file or directory from a repo', access: 'read' },
      { name: 'GitHub.search_code', description: 'Search code across repositories', access: 'read' },
      { name: 'GitHub.merge_pull_request', description: 'Merge a pull request into its base branch', access: 'destructive' },
    ],
  },
  {
    id: 'linear',
    name: 'Linear',
    kind: 'MCP',
    wildcard: 'Linear.*',
    tools: [
      { name: 'Linear.list_issues', description: 'List issues by team, state, or assignee', access: 'read' },
      { name: 'Linear.create_issue', description: 'Create a new Linear issue', access: 'write' },
      { name: 'Linear.update_issue', description: 'Update issue status, priority, or fields', access: 'write' },
      { name: 'Linear.list_projects', description: 'List active projects and milestones', access: 'read' },
      { name: 'Linear.search_issues', description: 'Full-text search across issues', access: 'read' },
    ],
  },
  {
    id: 'web-search',
    name: 'Web Search',
    kind: 'Plugin',
    icon: 'globe',
    wildcard: 'Web Search.*',
    tools: [
      { name: 'Web Search.search', description: 'Run a web search query and return snippets', access: 'read' },
      { name: 'Web Search.fetch_page', description: 'Fetch and extract readable text from a URL', access: 'read' },
      { name: 'Web Search.extract_links', description: 'Extract outbound links from a web page', access: 'read' },
    ],
  },
  {
    id: 'filesystem',
    name: 'Filesystem',
    kind: 'Plugin',
    icon: 'folder',
    wildcard: 'Filesystem.*',
    tools: [
      { name: 'Filesystem.read_file', description: 'Read text contents of a workspace file', access: 'read' },
      { name: 'Filesystem.write_file', description: 'Create or overwrite a file in workspace', access: 'write' },
      { name: 'Filesystem.list_dir', description: 'List files and subdirectories in a path', access: 'read' },
      { name: 'Filesystem.delete_file', description: 'Permanently delete a file from workspace', access: 'destructive' },
    ],
  },
];

export const MOCK_PERMISSION_SELECT_GROUPS: MockMultiSelectGroup[] =
  MOCK_TOOL_CATALOG_SOURCES.map((src) => ({
    heading: src.name,
    badge: src.kind,
    options: [
      {
        label: src.wildcard === src.name ? src.name : `All ${src.name} tools`,
        value: src.wildcard,
        hint: src.wildcard,
      },
      ...src.tools
        .filter((t) => t.name !== src.wildcard)
        .map((tool) => ({ label: tool.name, value: tool.name })),
    ],
  }));

/**
 * Mirrors AgentProfileModal.tsx wildcard/tool mutual exclusion:
 * selecting `Provider.*` clears individual tools from that provider,
 * and selecting an individual tool clears `Provider.*`.
 */
export function reconcilePatternSelection(
  current: string[],
  next: string[],
  sources: MockToolCatalogSource[] = MOCK_TOOL_CATALOG_SOURCES,
): string[] {
  const added = next.find((v) => !current.includes(v));
  if (!added) return next;

  const srcForWildcard = sources.find((s) => s.wildcard === added);
  if (srcForWildcard) {
    const toolSet = new Set(srcForWildcard.tools.map((t) => t.name));
    return next.filter((v) => v === added || !toolSet.has(v));
  }

  const srcForTool = sources.find((s) => s.tools.some((t) => t.name === added));
  if (srcForTool) {
    return next.filter((v) => v !== srcForTool.wildcard);
  }

  return next;
}

export function stripProviderPrefix(toolName: string, providerName: string): string {
  const prefix = `${providerName}.`;
  return toolName.startsWith(prefix) ? toolName.slice(prefix.length) : toolName;
}

export function getProviderInitials(name: string): string {
  const words = name.trim().split(/[\s_-]+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function parseToolPattern(
  pattern: string,
  sources: MockToolCatalogSource[] = MOCK_TOOL_CATALOG_SOURCES,
): { providerName: string; icon?: ProviderIconKey; shortLabel: string } {
  const matched = sources.find(
    (s) => pattern === s.wildcard || pattern.startsWith(`${s.name}.`),
  );
  if (matched) {
    const suffix = pattern === matched.wildcard ? '*' : stripProviderPrefix(pattern, matched.name);
    return {
      providerName: matched.name,
      icon: matched.icon,
      shortLabel: suffix === '*' ? 'All tools' : suffix,
    };
  }
  const dotIdx = pattern.indexOf('.');
  if (dotIdx > 0) {
    const providerName = pattern.slice(0, dotIdx);
    const rest = pattern.slice(dotIdx + 1);
    return {
      providerName,
      shortLabel: rest === '*' ? 'All tools' : rest,
    };
  }
  return { providerName: pattern, shortLabel: pattern };
}
