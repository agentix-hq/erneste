import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { createDefaultRegistry, type HarnessAdapterRegistry } from '@erneste/acp-bridge';
import { ConnectorHub } from '@erneste/connector';
import { ApprovalManager, McpGateway, PluginHost, obsidianPlugin, smartHomePlugin, WebSearchRouter, SearxngProvider, FirecrawlMcpProvider, ExaMcpProvider, RemoteMcpClient, type ApprovalRequest } from '@erneste/mcp-gateway';
import { DockerHarnessManager, HarnessAuth, type CommandRunner } from '@erneste/sandbox';
import type { ErnesteDb } from './db';
import * as schema from './db/schema';

export function createRuntime(db: ErnesteDb, options: { vaultDir?: string; workspace?: string; runner?: CommandRunner; adapters?: HarnessAdapterRegistry } = {}) {
  const listeners = new Set<(event: string, data: unknown) => void>();
  const broadcast = (event: string, data: unknown) => { for (const listener of listeners) listener(event, data); };
  const pluginHost = new PluginHost();
  pluginHost.register(obsidianPlugin(options.vaultDir ?? options.workspace ?? process.cwd()));
  pluginHost.register(smartHomePlugin({ async listDevices() { throw new Error('Smart home adapter not configured'); }, async setDeviceState() { throw new Error('Smart home adapter not configured'); } }));
  const approvalManager = new ApprovalManager({ onAudit: entry => db.insert(schema.auditLogs).values({ id: crypto.randomUUID(), agentProfileId: entry.agentProfileId, sessionId: entry.sessionId, toolName: entry.toolName, decision: entry.decision, latencyMs: entry.latencyMs, createdAt: entry.timestamp }).run() });
  approvalManager.onEvent((event, data) => {
    const request = data as ApprovalRequest & { choice?: string };
    if (event === 'approval:created') db.insert(schema.approvalRequests).values({ id: request.id, agentProfileId: request.profileId, sessionId: request.sessionId, toolName: request.tool, argsJson: JSON.stringify(request.metadata ?? {}), status: 'pending', createdAt: new Date(request.createdAt).toISOString(), expiresAt: new Date(request.createdAt + 300000).toISOString() }).run();
    if (event === 'approval:resolved') db.update(schema.approvalRequests).set({ status: request.choice }).where(eq(schema.approvalRequests.id, request.id)).run();
    broadcast(event, data);
  });
  const connectorHub = new ConnectorHub(token => db.select().from(schema.connectors).where(eq(schema.connectors.tokenHash, createHash('sha256').update(token).digest('hex'))).get()?.id ?? null);
  const webSearchRouter = new WebSearchRouter([new SearxngProvider(process.env.SEARXNG_URL ?? 'http://localhost:8080'), new FirecrawlMcpProvider(new RemoteMcpClient(process.env.FIRECRAWL_MCP_URL ?? 'http://localhost:3002/mcp')), new ExaMcpProvider(new RemoteMcpClient(process.env.EXA_MCP_URL ?? 'http://localhost:3003/mcp'))]);
  const gateway = new McpGateway([pluginHost, connectorHub.asGatewayTransport()], approvalManager, webSearchRouter);
  const dockerManager = new DockerHarnessManager({ runner: options.runner, proxyUrl: process.env.ERNESTE_PROXY_URL ?? 'http://erneste-proxy:8080', mcpUrl: process.env.ERNESTE_MCP_URL ?? 'http://erneste-server:3001/api/mcp', images: { opencode: 'erneste-opencode', antigravity: 'erneste-antigravity', codex: 'erneste-codex', fx: 'erneste-fx' } });
  return { pluginHost, approvalManager, connectorHub, webSearchRouter, gateway, adapters: options.adapters ?? createDefaultRegistry(), dockerManager, harnessAuth: new HarnessAuth(options.runner), workspace: options.workspace ?? process.cwd(), harnessSessions: new Map<string, { harness: string; id: string }>(), listeners, broadcast };
}
export type ErnesteRuntime = ReturnType<typeof createRuntime>;
