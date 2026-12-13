import type { ToolDefinition } from './plugins';
export interface ConnectorToolTransport {
  tools(): ToolDefinition[] | Promise<ToolDefinition[]>;
  execute(name: string, args: Record<string, unknown>): Promise<unknown>;
}
export interface RemoteMcpTokenProvider {
  getAccessToken(forceRefresh?: boolean): Promise<string | undefined>;
}
export class RemoteMcpClient implements ConnectorToolTransport {
  private id = 0;
  private sessionId?: string;
  private initialized?: Promise<void>;
  constructor(
    public url: string,
    private headers: Record<string, string> = {},
    private tokenProvider?: RemoteMcpTokenProvider,
    private fetcher: typeof fetch = fetch,
    private namePrefix?: string,
  ) {}
  private async send(
    method: string,
    params: unknown,
    notification = false,
    retriedAuth = false,
  ): Promise<any> {
    const id = notification ? undefined : ++this.id;
    const accessToken = await this.tokenProvider?.getAccessToken(retriedAuth);
    const response = await this.fetcher(this.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...this.headers,
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        ...(id === undefined ? {} : { id }),
        method,
        params,
      }),
    });
    if (response.status === 401 && this.tokenProvider && !retriedAuth) {
      return this.send(method, params, notification, true);
    }
    if (!response.ok) throw new Error(`MCP HTTP ${response.status}`);
    this.sessionId = response.headers.get('mcp-session-id') ?? this.sessionId;
    if (notification) return;
    const parse = (payload: string) => {
      const json = JSON.parse(payload);
      if (json.id !== id) return undefined;
      if (json.error) throw new Error(json.error.message);
      return { result: json.result };
    };
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      const reader = response.body?.getReader();
      if (!reader) throw new Error('Missing MCP response');
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        while (true) {
          const { value, done } = await reader.read();
          buffer += decoder.decode(value, { stream: !done });
          let delimiter: RegExpExecArray | null;
          while ((delimiter = /\r?\n\r?\n/.exec(buffer))) {
            const event = buffer.slice(0, delimiter.index);
            buffer = buffer.slice(delimiter.index + delimiter[0].length);
            const payload = event
              .split(/\r?\n/)
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).replace(/^ /, ''))
              .join('\n');
            if (payload) {
              const result = parse(payload);
              if (result) return result.result;
            }
          }
          if (done) break;
        }
      } finally {
        void reader.cancel().catch(() => {});
      }
    } else {
      const result = parse(await response.text());
      if (result) return result.result;
    }
    throw new Error('Missing MCP response');
  }
  async initialize(): Promise<void> {
    if (!this.initialized)
      this.initialized = (async () => {
        await this.send('initialize', {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'erneste', version: '0.0.0' },
        });
        await this.send('notifications/initialized', {}, true);
      })().catch((error) => {
        this.initialized = undefined;
        throw error;
      });
    return this.initialized;
  }
  async call(method: string, params: unknown = {}) {
    if (method === 'initialize') return this.initialize();
    await this.initialize();
    return this.send(method, params);
  }
  async tools(): Promise<ToolDefinition[]> {
    const raw = (await this.call('tools/list')).tools as ToolDefinition[];
    if (!this.namePrefix) return raw;
    return raw.map((t) => ({ ...t, name: `${this.namePrefix}.${t.name}` }));
  }
  execute(name: string, args: Record<string, unknown>) {
    const remoteName =
      this.namePrefix && name.startsWith(`${this.namePrefix}.`)
        ? name.slice(this.namePrefix.length + 1)
        : name;
    return this.call('tools/call', { name: remoteName, arguments: args });
  }
}
export class RemoteMcpRegistry {
  readonly servers = new Map<string, ConnectorToolTransport>();
  register(id: string, client: ConnectorToolTransport) {
    this.servers.set(id, client);
  }
}
