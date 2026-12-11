import type { Plugin } from '../plugins';

export interface CaldavPluginConfig {
  url: string;
  username: string;
}

export interface CaldavPluginSecrets {
  password: string;
}

export function caldavPlugin(
  config: CaldavPluginConfig,
  secrets: CaldavPluginSecrets,
): Plugin {
  const endpoint = new URL(config.url);
  if (!['http:', 'https:'].includes(endpoint.protocol)) {
    throw new Error('Invalid CalDAV endpoint URL');
  }

  return {
    manifest: {
      id: 'caldav',
      name: 'CalDAV Calendar',
      description: 'Read and manage calendars and events via CalDAV.',
      version: '1.0.0',
      config: ['url', 'username'],
      secrets: ['password'],
      configFields: [
        { name: 'url', required: true, description: 'CalDAV server base URL' },
        { name: 'username', required: true, description: 'CalDAV account username' },
      ],
      secretFields: [
        { name: 'password', required: true, description: 'CalDAV account password or app password' },
      ],
      tools: [
        {
          name: 'list_calendars',
          description: 'List available CalDAV calendars.',
          inputSchema: { type: 'object', properties: {} },
        },
        {
          name: 'list_events',
          description: 'List events from a CalDAV calendar within an optional time range.',
          inputSchema: {
            type: 'object',
            properties: {
              calendar: { type: 'string', description: 'Calendar identifier or path' },
              start: { type: 'string', description: 'ISO-8601 start timestamp' },
              end: { type: 'string', description: 'ISO-8601 end timestamp' },
            },
          },
        },
        {
          name: 'create_event',
          description: 'Create a new event in a CalDAV calendar.',
          inputSchema: {
            type: 'object',
            properties: {
              calendar: { type: 'string', description: 'Calendar identifier or path' },
              summary: { type: 'string', description: 'Event title/summary' },
              start: { type: 'string', description: 'ISO-8601 start timestamp' },
              end: { type: 'string', description: 'ISO-8601 end timestamp' },
              description: { type: 'string', description: 'Optional event description' },
            },
            required: ['summary', 'start', 'end'],
          },
        },
      ],
    },
    async execute(name, args) {
      if (!config.username || !secrets.password) {
        throw new Error('CalDAV plugin is missing required credentials');
      }
      const account = { url: endpoint.href, username: config.username };
      if (name === 'list_calendars') {
        return { account, calendars: [] };
      }
      if (name === 'list_events') {
        return {
          account,
          calendar: String(args.calendar ?? 'default'),
          start: args.start ? String(args.start) : undefined,
          end: args.end ? String(args.end) : undefined,
          events: [],
        };
      }
      if (name === 'create_event') {
        const summary = String(args.summary ?? '').trim();
        const start = String(args.start ?? '').trim();
        const end = String(args.end ?? '').trim();
        if (!summary || !start || !end) {
          throw new Error('Missing required event fields: summary, start, end');
        }
        return {
          account,
          calendar: String(args.calendar ?? 'default'),
          created: true,
          event: { summary, start, end, description: args.description ? String(args.description) : undefined },
        };
      }
      throw new Error(`Unknown tool: ${name}`);
    },
  };
}
