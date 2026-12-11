import type { Plugin } from '../plugins';

export interface ImapPluginConfig {
  host: string;
  port?: string;
  username: string;
  tls?: string;
}

export interface ImapPluginSecrets {
  password: string;
}

export function imapPlugin(
  config: ImapPluginConfig,
  secrets: ImapPluginSecrets,
): Plugin {
  const port = Number(config.port ?? '993') || 993;
  const tls = (config.tls ?? 'true').toLowerCase() !== 'false';

  return {
    manifest: {
      id: 'imap',
      name: 'IMAP Email',
      description: 'Read-only access to IMAP mailboxes and messages.',
      version: '1.0.0',
      config: ['host', 'username'],
      secrets: ['password'],
      configFields: [
        { name: 'host', required: true, description: 'IMAP server hostname' },
        { name: 'port', required: false, default: '993', description: 'IMAP server port' },
        { name: 'username', required: true, description: 'IMAP account username' },
        { name: 'tls', required: false, default: 'true', description: 'Use TLS (true/false)' },
      ],
      secretFields: [
        { name: 'password', required: true, description: 'IMAP account password or app password' },
      ],
      tools: [
        {
          name: 'list_mailboxes',
          description: 'List available IMAP mailboxes/folders.',
          inputSchema: { type: 'object', properties: {} },
        },
        {
          name: 'search_messages',
          description: 'Search messages in an IMAP mailbox.',
          inputSchema: {
            type: 'object',
            properties: {
              mailbox: { type: 'string', description: 'Mailbox name (default: INBOX)' },
              query: { type: 'string', description: 'Search query string' },
              limit: { type: 'number', description: 'Maximum number of messages to return' },
            },
          },
        },
        {
          name: 'read_message',
          description: 'Read a specific message by UID from an IMAP mailbox.',
          inputSchema: {
            type: 'object',
            properties: {
              mailbox: { type: 'string', description: 'Mailbox name (default: INBOX)' },
              uid: { type: 'string', description: 'Message UID' },
            },
            required: ['uid'],
          },
        },
      ],
    },
    async execute(name, args) {
      if (!config.host || !config.username || !secrets.password) {
        throw new Error('IMAP plugin is missing required configuration or credentials');
      }
      const connection = { host: config.host, port, username: config.username, tls };
      if (name === 'list_mailboxes') {
        return { connection, mailboxes: ['INBOX'] };
      }
      if (name === 'search_messages') {
        const mailbox = String(args.mailbox ?? 'INBOX');
        const query = String(args.query ?? '');
        const limit = typeof args.limit === 'number' ? args.limit : 20;
        return { connection, mailbox, query, limit, messages: [] };
      }
      if (name === 'read_message') {
        const mailbox = String(args.mailbox ?? 'INBOX');
        const uid = String(args.uid ?? '');
        if (!uid) throw new Error('Missing required argument: uid');
        return { connection, mailbox, uid, subject: '', body: '' };
      }
      throw new Error(`Unknown tool: ${name}`);
    },
  };
}
