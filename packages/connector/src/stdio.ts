import { ConnectorDaemon } from "./daemon";
import type { Tool } from "./protocol";
export interface StdioConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}
export async function connectStdioServer(
  daemon: ConnectorDaemon,
  name: string,
  config: StdioConfig,
) {
  const proc = Bun.spawn([config.command, ...(config.args ?? [])], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "inherit",
    env: { ...process.env, ...config.env },
  });
  let next = 0;
  const pending = new Map<
    number,
    {
      resolve: (value: any) => void;
      reject: (error: Error) => void;
    }
  >();
  const send = (method: string, params?: unknown) => {
    const id = ++next;
    return new Promise<any>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      proc.stdin.write(
        JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n",
      );
      proc.stdin.flush();
    });
  };
  const refresh = async () => {
    const result = await send("tools/list");
    daemon.registerServer(name, result.tools as Tool[], (tool, args) =>
      send("tools/call", { name: tool, arguments: args }),
    );
  };
  const reader = (async () => {
    const stream = proc.stdout.pipeThrough(new TextDecoderStream());
    let buffer = "";
    try {
      for await (const chunk of stream) {
        buffer += chunk;
        let at: number;
        while ((at = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, at);
          buffer = buffer.slice(at + 1);
          try {
            const msg = JSON.parse(line);
            if (msg.id !== undefined) {
              const p = pending.get(msg.id);
              if (p) {
                pending.delete(msg.id);
                msg.error
                  ? p.reject(new Error(msg.error.message))
                  : p.resolve(msg.result);
              }
            } else if (msg.method === "notifications/tools/list_changed")
              void refresh();
          } catch {}
        }
      }
    } finally {
      for (const p of pending.values())
        p.reject(new Error("MCP server exited"));
      pending.clear();
    }
  })();
  await send("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "erneste-connector", version: "0.0.0" },
  });
  proc.stdin.write(
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) +
      "\n",
  );
  proc.stdin.flush();
  await refresh();
  return {
    close() {
      proc.kill();
    },
    reader,
  };
}
