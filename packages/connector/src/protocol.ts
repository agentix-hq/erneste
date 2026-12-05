export interface Tool {
  name: string;
  description?: string;
  inputSchema?: unknown;
}
export interface CatalogServer {
  name: string;
  tools: Tool[];
}
export type ConnectorMessage =
  | {
      type: "auth";
      token: string;
      machineName: string;
      version: string;
    }
  | {
      type: "catalog_sync";
      servers: CatalogServer[];
    }
  | {
      type: "ping" | "pong";
    }
  | {
      type: "tool_result";
      requestId: string;
      result?: unknown;
      error?: string;
    };
export type HubMessage =
  | {
      type: "auth_ok";
      connectorId: string;
    }
  | {
      type: "auth_error";
      error: string;
    }
  | {
      type: "ping" | "pong";
    }
  | {
      type: "tool_invoke";
      requestId: string;
      serverName: string;
      toolName: string;
      args: unknown;
    };
