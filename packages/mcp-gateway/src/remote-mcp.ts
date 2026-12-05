import type { ToolDefinition } from './plugins';
export interface ConnectorToolTransport { tools(): ToolDefinition[] | Promise<ToolDefinition[]>; execute(name: string, args: Record<string, unknown>): Promise<unknown> }
export class RemoteMcpClient implements ConnectorToolTransport {
  private id = 0;
  constructor(public url: string, private headers: Record<string, string> = {}) {}
  async call(method: string, params: unknown = {}) { const response = await fetch(this.url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...this.headers }, body: JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method, params }) }); if (!response.ok) throw new Error(`MCP HTTP ${response.status}`); const text = await response.text(); const payload = response.headers.get('content-type')?.includes('text/event-stream') ? text.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).at(-1) : text; const json = JSON.parse(payload || '{}'); if (json.error) throw new Error(json.error.message); return json.result; }
  async tools(): Promise<ToolDefinition[]> { return (await this.call('tools/list')).tools; }
  execute(name: string, args: Record<string, unknown>) { return this.call('tools/call', { name, arguments: args }); }
}
export class RemoteMcpRegistry { readonly servers = new Map<string, ConnectorToolTransport>(); register(id: string, client: ConnectorToolTransport) { this.servers.set(id, client); } }
