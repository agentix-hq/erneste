import { describe, expect, test } from 'bun:test';
import {
  ApprovalManager,
  BROWSER_TOOL_DEFINITIONS,
  hasBrowserPermission,
  McpGateway,
  validateBrowserUrl,
  type BrowserToolProvider,
  type ProfilePolicy,
} from '../src';

describe('browser-tools', () => {
  test('validateBrowserUrl permits public http/https URLs and blocks private/LAN/metadata IPs', () => {
    expect(validateBrowserUrl('https://example.com/docs').href).toBe('https://example.com/docs');
    expect(() => validateBrowserUrl('file:///etc/passwd')).toThrow(/Unsupported URL protocol/);
    expect(() => validateBrowserUrl('http://127.0.0.1:8080')).toThrow(/Blocked private/);
    expect(() => validateBrowserUrl('http://localhost:3000')).toThrow(/Blocked private/);
    expect(() => validateBrowserUrl('http://169.254.169.254/latest/meta-data')).toThrow(/Blocked private/);
    expect(() => validateBrowserUrl('http://10.0.0.5')).toThrow(/Blocked private/);
    expect(() => validateBrowserUrl('http://192.168.1.10')).toThrow(/Blocked private/);
    expect(() => validateBrowserUrl('http://172.16.0.1')).toThrow(/Blocked private/);

    // Explicit allowlist overrides private block
    expect(validateBrowserUrl('http://192.168.1.10:8123', ['192.168.1.10']).hostname).toBe('192.168.1.10');
    expect(validateBrowserUrl('http://ha.home.local', ['*.home.local']).hostname).toBe('ha.home.local');
  });

  test('hasBrowserPermission reflects fail-closed policy', () => {
    const denyAll: ProfilePolicy = { rules: [], defaultDecision: 'deny' };
    expect(hasBrowserPermission(denyAll)).toBe(false);

    const allowBrowser: ProfilePolicy = {
      rules: [{ pattern: 'browser_*', decision: 'allow' }],
      defaultDecision: 'deny',
    };
    expect(hasBrowserPermission(allowBrowser)).toBe(true);
  });

  test('McpGateway hides browser tools when denied and dispatches when allowed', async () => {
    const calls: Array<{ tool: string; args: Record<string, unknown> }> = [];
    const provider: BrowserToolProvider = {
      async execute(_ctx, toolName, args) {
        calls.push({ tool: toolName, args });
        return { ok: true, toolName };
      },
    };
    const gateway = new McpGateway(
      [],
      new ApprovalManager(),
      { search: async () => [] },
      undefined,
      undefined,
      undefined,
      provider,
    );

    // Denied by default (fail-closed)
    const hidden = await gateway.search_tools(
      {
        profileId: 'p1',
        sessionId: 's1',
        policy: { rules: [], defaultDecision: 'deny' },
        tier: 'standard',
      },
      'browser',
    );
    expect(hidden).toHaveLength(0);

    // Allowed via browser_*
    const visible = await gateway.search_tools(
      {
        profileId: 'p1',
        sessionId: 's1',
        policy: { rules: [{ pattern: 'browser_*', decision: 'allow' }], defaultDecision: 'deny' },
        tier: 'standard',
      },
      'browser',
    );
    expect(visible.length).toBe(BROWSER_TOOL_DEFINITIONS.length);

    const res = await gateway.execute(
      {
        profileId: 'p1',
        sessionId: 's1',
        policy: { rules: [{ pattern: 'browser_*', decision: 'allow' }], defaultDecision: 'deny' },
        tier: 'standard',
      },
      'browser_open',
      { url: 'https://example.com' },
    );
    expect(res).toEqual({ ok: true, toolName: 'browser_open' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ tool: 'browser_open', args: { url: 'https://example.com' } });
  });
});
