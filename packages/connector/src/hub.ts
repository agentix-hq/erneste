import type { CatalogServer, ConnectorMessage, HubMessage } from "./protocol";
export interface HubSocket {
  send(data: string): unknown;
  close(code?: number, reason?: string): unknown;
}
export interface ConnectorInfo {
  id: string;
  machineName: string;
  version: string;
  servers: CatalogServer[];
  lastSeen: number;
}
export class ConnectorHub {
  private connections = new Map<HubSocket, ConnectorInfo>();
  private pending = new Map<
    string,
    {
      socket: HubSocket;
      resolve: (value: unknown) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  constructor(
    private verifyToken: (
      token: string,
    ) => string | null | Promise<string | null>,
    private timeoutMs = 30000,
  ) {}
  get connectors(): ConnectorInfo[] {
    return [...this.connections.values()];
  }
  private send(socket: HubSocket, message: HubMessage) {
    socket.send(JSON.stringify(message));
  }
  async message(socket: HubSocket, raw: string | Buffer | Uint8Array) {
    let msg: ConnectorMessage;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      socket.close(1003, "Invalid JSON");
      return;
    }
    if (!msg || typeof msg !== "object" || typeof msg.type !== "string") {
      socket.close(1003, "Invalid message");
      return;
    }
    let info = this.connections.get(socket);
    if (!info) {
      if (
        msg.type !== "auth" ||
        typeof msg.token !== "string" ||
        typeof msg.machineName !== "string" ||
        typeof msg.version !== "string"
      ) {
        socket.close(1008, "Authentication required");
        return;
      }
      let id: string | null = null;
      try {
        id = await this.verifyToken(msg.token);
      } catch {}
      if (!id) {
        this.send(socket, { type: "auth_error", error: "Invalid token" });
        socket.close(1008, "Invalid token");
        return;
      }
      for (const [old, existing] of this.connections)
        if (existing.id === id) {
          old.close(1000, "Replaced");
          this.close(old);
        }
      info = {
        id,
        machineName: msg.machineName,
        version: msg.version,
        servers: [],
        lastSeen: Date.now(),
      };
      this.connections.set(socket, info);
      this.send(socket, { type: "auth_ok", connectorId: id });
      return;
    }
    info.lastSeen = Date.now();
    if (msg.type === "catalog_sync") {
      if (
        !Array.isArray(msg.servers) ||
        !msg.servers.every(
          (server) =>
            server &&
            typeof server.name === "string" &&
            Array.isArray(server.tools) &&
            server.tools.every(
              (tool) =>
                tool &&
                typeof tool.name === "string" &&
                (tool.description === undefined ||
                  typeof tool.description === "string"),
            ),
        )
      ) {
        socket.close(1003, "Invalid catalog");
        return;
      }
      info.servers = msg.servers;
    } else if (msg.type === "ping") this.send(socket, { type: "pong" });
    else if (msg.type === "tool_result") {
      const pending = this.pending.get(msg.requestId);
      if (pending?.socket === socket) {
        clearTimeout(pending.timer);
        this.pending.delete(msg.requestId);
        msg.error !== undefined
          ? pending.reject(new Error(msg.error))
          : pending.resolve(msg.result);
      }
    }
  }
  asGatewayTransport() {
    const entries = () =>
      this.connectors.flatMap((info) =>
        info.servers.flatMap((server) =>
          server.tools.map((tool) => ({
            info,
            server,
            tool,
            name: [info.id, server.name, tool.name]
              .map((part) => encodeURIComponent(part).replace(/\./g, "%2E"))
              .join("."),
          })),
        ),
      );
    return {
      tools: () =>
        entries().map(({ name, tool }) => ({
          name,
          description: tool.description,
          inputSchema:
            tool.inputSchema &&
            typeof tool.inputSchema === "object" &&
            !Array.isArray(tool.inputSchema)
              ? (tool.inputSchema as Record<string, unknown>)
              : { type: "object" },
        })),
      execute: async (name: string, args: Record<string, unknown>) => {
        const entry = entries().find((item) => item.name === name);
        if (!entry) throw new Error("Unknown tool");
        return this.invokeTool(
          entry.info.id,
          entry.server.name,
          entry.tool.name,
          args,
        );
      },
    };
  }
  disconnect(connectorId: string): boolean {
    for (const [socket, info] of this.connections) {
      if (info.id !== connectorId) continue;
      this.close(socket);
      socket.close(1000, "Disconnected");
      return true;
    }
    return false;
  }
  close(socket: HubSocket) {
    this.connections.delete(socket);
    for (const [id, p] of this.pending)
      if (p.socket === socket) {
        clearTimeout(p.timer);
        this.pending.delete(id);
        p.reject(new Error("Connector disconnected"));
      }
  }
  invokeTool(
    connectorId: string,
    serverName: string,
    toolName: string,
    args: unknown,
  ): Promise<unknown> {
    const entry = [...this.connections].find(
      ([, info]) => info.id === connectorId,
    );
    if (!entry) return Promise.reject(new Error("Connector offline"));
    const [socket, info] = entry;
    if (
      !info.servers.some(
        (s) =>
          s.name === serverName && s.tools.some((t) => t.name === toolName),
      )
    )
      return Promise.reject(new Error("Tool not in catalog"));
    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error("Tool invocation timed out"));
      }, this.timeoutMs);
      this.pending.set(requestId, { socket, resolve, reject, timer });
      try {
        this.send(socket, {
          type: "tool_invoke",
          requestId,
          serverName,
          toolName,
          args,
        });
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(requestId);
        reject(e);
      }
    });
  }
}
