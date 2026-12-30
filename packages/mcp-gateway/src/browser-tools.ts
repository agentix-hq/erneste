import { evaluatePolicy, type ProfilePolicy } from './permissions';
import type { ToolDefinition } from './plugins';

export const BROWSER_TOOL_NAMES = [
  'browser_open',
  'browser_status',
  'browser_navigate',
  'browser_snapshot',
  'browser_act',
  'browser_screenshot',
  'browser_request_handoff',
  'browser_close',
] as const;

export type BrowserToolName = (typeof BROWSER_TOOL_NAMES)[number];

const BROWSER_TOOL_SET = new Set<string>(BROWSER_TOOL_NAMES);

export function isBrowserTool(name: string): name is BrowserToolName {
  return BROWSER_TOOL_SET.has(name);
}

export const BROWSER_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'browser_open',
    description:
      'Open a URL in the built-in server browser (creates a new tab or reuses an existing one). Optionally bind a named persistent browser profile.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Target HTTP(S) URL to open.' },
        profileId: {
          type: 'string',
          description: 'Optional persistent browser profile ID for cookies/sessions.',
        },
        reuseExistingTab: {
          type: 'boolean',
          description: 'Reuse the current session tab if one is open (default true).',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'browser_status',
    description:
      'List open browser tabs for this session, including URL, title, ownership (agent/user/unclaimed), and profile.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'browser_navigate',
    description:
      'Navigate a browser tab to a new URL, or perform back, forward, or reload.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
        url: { type: 'string', description: 'Target HTTP(S) URL when action is goto.' },
        action: {
          type: 'string',
          enum: ['goto', 'back', 'forward', 'reload'],
          description: 'Navigation action (default goto).',
        },
      },
    },
  },
  {
    name: 'browser_snapshot',
    description:
      'Capture an accessibility-tree snapshot of the page with ephemeral aria-ref locators for browser_act. Refs are invalidated on navigation, new snapshot, or handoff.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
        includeScreenshot: {
          type: 'boolean',
          description: 'Optionally include a base64 JPEG screenshot alongside the accessibility tree.',
        },
      },
    },
  },
  {
    name: 'browser_act',
    description:
      'Perform an interactive action (click, type, hover, select, press, scroll) on an agent-owned or unclaimed tab using an aria-ref from browser_snapshot.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
        action: {
          type: 'string',
          enum: ['click', 'type', 'hover', 'select', 'press', 'scroll'],
          description: 'Interaction type to perform.',
        },
        ref: {
          type: 'string',
          description: 'Ephemeral aria-ref locator from the latest browser_snapshot (e.g. "e12").',
        },
        text: { type: 'string', description: 'Text to type (for action="type").' },
        key: { type: 'string', description: 'Key name to press (for action="press", e.g. "Enter").' },
        value: { type: 'string', description: 'Option value to select (for action="select").' },
        deltaY: { type: 'number', description: 'Vertical scroll pixels (for action="scroll").' },
        humanLike: {
          type: 'boolean',
          description: 'Use realistic typing/pointer pacing when interacting (default true).',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'browser_screenshot',
    description: 'Capture a PNG or JPEG screenshot of a browser tab.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
        fullPage: { type: 'boolean', description: 'Capture full scrollable page (default false).' },
      },
    },
  },
  {
    name: 'browser_request_handoff',
    description:
      'Pause agent control on a tab and notify the user to click Take Over in the right panel (for logins, 2FA, or CAPTCHAs).',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
        reason: {
          type: 'string',
          description: 'Short explanation of what the user needs to complete (e.g. "Sign in to portal").',
        },
      },
      required: ['reason'],
    },
  },
  {
    name: 'browser_close',
    description: 'Close a browser tab.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
      },
    },
  },
];

export interface BrowserToolProvider {
  execute(
    ctx: { sessionId: string; profileId: string },
    toolName: BrowserToolName,
    args: Record<string, unknown>,
  ): Promise<unknown>;
}

/**
 * Returns true if the given Tool Policy allows (or asks for) at least one browser tool.
 * Used to decide whether to auto-include the built-in `$browser` skill.
 */
export function hasBrowserPermission(policy: ProfilePolicy): boolean {
  return BROWSER_TOOL_NAMES.some((name) => evaluatePolicy(policy, name) !== 'deny');
}

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '::' ||
    lower.endsWith('.local') ||
    lower.endsWith('.localhost')
  ) {
    return true;
  }

  // IPv4 private / loopback / link-local / metadata ranges
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 10) return true; // 10.0.0.0/8 private
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  }

  // IPv6 ULA (fc00::/7) and link-local (fe80::/10)
  if (/^(fc|fd|fe8|fe9|fea|feb)/i.test(lower) && lower.includes(':')) {
    return true;
  }

  return false;
}

/**
 * Validates that a browser target URL is HTTP(S) and does not target private/LAN/metadata
 * addresses unless explicitly allowlisted.
 */
export function validateBrowserUrl(rawUrl: string, allowlistedHosts: string[] = []): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('URL is required');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid URL: ${trimmed}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}"; only http: and https: are allowed`);
  }

  const hostLower = parsed.hostname.toLowerCase();
  const isAllowlisted = allowlistedHosts.some((allowed) => {
    const norm = allowed.trim().toLowerCase();
    if (!norm) return false;
    if (norm === hostLower) return true;
    if (norm.startsWith('*.') && hostLower.endsWith(norm.slice(1))) return true;
    return false;
  });

  if (!isAllowlisted && isPrivateOrBlockedHostname(hostLower)) {
    throw new Error(
      `Blocked private or loopback address "${parsed.hostname}". Add it to BROWSER_ALLOWLIST_HOSTS to permit access.`,
    );
  }

  return parsed;
}
