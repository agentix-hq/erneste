import { test, expect } from "bun:test";
import { ConnectorDaemon, ConnectorHub } from "../src";
const wait = async (predicate: () => boolean) => {
  const end = Date.now() + 3000;
  while (!predicate()) {
    if (Date.now() > end) throw new Error("Timed out");
    await Bun.sleep(10);
  }
};
test("authenticates, syncs, invokes, heartbeats and reconnects", async () => {
  const hub = new ConnectorHub(
    (token) => (token === "secret" ? "id" : null),
    1000,
  );
  const sockets = new Set<any>();
  const server = Bun.serve({
    port: 0,
    fetch(req, server) {
      if (server.upgrade(req)) return;
      return new Response("upgrade required");
    },
    websocket: {
      open(ws) {
        sockets.add(ws);
      },
      message(ws, msg) {
        void hub.message(ws, msg);
      },
      close(ws) {
        sockets.delete(ws);
        hub.close(ws);
      },
    },
  });
  const daemon = new ConnectorDaemon({
    url: `ws://localhost:${server.port}/api/connector/ws`,
    token: "secret",
    name: "test",
    heartbeatMs: 20,
    reconnectMinMs: 20,
  });
  try {
    daemon.registerHandler("local", { name: "echo" }, (args) => args);
    daemon.start();
    await wait(() => hub.connectors[0]?.servers.length === 1);
    expect(await hub.invokeTool("id", "local", "echo", { x: 1 })).toEqual({
      x: 1,
    });
    const last = hub.connectors[0]!.lastSeen;
    await wait(() => hub.connectors[0]!.lastSeen > last);
    for (const ws of sockets) ws.close();
    await wait(() => hub.connectors.length === 0);
    await wait(() => hub.connectors[0]?.servers.length === 1);
    expect(await hub.invokeTool("id", "local", "echo", 2)).toBe(2);
  } finally {
    daemon.stop();
    server.stop(true);
  }
});
test("rejects invalid authentication", async () => {
  const hub = new ConnectorHub(() => null);
  const sent: any[] = [];
  let closed = false;
  const socket = {
    send: (data: string) => sent.push(JSON.parse(data)),
    close: () => {
      closed = true;
    },
  };
  await hub.message(
    socket,
    JSON.stringify({
      type: "auth",
      token: "bad",
      machineName: "x",
      version: "1",
    }),
  );
  expect(sent[0].type).toBe("auth_error");
  expect(closed).toBe(true);
  expect(hub.connectors).toHaveLength(0);
});

test("gateway exposes the live catalog and routes calls without name collisions", async () => {
  const hub = new ConnectorHub(() => "machine.one", 100);
  const sent: any[] = [];
  const socket = {
    send: (data: string) => sent.push(JSON.parse(data)),
    close: () => {},
  };
  await hub.message(
    socket,
    JSON.stringify({
      type: "auth",
      token: "ok",
      machineName: "m",
      version: "1",
    }),
  );
  const transport = hub.asGatewayTransport();
  expect(transport.tools()).toEqual([]);
  await hub.message(
    socket,
    JSON.stringify({
      type: "catalog_sync",
      servers: [
        {
          name: "local",
          tools: [{ name: "echo", inputSchema: { type: "object" } }],
        },
      ],
    }),
  );
  const [tool] = transport.tools();
  expect(tool!.name).toBe("machine%2Eone.local.echo");
  const result = transport.execute(tool!.name, { value: 42 });
  const invocation = sent.at(-1);
  expect(invocation.type).toBe("tool_invoke");
  await hub.message(
    socket,
    JSON.stringify({
      type: "tool_result",
      requestId: invocation.requestId,
      result: 42,
    }),
  );
  expect(await result).toBe(42);
  hub.close(socket);
  expect(transport.tools()).toEqual([]);
  await expect(transport.execute(tool!.name, {})).rejects.toThrow(
    "Unknown tool",
  );
});

test("disconnect closes the socket and immediately withdraws its tools", async () => {
  const hub = new ConnectorHub(() => "id");
  let closeCount = 0;
  const socket = {
    send: () => {},
    close: () => {
      closeCount++;
    },
  };
  await hub.message(
    socket,
    JSON.stringify({
      type: "auth",
      token: "ok",
      machineName: "m",
      version: "1",
    }),
  );
  await hub.message(
    socket,
    JSON.stringify({
      type: "catalog_sync",
      servers: [{ name: "s", tools: [{ name: "t" }] }],
    }),
  );
  const transport = hub.asGatewayTransport();
  expect(transport.tools()).toHaveLength(1);
  const invocation = transport.execute("id.s.t", {});

  expect(hub.disconnect("id")).toBe(true);
  expect(closeCount).toBe(1);
  expect(transport.tools()).toEqual([]);
  expect(hub.disconnect("id")).toBe(false);
  await expect(invocation).rejects.toThrow("Connector disconnected");
});

test("invocation errors, timeout and disconnect reject pending calls", async () => {
  const hub = new ConnectorHub(() => "id", 20);
  const sent: any[] = [];
  const socket = {
    send: (data: string) => sent.push(JSON.parse(data)),
    close: () => {},
  };
  await hub.message(
    socket,
    JSON.stringify({
      type: "auth",
      token: "ok",
      machineName: "m",
      version: "1",
    }),
  );
  await hub.message(
    socket,
    JSON.stringify({
      type: "catalog_sync",
      servers: [{ name: "s", tools: [{ name: "t" }] }],
    }),
  );
  const failed = hub.invokeTool("id", "s", "t", {});
  await hub.message(
    socket,
    JSON.stringify({
      type: "tool_result",
      requestId: sent.at(-1).requestId,
      error: "failed",
    }),
  );
  await expect(failed).rejects.toThrow("failed");
  await expect(hub.invokeTool("id", "s", "missing", {})).rejects.toThrow(
    "Tool not in catalog",
  );
  await expect(hub.invokeTool("id", "s", "t", {})).rejects.toThrow("timed out");
  const disconnected = hub.invokeTool("id", "s", "t", {});
  hub.close(socket);
  await expect(disconnected).rejects.toThrow("disconnected");
});
