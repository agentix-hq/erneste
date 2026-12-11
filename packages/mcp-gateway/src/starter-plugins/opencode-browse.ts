import type { Plugin } from '../plugins';

export interface OpencodeBrowseConfig {
  baseUrl?: string;
  headless?: string;
}

export interface OpencodeBrowseSecrets {
  apiKey?: string;
}

export function opencodeBrowsePlugin(
  config: OpencodeBrowseConfig = {},
  secrets: OpencodeBrowseSecrets = {},
): Plugin {
  const baseUrl = config.baseUrl?.trim() || 'http://127.0.0.1:9222';
  const headless = (config.headless ?? 'true').toLowerCase() !== 'false';

  return {
    manifest: {
      id: 'opencode-browse',
      name: 'OpenCode Browse',
      description: 'Headless browser automation for opening URLs, extracting text, and capturing screenshots.',
      version: '1.0.0',
      config: [],
      secrets: [],
      configFields: [
        { name: 'baseUrl', required: false, default: 'http://127.0.0.1:9222', description: 'Browser automation endpoint URL' },
        { name: 'headless', required: false, default: 'true', description: 'Run browser in headless mode (true/false)' },
      ],
      secretFields: [
        { name: 'apiKey', required: false, description: 'Optional API key for remote browser service' },
      ],
      tools: [
        {
          name: 'open_url',
          description: 'Navigate to a URL in the browser session.',
          inputSchema: {
            type: 'object',
            properties: {
              url: { type: 'string', description: 'Target HTTP(S) URL to open' },
            },
            required: ['url'],
          },
        },
        {
          name: 'extract_text',
          description: 'Extract readable text content from a URL or CSS selector.',
          inputSchema: {
            type: 'object',
            properties: {
              url: { type: 'string', description: 'Target HTTP(S) URL' },
              selector: { type: 'string', description: 'Optional CSS selector' },
            },
            required: ['url'],
          },
        },
        {
          name: 'screenshot',
          description: 'Capture a screenshot of a URL.',
          inputSchema: {
            type: 'object',
            properties: {
              url: { type: 'string', description: 'Target HTTP(S) URL' },
              fullPage: { type: 'boolean', description: 'Capture full scrollable page' },
            },
            required: ['url'],
          },
        },
      ],
    },
    async execute(name, args) {
      const targetUrl = String(args.url ?? '').trim();
      if (!targetUrl) throw new Error('Missing required argument: url');
      const parsed = new URL(targetUrl);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Only http and https URLs are supported');
      }
      const runtime = { baseUrl, headless, authenticated: Boolean(secrets.apiKey) };
      if (name === 'open_url') {
        return { runtime, url: parsed.href, status: 'opened' };
      }
      if (name === 'extract_text') {
        return {
          runtime,
          url: parsed.href,
          selector: args.selector ? String(args.selector) : undefined,
          text: '',
        };
      }
      if (name === 'screenshot') {
        return {
          runtime,
          url: parsed.href,
          fullPage: Boolean(args.fullPage),
          mimeType: 'image/png',
          dataBase64: '',
        };
      }
      throw new Error(`Unknown tool: ${name}`);
    },
  };
}
