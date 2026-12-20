import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createMcpHttpClient,
  createPiBridge,
  discoverOpenAiCompatibleModels,
  loadPiAuthConfig,
  parseMcpResponse,
} from "../docker/pi-bridge.mjs";

const tempDirs: string[] = [];
function makeTmpDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "erneste-pi-bridge-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("erneste-pi-bridge helpers", () => {
  test("loadPiAuthConfig parses auth.json and OpenAI-compatible env vars", () => {
    const dir = makeTmpDir();
    const authPath = path.join(dir, "auth.json");
    writeFileSync(
      authPath,
      JSON.stringify({
        apiKey: "sk-test-pi",
        baseUrl: "http://localhost:1234/v1",
        models: [{ id: "local-qwen", name: "Local Qwen" }],
      }),
    );
    const providers = loadPiAuthConfig(authPath, {
      ANTHROPIC_API_KEY: "sk-ant-test",
    });
    expect(providers.some((p) => p.id === "openai-compatible" && p.apiKey === "sk-test-pi")).toBe(true);
    expect(providers.some((p) => p.id === "anthropic" && p.apiKey === "sk-ant-test")).toBe(true);
  });

  test("loadPiAuthConfig loads credential-less erneste-proxy.json and env vars", () => {
    const dir = makeTmpDir();
    const authPath = path.join(dir, "auth.json");
    writeFileSync(
      path.join(dir, "erneste-proxy.json"),
      JSON.stringify({
        enabled: true,
        baseUrl: "http://erneste:3001/api/llm-proxy/v1",
        token: "ern_llm_test_token",
        models: ["air/qwen3-8b"],
      }),
    );
    const providers = loadPiAuthConfig(authPath, {});
    const proxyProvider = providers.find((p) => p.id === "erneste-proxy");
    expect(proxyProvider).toBeDefined();
    expect(proxyProvider?.name).toBe("Erneste Proxy");
    expect(proxyProvider?.baseUrl).toBe("http://erneste:3001/api/llm-proxy/v1");
    expect(proxyProvider?.apiKey).toBe("ern_llm_test_token");
  });

  test("discoverOpenAiCompatibleModels parses /v1/models response", async () => {
    const models = await discoverOpenAiCompatibleModels(
      { id: "local", baseUrl: "http://llm.local:8080", apiKey: "k" },
      async (url, init) => {
        expect(url).toBe("http://llm.local:8080/v1/models");
        expect((init?.headers as Record<string, string>)?.Authorization).toBe("Bearer k");
        return new Response(
          JSON.stringify({ data: [{ id: "qwen3-8b" }, { id: "gemma-4b", name: "Gemma 4B" }] }),
          { headers: { "content-type": "application/json" } },
        );
      },
    );
    expect(models).toEqual([
      { id: "qwen3-8b", name: "qwen3-8b" },
      { id: "gemma-4b", name: "Gemma 4B" },
    ]);
  });

  test("parseMcpResponse handles JSON and SSE Streamable HTTP responses", async () => {
    const jsonRes = new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { ok: true } }), {
      headers: { "content-type": "application/json" },
    });
    expect(await parseMcpResponse(jsonRes)).toEqual({ jsonrpc: "2.0", id: 1, result: { ok: true } });

    const sseRes = new Response('event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"tools":[]}}\n\n', {
      headers: { "content-type": "text/event-stream" },
    });
    expect(await parseMcpResponse(sseRes)).toEqual({ jsonrpc: "2.0", id: 2, result: { tools: [] } });
  });

  test("createMcpHttpClient forwards Bearer token and Mcp-Session-Id", async () => {
    const seen: Array<{ method: string; auth?: string; sessionId?: string }> = [];
    const client = createMcpHttpClient(
      {
        name: "erneste",
        type: "http",
        url: "http://host.docker.internal:3001/api/mcp",
        headers: [{ name: "Authorization", value: "Bearer tok-123" }],
      },
      async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        const headers = init?.headers as Record<string, string>;
        seen.push({
          method: body.method,
          auth: headers.Authorization,
          sessionId: headers["mcp-session-id"],
        });
        if (body.method === "initialize") {
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: {} }), {
            headers: { "content-type": "application/json", "mcp-session-id": "mcp-sess-9" },
          });
        }
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { tools: [{ name: "search_tools", description: "Search tools" }] },
          }),
          { headers: { "content-type": "application/json" } },
        );
      },
    );

    const tools = await client.listTools();
    expect(tools).toHaveLength(1);
    expect(seen).toEqual([
      { method: "initialize", auth: "Bearer tok-123", sessionId: undefined },
      { method: "tools/list", auth: "Bearer tok-123", sessionId: "mcp-sess-9" },
    ]);
  });
});

describe("erneste-pi-bridge ACP lifecycle & manual resume", () => {
  function createFakeRuntimeFactory() {
    const conversations = new Map<string, { id: string; config: Record<string, unknown>; watchers: Array<(call: unknown) => void>; pending: boolean }>();
    let resumeCalls = 0;
    let installedExtensionNames: string[] = [];

    return {
      get resumeCalls() {
        return resumeCalls;
      },
      get installedExtensionNames() {
        return installedExtensionNames;
      },
      async openRuntime() {
        const makeHandle = (conv: { id: string; config: Record<string, unknown>; watchers: Array<(call: unknown) => void>; pending: boolean }) => ({
          id: conv.id,
          async configure(patch: Record<string, unknown>) {
            conv.config = { ...conv.config, ...patch };
          },
          async watch() {
            let active = true;
            let registered: ((call: unknown) => void) | null = null;
            return {
              start(fn: (call: unknown) => void) {
                if (active) {
                  registered = fn;
                  conv.watchers.push(fn);
                }
              },
              async stop() {
                active = false;
                if (registered) {
                  conv.watchers = conv.watchers.filter((w) => w !== registered);
                  registered = null;
                }
              },
            };
          },
          async submit(draft: { type: string; content?: string }) {
            const answerText = draft.type === "continue" ? "resumed answer" : `echo:${draft.content}`;
            for (const w of conv.watchers) {
              await w({
                kind: "value",
                value: {
                  docs: {
                    "pi.live": {
                      generation: {
                        message: { content: [{ type: "text", text: answerText }] },
                      },
                      tools: [{ callId: "c1", name: "search_tools", status: "done", output: "ok" }],
                    },
                  },
                },
              });
            }
            conv.pending = false;
            return {
              id: "sub-1",
              async wait() {
                return { status: "done", type: draft.type, answer: "entry-1" };
              },
            };
          },
          async commit() {
            return null;
          },
          async abort() {
            conv.pending = false;
          },
        });

        return {
          context: {},
          discoveredModels: [{ provider: "local", id: "qwen3", qualifiedId: "local/qwen3", name: "Qwen 3" }],
          registry: {
            install(ext: { name: string }) {
              installedExtensionNames.push(ext.name);
            },
          },
          harness: {
            async createConversation({ agent }: { agent: Record<string, unknown> }) {
              const id = "conv-durable-1";
              const conv = { id, config: agent, watchers: [], pending: true };
              conversations.set(id, conv);
              return makeHandle(conv);
            },
            async conversation(id: string) {
              const conv = conversations.get(id);
              return conv ? makeHandle(conv) : undefined;
            },
            async root() {
              const conv = conversations.values().next().value;
              if (!conv) throw new Error("No root conversation");
              return makeHandle(conv);
            },
            resume() {
              resumeCalls += 1;
            },
            async inspect() {
              return {
                tasks: [...conversations.values()]
                  .filter((c) => c.pending)
                  .map((c) => ({ record: { conversationId: c.id } })),
              };
            },
            async usage() {
              return { models: { "local/qwen3": { input: 12, output: 8, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } } } };
            },
            async close() {},
          },
          async installMcpTools(mcpServers: Array<{ name: string; url: string }>) {
            // Confirm built-in tools are never installed
            installedExtensionNames = ["erneste-mcp"];
            return mcpServers.length ? ["search_tools", "execute"] : [];
          },
        };
      },
    };
  }

  test("handles initialize, session/new (MCP-only), streaming prompt, and manual session/resume across restarts", async () => {
    const dir = makeTmpDir();
    const dbPath = path.join(dir, "durable.sqlite");
    const factory = createFakeRuntimeFactory();

    const sent1: Array<Record<string, unknown>> = [];
    const bridge1 = createPiBridge({
      dbPath,
      send: (msg) => sent1.push(msg),
      openRuntimeFn: () => factory.openRuntime(),
    });

    await bridge1.handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    expect((sent1[0]?.result as Record<string, unknown>)?.agentInfo).toEqual({
      name: "erneste-pi-bridge",
      version: "1.0.0",
    });

    await bridge1.handleMessage({
      jsonrpc: "2.0",
      id: 2,
      method: "session/new",
      params: {
        cwd: "/home/agent",
        mcpServers: [{ name: "erneste", type: "http", url: "http://host.docker.internal:3001/api/mcp" }],
      },
    });
    const newRes = sent1[1]?.result as Record<string, unknown>;
    expect(newRes.sessionId).toBe("conv-durable-1");
    expect(newRes.registeredTools).toEqual(["search_tools", "execute"]);
    expect(factory.installedExtensionNames).toEqual(["erneste-mcp"]);

    await bridge1.handleMessage({
      jsonrpc: "2.0",
      id: 3,
      method: "session/prompt",
      params: { sessionId: "conv-durable-1", prompt: [{ type: "text", text: "hi" }] },
    });
    const updates = sent1.filter((m) => m.method === "session/update");
    expect(updates.some((u) => (u.params as any)?.update?.sessionUpdate === "agent_message_chunk")).toBe(true);
    expect(updates.some((u) => (u.params as any)?.update?.sessionUpdate === "tool_call")).toBe(true);
    const promptRes = sent1.find((m) => m.id === 3)?.result as Record<string, any>;
    expect(promptRes.stopReason).toBe("end_turn");
    expect(promptRes.usage.inputTokens).toBe(12);
    expect(promptRes.usage.outputTokens).toBe(8);

    // Simulate process restart with a fresh bridge instance sharing dbPath
    const sent2: Array<Record<string, unknown>> = [];
    const bridge2 = createPiBridge({
      dbPath,
      send: (msg) => sent2.push(msg),
      openRuntimeFn: () => factory.openRuntime(),
    });
    await bridge2.handleMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "session/resume",
      params: {
        sessionId: "conv-durable-1",
        mcpServers: [{ name: "erneste", type: "http", url: "http://host.docker.internal:3001/api/mcp" }],
      },
    });
    expect(factory.resumeCalls).toBe(1);
    expect((sent2[0]?.result as Record<string, unknown>)?.resumed).toBe(true);

    await bridge2.handleMessage({
      jsonrpc: "2.0",
      id: 2,
      method: "session/prompt",
      params: { sessionId: "conv-durable-1", prompt: [], resume: true },
    });
    const resumedChunk = sent2.find(
      (m) => m.method === "session/update" && (m.params as any)?.update?.sessionUpdate === "agent_message_chunk",
    );
    expect((resumedChunk?.params as any)?.update?.content?.text).toBe("resumed answer");
  });

  test("models/refresh invokes runtime refreshModels and returns updated models", async () => {
    const dir = makeTmpDir();
    const dbPath = path.join(dir, "durable.sqlite");
    const sent: Array<Record<string, unknown>> = [];
    let refreshCount = 0;
    const discoveredModels = [
      { provider: "local", id: "model-1", qualifiedId: "local/model-1", name: "Model 1" },
    ];
    const bridge = createPiBridge({
      dbPath,
      send: (msg) => sent.push(msg),
      openRuntimeFn: async () => ({
        discoveredModels,
        async refreshModels() {
          refreshCount += 1;
          discoveredModels.splice(
            0,
            discoveredModels.length,
            { provider: "local", id: "model-2", qualifiedId: "local/model-2", name: "Model 2" },
          );
          return discoveredModels;
        },
        async installMcpTools() {
          return [];
        },
        harness: {
          resume() {},
          async inspect() {
            return { tasks: [] };
          },
          async createConversation() {
            return { id: "c1" };
          },
          async close() {},
        },
      }),
    });

    await bridge.handleMessage({ jsonrpc: "2.0", id: 1, method: "models/refresh", params: {} });
    expect(refreshCount).toBe(1);
    const result = sent[0]?.result as Record<string, any>;
    expect(result?.models?.availableModels).toEqual([
      { modelId: "local/model-2", name: "Model 2" },
    ]);
    expect(result?.configOptions?.[0]?.options).toEqual([
      { value: "local/model-2", name: "Model 2" },
    ]);
  });
});
