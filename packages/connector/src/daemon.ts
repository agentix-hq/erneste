import type { CatalogServer, HubMessage, Tool } from "./protocol";
export type ToolHandler = (args: unknown) => unknown | Promise<unknown>;
export interface DaemonOptions {
  url: string;
  token: string;
  name: string;
  version?: string;
  heartbeatMs?: number;
  reconnectMinMs?: number;
  reconnectMaxMs?: number;
}
export class ConnectorDaemon {
  private socket?: WebSocket;
  private stopped = true;
  private retry?: ReturnType<typeof setTimeout>;
  private heartbeat?: ReturnType<typeof setInterval>;
  private delay: number;
  private servers = new Map<
    string,
    {
      tools: Tool[];
      invoke: (name: string, args: unknown) => unknown | Promise<unknown>;
    }
  >();
  constructor(private options: DaemonOptions) {
    this.delay = options.reconnectMinMs ?? 1000;
  }
  registerServer(
    name: string,
    tools: Tool[],
    invoke: (name: string, args: unknown) => unknown | Promise<unknown>,
  ) {
    this.servers.set(name, { tools, invoke });
    this.syncCatalog();
  }
  registerHandler(server: string, tool: Tool, handler: ToolHandler) {
    const existing = this.servers.get(server);
    const handlers =
      this.handlers.get(server) ?? new Map<string, ToolHandler>();
    handlers.set(tool.name, handler);
    this.handlers.set(server, handlers);
    this.registerServer(
      server,
      [...(existing?.tools.filter((t) => t.name !== tool.name) ?? []), tool],
      (name, args) => {
        const fn = handlers.get(name);
        if (!fn) throw new Error("Unknown tool");
        return fn(args);
      },
    );
  }
  private handlers = new Map<string, Map<string, ToolHandler>>();
  get catalog(): CatalogServer[] {
    return [...this.servers].map(([name, value]) => ({
      name,
      tools: value.tools,
    }));
  }
  private send(value: unknown) {
    if (this.socket?.readyState === WebSocket.OPEN)
      this.socket.send(JSON.stringify(value));
  }
  syncCatalog() {
    if (this.authenticated)
      this.send({ type: "catalog_sync", servers: this.catalog });
  }
  private authenticated = false;
  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.connect();
  }
  stop() {
    this.stopped = true;
    this.authenticated = false;
    clearTimeout(this.retry);
    clearInterval(this.heartbeat);
    this.socket?.close();
  }
  private connect() {
    if (this.stopped) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.options.url);
    } catch {
      this.schedule();
      return;
    }
    this.socket = ws;
    ws.onopen = () =>
      this.send({
        type: "auth",
        token: this.options.token,
        machineName: this.options.name,
        version: this.options.version ?? "0.0.0",
      });
    ws.onmessage = async (event) => {
      let msg: HubMessage;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        ws.close();
        return;
      }
      if (msg.type === "auth_ok") {
        this.authenticated = true;
        this.delay = this.options.reconnectMinMs ?? 1000;
        this.syncCatalog();
        this.heartbeat = setInterval(
          () => this.send({ type: "ping" }),
          this.options.heartbeatMs ?? 30000,
        );
      } else if (msg.type === "auth_error") {
        this.stop();
      } else if (msg.type === "ping") this.send({ type: "pong" });
      else if (msg.type === "tool_invoke" && this.authenticated) {
        try {
          const server = this.servers.get(msg.serverName);
          if (!server || !server.tools.some((t) => t.name === msg.toolName))
            throw new Error("Unknown tool");
          const result = await server.invoke(msg.toolName, msg.args);
          if (this.socket === ws)
            this.send({
              type: "tool_result",
              requestId: msg.requestId,
              result,
            });
        } catch (e) {
          if (this.socket === ws)
            this.send({
              type: "tool_result",
              requestId: msg.requestId,
              error: e instanceof Error ? e.message : String(e),
            });
        }
      }
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      if (this.socket !== ws) return;
      this.authenticated = false;
      clearInterval(this.heartbeat);
      this.schedule();
    };
  }
  private schedule() {
    if (this.stopped) return;
    const delay = this.delay;
    this.delay = Math.min(delay * 2, this.options.reconnectMaxMs ?? 30000);
    this.retry = setTimeout(() => this.connect(), delay);
  }
}
