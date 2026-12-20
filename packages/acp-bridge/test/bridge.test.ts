import { test, expect } from "bun:test";
import {
  AcpClient,
  MockTransport,
  OpenCodeAdapter,
  AntigravityAdapter,
  CodexAdapter,
  FxAdapter,
  HarnessAdapterRegistry,
  compactSessionForHandoff,
} from "../src";
const mock = () =>
  new MockTransport((m, send) => {
    if (m.method === "initialize")
      send({ jsonrpc: "2.0", id: m.id, result: {} });
    if (m.method === "session/new")
      send({ jsonrpc: "2.0", id: m.id, result: { sessionId: "s", configOptions: [{ category: "model", options: [{ value: "model-id", name: "Model name" }] }] } });
    if (m.method === "session/prompt") {
      send({
        jsonrpc: "2.0",
        method: "session/update",
        params: {
          sessionId: "s",
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "hello" },
          },
        },
      });
      send({ jsonrpc: "2.0", id: m.id, result: { stopReason: "end_turn" } });
    }
  });
test("ACP streams notifications and completion", async () => {
  const client = new AcpClient(mock());
  await client.initialize();
  expect(await client.startSession("/work")).toBe("s");
  const events = [];
  for await (const event of client.prompt("s", "hi")) events.push(event);
  expect(events).toEqual([
    { type: "text_delta", text: "hello" },
    { type: "done", reason: "end_turn" },
  ]);
});
test("ACP models are discovered from session options", async () => {
  const registry = new HarnessAdapterRegistry();
  for (const Adapter of [OpenCodeAdapter, AntigravityAdapter, CodexAdapter]) {
    const adapter = new Adapter(mock());
    registry.register(adapter);
    expect(await adapter.startSession("/work")).toBe("s");
    expect(await adapter.listModels()).toEqual([{ id: "model-id", name: "Model name" }]);
  }
  registry.register(new FxAdapter());
  expect(registry.get("fx")).toBeDefined();
});
test("fx streams direct stdout", async () => {
  const adapter = new FxAdapter(["cat"]);
  const id = await adapter.startSession(process.cwd());
  const events = [];
  for await (const event of adapter.sendPrompt(id, "hello")) events.push(event);
  expect(events).toEqual([
    { type: "text_delta", text: "hello" },
    { type: "done" },
  ]);
});
test("handoff compacts older turns", () => {
  const messages = Array.from({ length: 30 }, (_, i) => ({
    role: "user",
    content: `fact ${i} ${"x".repeat(200)}`,
  }));
  for (const [tier, count] of [
    ["compact", 2],
    ["standard", 6],
    ["full", 12],
  ] as const) {
    const result = compactSessionForHandoff(messages, tier);
    const [summary, recent] = result.split("Recent conversation:");
    expect(summary.length).toBeLessThan(700);
    expect((recent.match(/user:/g) ?? []).length).toBe(count);
    expect(recent).toContain("fact 29");
  }
});

test("cancellation sends an ACP notification while a prompt is active", async () => {
  const messages: any[] = [];
  let finish: ((message: any) => void) | undefined;
  let promptId: number | undefined;
  const transport = new MockTransport((message, respond) => {
    messages.push(message);
    if (message.method === "session/prompt") {
      finish = respond;
      promptId = message.id;
    }
    if (message.method === "session/cancel")
      finish?.({
        jsonrpc: "2.0",
        id: promptId,
        result: { stopReason: "cancelled" },
      });
  });
  const client = new AcpClient(transport);
  const iterator = client.prompt("s", "hello")[Symbol.asyncIterator]();
  const next = iterator.next();
  await client.cancel("s");
  expect(await next).toEqual({
    value: { type: "done", reason: "cancelled" },
    done: false,
  });
  expect(messages[1]).toEqual({
    jsonrpc: "2.0",
    method: "session/cancel",
    params: { sessionId: "s" },
  });
  await iterator.return?.();
});

test("default registry contains all six adapters", async () => {
  const { createDefaultRegistry } = await import("../src");
  const registry = createDefaultRegistry();
  expect(registry.list().map((adapter) => adapter.harness)).toEqual([
    "opencode",
    "antigravity",
    "codex",
    "fx",
    "pi",
    "claude",
  ]);
});

test("handoff labels tier and summarizes older messages as bullets", () => {
  const messages = Array.from({ length: 4 }, (_, i) => ({
    role: "user",
    content: `turn ${i}: ${"detail ".repeat(50)}`,
  }));
  const result = compactSessionForHandoff(messages, "compact");
  expect(result).toContain('<session-handoff tier="compact">');
  expect(result).toContain("- user: turn 0");
  expect(result.split("Recent conversation:")[1]).not.toContain("turn 1");
  expect(result.split("Recent conversation:")[1]).toContain("turn 2");
});

test("ACP maps thought and tool updates and reports errors", async () => {
  const transport = new MockTransport((message, respond) => {
    if (message.method !== "session/prompt") return;
    for (const update of [
      { sessionUpdate: "agent_thought_chunk", content: { text: "thinking" } },
      { sessionUpdate: "tool_call", toolCallId: "t" },
      { sessionUpdate: "tool_call_update", toolCallId: "t" },
    ])
      respond({
        jsonrpc: "2.0",
        method: "session/update",
        params: { sessionId: "s", update },
      });
    respond({
      jsonrpc: "2.0",
      id: message.id,
      error: { code: -32603, message: "failed" },
    });
  });
  const events = await Array.fromAsync(
    new AcpClient(transport).prompt("s", "hi"),
  );
  expect(events.map((event) => event.type)).toEqual([
    "thinking_delta",
    "tool_call_start",
    "tool_call_result",
    "error",
  ]);
});

test("ACP handles session/request_permission and extracts cachedReadTokens", async () => {
  const sent: any[] = [];
  const transport = new MockTransport((message, respond) => {
    sent.push(message);
    if (message.method === "session/prompt") {
      respond({
        jsonrpc: "2.0",
        id: 99,
        method: "session/request_permission",
        params: {
          sessionId: "s",
          options: [
            { optionId: "reject", kind: "reject_once" },
            { optionId: "allow", kind: "allow_once" },
          ],
        },
      });
      respond({
        jsonrpc: "2.0",
        id: message.id,
        result: {
          stopReason: "end_turn",
          usage: {
            inputTokens: 120,
            outputTokens: 15,
            cachedReadTokens: 64,
          },
        },
      });
    }
  });
  const events = await Array.fromAsync(
    new AcpClient(transport).prompt("s", "run tool"),
  );
  expect(sent).toContainEqual({
    jsonrpc: "2.0",
    id: 99,
    result: { outcome: { outcome: "selected", optionId: "allow" } },
  });
  const usageEvent = events.find((e) => e.type === "usage");
  expect(usageEvent).toBeDefined();
  if (usageEvent?.type === "usage") {
    expect(usageEvent.usage.inputTokens).toBe(120);
    expect(usageEvent.usage.outputTokens).toBe(15);
    expect(usageEvent.usage.cacheReadInputTokens).toBe(64);
  }
});

test("PiAdapter refreshModels triggers models/refresh and updates cached list", async () => {
  const { PiAdapter } = await import("../src");
  const methods: string[] = [];
  let version = 1;
  const transport = new MockTransport((m, respond) => {
    methods.push(m.method);
    if (m.method === "initialize") {
      respond({ jsonrpc: "2.0", id: m.id, result: {} });
    } else if (m.method === "session/new") {
      respond({
        jsonrpc: "2.0",
        id: m.id,
        result: {
          sessionId: "s",
          configOptions: [
            {
              category: "model",
              options: [{ value: `local/v${version}`, name: `Model v${version}` }],
            },
          ],
        },
      });
    } else if (m.method === "models/refresh") {
      version += 1;
      respond({
        jsonrpc: "2.0",
        id: m.id,
        result: {
          configOptions: [
            {
              category: "model",
              options: [{ value: `local/v${version}`, name: `Model v${version}` }],
            },
          ],
        },
      });
    }
  });
  const adapter = new PiAdapter(transport);
  expect(await adapter.listModels()).toEqual([{ id: "local/v1", name: "Model v1" }]);
  expect(await adapter.refreshModels()).toEqual([{ id: "local/v2", name: "Model v2" }]);
  expect(await adapter.listModels()).toEqual([{ id: "local/v2", name: "Model v2" }]);
  expect(methods).toEqual(["initialize", "session/new", "models/refresh"]);
});

test("PiAdapter refreshModels falls back to session/new when method is not found", async () => {
  const { PiAdapter } = await import("../src");
  let sessionCount = 0;
  const transport = new MockTransport((m, respond) => {
    if (m.method === "initialize") {
      respond({ jsonrpc: "2.0", id: m.id, result: {} });
    } else if (m.method === "models/refresh") {
      respond({
        jsonrpc: "2.0",
        id: m.id,
        error: { code: -32601, message: "Method not found: models/refresh" },
      });
    } else if (m.method === "session/new") {
      sessionCount += 1;
      respond({
        jsonrpc: "2.0",
        id: m.id,
        result: {
          sessionId: `s-${sessionCount}`,
          models: {
            availableModels: [{ modelId: `local/m${sessionCount}`, name: `M${sessionCount}` }],
          },
        },
      });
    }
  });
  const adapter = new PiAdapter(transport);
  expect(await adapter.listModels()).toEqual([{ id: "local/m1", name: "M1" }]);
  expect(await adapter.refreshModels()).toEqual([{ id: "local/m2", name: "M2" }]);
  expect(sessionCount).toBe(2);
});
