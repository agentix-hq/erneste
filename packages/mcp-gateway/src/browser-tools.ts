import { evaluatePolicy, type ProfilePolicy } from './permissions';
import type { ToolDefinition } from './plugins';

export const BROWSER_TOOL_NAMES = [
  'browser_open',
  'browser_status',
  'browser_navigate',
  'browser_snapshot',
  'browser_act',
  'browser_wait_for',
  'browser_dialog',
  'browser_resize',
  'browser_set_appearance',
  'browser_evaluate',
  'browser_screenshot',
  'browser_recording_start',
  'browser_recording_stop',
  'browser_upload',
  'browser_download',
  'browser_request_handoff',
  'browser_close',
] as const;

export type BrowserToolName = (typeof BROWSER_TOOL_NAMES)[number];

const BROWSER_TOOL_SET = new Set<string>(BROWSER_TOOL_NAMES);

export const BROWSER_HIGH_RISK_TOOLS = new Set<BrowserToolName>([
  'browser_evaluate',
  'browser_download',
]);

export const BROWSER_MUTATING_TOOLS = new Set<BrowserToolName>([
  'browser_act',
  'browser_dialog',
  'browser_upload',
  'browser_recording_start',
  'browser_recording_stop',
]);

export function isBrowserTool(name: string): name is BrowserToolName {
  return BROWSER_TOOL_SET.has(name);
}

/**
 * Resolves the effective Tool Policy action for a browser tool, honoring:
 * - Fail-closed `deny` when no rule permits browser tools
 * - Default `ask` for high-risk tools (`browser_evaluate`, `browser_download`) when not explicitly overridden
 * - Composer execution mode overrides (`read-only` denies mutating/high-risk; `ask` prompts for mutating/high-risk)
 */
export function evaluateBrowserToolPolicy(
  policy: ProfilePolicy,
  toolName: BrowserToolName,
  composerMode?: 'read-only' | 'ask' | 'write',
): 'allow' | 'ask' | 'deny' {
  const base = evaluatePolicy(policy, toolName);
  if (base === 'deny') return 'deny';

  const hasExplicitRule = policy.rules.some((r) => r.pattern === toolName);
  let effective: 'allow' | 'ask' | 'deny' =
    !hasExplicitRule && BROWSER_HIGH_RISK_TOOLS.has(toolName) ? 'ask' : base;

  if (composerMode === 'read-only') {
    if (BROWSER_MUTATING_TOOLS.has(toolName) || BROWSER_HIGH_RISK_TOOLS.has(toolName)) {
      return 'deny';
    }
  } else if (composerMode === 'ask') {
    if (
      (BROWSER_MUTATING_TOOLS.has(toolName) || BROWSER_HIGH_RISK_TOOLS.has(toolName)) &&
      effective === 'allow'
    ) {
      effective = 'ask';
    }
  }

  return effective;
}

/**
 * Filters browser tools for a Bot subthread: a subthread may only receive browser tools
 * if the parent Bot's allowedTools permits them (strict subset inheritance).
 */
export function filterSubthreadBrowserTools(
  parentAllowedTools: string[] | null | undefined,
  candidateTools: BrowserToolName[] = [...BROWSER_TOOL_NAMES],
): BrowserToolName[] {
  if (!parentAllowedTools || parentAllowedTools.length === 0) return [];
  const allowedSet = new Set(parentAllowedTools.map((t) => t.trim()));
  if (
    allowedSet.has('*') ||
    allowedSet.has('browser:*') ||
    allowedSet.has('browser_*') ||
    allowedSet.has('browser')
  ) {
    return [...candidateTools];
  }
  return candidateTools.filter((name) => allowedSet.has(name));
}

export const BROWSER_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'browser_open',
    description:
      'Open a URL in the built-in server browser (creates a new tab or reuses an existing one). Optionally bind a named persistent Browser Profile or open in the background.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Target HTTP(S) URL to open.' },
        profileId: {
          type: 'string',
          description: 'Optional persistent Browser Profile ID for cookies/sessions.',
        },
        reuseExistingTab: {
          type: 'boolean',
          description: 'Reuse the current session tab if one is open (default true).',
        },
        background: {
          type: 'boolean',
          description: 'Open without stealing focus from the active tab (default false).',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'browser_status',
    description:
      'List open Browser Tabs for this session, including URL, title, ownership (agent/user/unclaimed), viewer mode, and Browser Profile.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'browser_navigate',
    description:
      'Navigate a Browser Tab to a new URL, or perform back, forward, or reload.',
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
      'Capture an accessibility-tree snapshot of the page with ephemeral aria-ref locators for browser_act. Refs are invalidated on navigation, new snapshot, or Browser Control Transfer.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
        includeImage: {
          type: 'boolean',
          description: 'Optionally include a base64 JPEG screenshot alongside the accessibility tree.',
        },
        includeScreenshot: {
          type: 'boolean',
          description: 'Alias for includeImage.',
        },
        save: {
          type: 'boolean',
          description: 'Save snapshot/image artifact to the Session/Project Library when supported.',
        },
      },
    },
  },
  {
    name: 'browser_act',
    description:
      'Perform an interactive action (click, type, hover, select, press, scroll) on an agent-owned or unclaimed tab using an aria-ref from browser_snapshot, with optional human-like pacing/keystroke delays.',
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
        delayMs: {
          type: 'number',
          description: 'Optional base delay in milliseconds between keystrokes/actions (0–1000).',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'browser_wait_for',
    description:
      'Wait until a CSS selector, text substring, URL substring, or document ready state is satisfied (or timeout expires).',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
        selector: { type: 'string', description: 'CSS selector to wait for.' },
        text: { type: 'string', description: 'Visible page text substring to wait for.' },
        urlContains: { type: 'string', description: 'URL substring to wait for.' },
        timeoutMs: { type: 'number', description: 'Maximum wait time in ms (default 10000, max 30000).' },
      },
    },
  },
  {
    name: 'browser_dialog',
    description:
      'Accept or dismiss a pending JavaScript alert/confirm/prompt dialog.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
        accept: { type: 'boolean', description: 'True to accept (OK), false to dismiss (Cancel).' },
        promptText: { type: 'string', description: 'Optional text for window.prompt() dialogs.' },
      },
      required: ['accept'],
    },
  },
  {
    name: 'browser_resize',
    description:
      'Resize the Browser Tab viewport using explicit dimensions, viewport mode (fill/freeform), or device presets (desktop, tablet, mobile).',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
        width: { type: 'number', description: 'Viewport width in CSS pixels (320–3840).' },
        height: { type: 'number', description: 'Viewport height in CSS pixels (240–2160).' },
        mode: {
          type: 'string',
          enum: ['fill', 'freeform'],
          description: 'Viewport sizing mode.',
        },
        preset: {
          type: 'string',
          enum: ['desktop', 'tablet', 'mobile'],
          description: 'Optional preset dimensions.',
        },
      },
    },
  },
  {
    name: 'browser_set_appearance',
    description:
      'Emulate preferred color scheme (light, dark, or system) for the Browser Tab.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
        colorScheme: {
          type: 'string',
          enum: ['light', 'dark', 'system'],
          description: 'Emulated prefers-color-scheme value.',
        },
      },
      required: ['colorScheme'],
    },
  },
  {
    name: 'browser_evaluate',
    description:
      'Evaluate a JavaScript expression in the Browser Tab and return the JSON-serializable result (high-risk; default ask/deny; output capped by Context Tier).',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
        expression: { type: 'string', description: 'JavaScript expression to evaluate.' },
      },
      required: ['expression'],
    },
  },
  {
    name: 'browser_screenshot',
    description: 'Capture a PNG or JPEG screenshot of a Browser Tab.',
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
    name: 'browser_recording_start',
    description:
      'Start capturing a bounded frame sequence recording of the active Browser Tab.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
        maxDurationSec: { type: 'number', description: 'Max recording duration in seconds (default 60, max 300).' },
      },
    },
  },
  {
    name: 'browser_recording_stop',
    description:
      'Stop recording the Browser Tab and save the recording metadata/frames to the Session/Project Library.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
      },
    },
  },
  {
    name: 'browser_upload',
    description:
      'Attach a workspace/Library file to a file input element referenced by an aria-ref.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
        ref: { type: 'string', description: 'aria-ref of the file input element.' },
        filePath: { type: 'string', description: 'Relative path inside the workspace or Library.' },
      },
      required: ['ref', 'filePath'],
    },
  },
  {
    name: 'browser_download',
    description:
      'Download a target URL via the Browser Tab session and save it to the Session/Project Library (high-risk; default ask/deny).',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        tabId: { type: 'string', description: 'Target tab ID (defaults to active session tab).' },
        url: { type: 'string', description: 'HTTP(S) URL of the file to download.' },
        filename: { type: 'string', description: 'Optional sanitized filename to save as.' },
      },
      required: ['url'],
    },
  },
  {
    name: 'browser_request_handoff',
    description:
      'Initiate a Browser Control Transfer: pause agent control on a tab and notify the user to click Take Over in the right panel (for logins, 2FA, HTTP Basic/Digest Auth, or CAPTCHAs).',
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
    description: 'Close a Browser Tab.',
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

export function isPrivateOrBlockedHostname(hostname: string): boolean {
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

  // IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1)
  const v4Mapped = lower.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  const ipToCheck = v4Mapped ? v4Mapped[1] : lower;

  // IPv4 private / loopback / link-local / metadata ranges
  const ipv4Match = ipToCheck.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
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

export function isHostAllowlisted(hostname: string, allowlistedHosts: string[] = []): boolean {
  const hostLower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return allowlistedHosts.some((allowed) => {
    const norm = allowed.trim().toLowerCase();
    if (!norm) return false;
    if (norm === hostLower) return true;
    if (norm.startsWith('*.') && hostLower.endsWith(norm.slice(1))) return true;
    return false;
  });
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

  if (!isHostAllowlisted(parsed.hostname, allowlistedHosts) && isPrivateOrBlockedHostname(parsed.hostname)) {
    throw new Error(
      `Blocked private or loopback address "${parsed.hostname}". Add it to the Browser Egress Allowlist in Settings to permit access.`,
    );
  }

  return parsed;
}
