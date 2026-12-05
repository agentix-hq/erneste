import type { ToolDefinition } from './plugins';
export interface ConnectorToolTransport { tools(): ToolDefinition[] | Promise<ToolDefinition[]>; execute(name: string, args: Record<string, unknown>): Promise<unknown> }
export class RemoteMcpClient implements ConnectorToolTransport {
  private id = 0;
  private sessionId?: string;
  private initialized?: Promise<void>;
  constructor(public url: string, private headers: Record<string, string> = {}) {}
  private async send(method: string, params: unknown, notification = false): Promise<any> {
    const id = notification ? undefined : ++this.id;
    const response = await fetch(this.url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...this.headers, ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', ...(id === undefined ? {} : { id }), method, params }) });
    if (!response.ok) throw new Error(`MCP HTTP ${response.status}`);
    this.sessionId = response.headers.get('mcp-session-id') ?? this.sessionId;
    if (notification) return;
    const text = await response.text();
    const payloads = response.headers.get('content-type')?.includes('text/event-stream') ? text.split(/\r?\n\r?\n/).map(event => event.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).replace(/^ /, '')).join('\n')).filter(Boolean) : [text];
    for (const payload of payloads) { const json = JSON.parse(payload); if (json.id !== id) continue; if (json.error) throw new Error(json.error.message); return json.result; }
    throw new Error('Missing MCP response');
  }
  async initialize(): Promise<void> {
    if (!this.initialized) this.initialized = (async () => { await this.send('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'erneste', version: '0.0.0' } }); await this.send('notifications/initialized', {}, true); })().catch(error => { this.initialized = undefined; throw error; });
    return this.initialized;
  }
  async call(method: string, params: unknown = {}) { if (method === 'initialize') return this.initialize(); await this.initialize(); return this.send(method, params); }
  async tools(): Promise<ToolDefinition[]> { return (await this.call('tools/list')).tools; }
  execute(name: string, args: Record<string, unknown>) { return this.call('tools/call', { name, arguments: args }); }
}
export class RemoteMcpRegistry { readonly servers = new Map<string, ConnectorToolTransport>(); register(id: string, client: ConnectorToolTransport) { this.servers.set(id, client); } }
