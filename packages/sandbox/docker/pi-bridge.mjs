#!/usr/bin/env node
/**
 * Custom JSON-RPC 2.0 ACP stdio bridge wrapping @earendil-works/pi-durable.
 * Runs inside erneste-pi via:
 *   docker exec -i erneste-pi node /usr/local/bin/erneste-pi-bridge.mjs
 *
 * Enforces:
 * - Strict MCP-only tool surface (zero built-in container bash/read/write/edit tools)
 * - Durable SQLite checkpointing at PI_DURABLE_DB (/home/agent/.pi/durable.sqlite)
 * - Manual crash recovery via ACP `session/resume` + `session/prompt`
 * - Auth & model discovery from /home/agent/.pi/auth.json + OpenAI-compatible endpoints
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const DEFAULT_DB_PATH = process.env.PI_DURABLE_DB || "/home/agent/.pi/durable.sqlite";
const DEFAULT_AUTH_PATH = process.env.PI_AUTH_PATH || "/home/agent/.pi/auth.json";

const FORBIDDEN_BUILTIN_TOOLS = new Set(["bash", "read", "write", "edit", "sh", "shell"]);

/**
 * Parse Streamable HTTP MCP responses supporting both JSON and SSE payloads.
 */
export async function parseMcpResponse(response) {
  const contentType = (response.headers?.get?.("content-type") || "").toLowerCase();
  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`MCP HTTP ${response.status}: ${raw.slice(0, 300)}`);
  }
  if (!raw.trim()) return null;
  if (contentType.includes("text/event-stream") || raw.trimStart().startsWith("event:") || raw.trimStart().startsWith("data:")) {
    const lines = raw.split(/\r?\n/);
    const dataLines = [];
    for (const line of lines) {
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      } else if (line.trim() === "" && dataLines.length > 0) {
        const chunk = dataLines.join("\n").trim();
        dataLines.length = 0;
        if (chunk && chunk !== "[DONE]") {
          try {
            return JSON.parse(chunk);
          } catch {
            // keep scanning SSE events
          }
        }
      }
    }
    if (dataLines.length > 0) {
      const chunk = dataLines.join("\n").trim();
      if (chunk && chunk !== "[DONE]") return JSON.parse(chunk);
    }
    throw new Error("MCP SSE response did not contain a valid JSON-RPC payload");
  }
  return JSON.parse(raw);
}

/**
 * Create a lightweight Streamable HTTP MCP client for a single configured server.
 */
export function createMcpHttpClient(serverConfig, fetchImpl = globalThis.fetch) {
  let reqId = 0;
  let sessionId = null;
  let initialized = false;

  const baseHeaders = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  for (const h of serverConfig.headers || []) {
    if (h?.name && typeof h.value === "string") {
      baseHeaders[h.name] = h.value;
    }
  }

  async function rpc(method, params = {}) {
    const id = ++reqId;
    const headers = { ...baseHeaders };
    if (sessionId) headers["mcp-session-id"] = sessionId;
    const res = await fetchImpl(serverConfig.url, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    const newSessionId = res.headers?.get?.("mcp-session-id");
    if (newSessionId) sessionId = newSessionId;
    const payload = await parseMcpResponse(res);
    if (payload?.error) {
      throw new Error(payload.error.message || `MCP error in ${method}`);
    }
    return payload?.result ?? null;
  }

  async function ensureInitialized() {
    if (initialized) return;
    await rpc("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "erneste-pi-bridge", version: "1.0.0" },
    });
    initialized = true;
  }

  return {
    name: serverConfig.name || "erneste-mcp",
    url: serverConfig.url,
    async listTools() {
      await ensureInitialized();
      const res = await rpc("tools/list", {});
      return Array.isArray(res?.tools) ? res.tools : [];
    },
    async callTool(name, args = {}) {
      await ensureInitialized();
      return rpc("tools/call", { name, arguments: args });
    },
  };
}

/**
 * Normalize MCP tool call result into pi-durable ToolExecutionResult shape.
 */
function normalizeMcpToolResult(result) {
  const isError = Boolean(result?.isError);
  const content = Array.isArray(result?.content) ? result.content : [];
  if (content.length === 0) {
    const text =
      result === null || result === undefined
        ? ""
        : typeof result === "string"
          ? result
          : JSON.stringify(result);
    return {
      output: [{ type: "text", text }],
      isError,
    };
  }
  const output = content.map((block) => {
    if (block && block.type === "text" && typeof block.text === "string") {
      return { type: "text", text: block.text };
    }
    if (block && block.type === "image" && typeof block.data === "string") {
      return {
        type: "image",
        data: block.data,
        mimeType: block.mimeType || "image/png",
      };
    }
    return { type: "text", text: JSON.stringify(block) };
  });
  return { output, isError };
}

/**
 * Load Pi auth & provider configuration from /home/agent/.pi/auth.json and env vars.
 */
export function loadPiAuthConfig(authPath = DEFAULT_AUTH_PATH, env = process.env) {
  const providers = new Map();
  let fileData = null;

  if (authPath && existsSync(authPath)) {
    try {
      const parsed = JSON.parse(readFileSync(authPath, "utf8"));
      if (parsed && typeof parsed === "object") fileData = parsed;
    } catch {
      // ignore malformed auth.json
    }
  }

  const upsert = (id, patch) => {
    const key = String(id).trim().toLowerCase();
    if (!key) return;
    const prev = providers.get(key) || { id: key, models: [] };
    providers.set(key, {
      ...prev,
      ...(patch.apiKey ? { apiKey: patch.apiKey } : {}),
      ...(patch.baseUrl ? { baseUrl: patch.baseUrl } : {}),
      ...(patch.api ? { api: patch.api } : {}),
      ...(patch.name ? { name: patch.name } : {}),
      models: Array.isArray(patch.models) && patch.models.length > 0 ? patch.models : prev.models,
    });
  };

  if (fileData) {
    // Format written by HarnessAuth.login("pi", apiKey): { apiKey, baseUrl?, provider?, models? }
    if (typeof fileData.apiKey === "string" && fileData.apiKey.trim()) {
      const targetId =
        typeof fileData.provider === "string" && fileData.provider.trim()
          ? fileData.provider.trim()
          : fileData.baseUrl
            ? "openai-compatible"
            : "openai";
      upsert(targetId, {
        apiKey: fileData.apiKey.trim(),
        baseUrl: typeof fileData.baseUrl === "string" ? fileData.baseUrl.trim() : undefined,
        models: Array.isArray(fileData.models) ? fileData.models : undefined,
      });
    }

    // Format: { providers: { openai: { apiKey, baseUrl, models }, ... } }
    if (fileData.providers && typeof fileData.providers === "object") {
      for (const [id, cfg] of Object.entries(fileData.providers)) {
        if (!cfg || typeof cfg !== "object") continue;
        upsert(id, {
          apiKey: typeof cfg.apiKey === "string" ? cfg.apiKey.trim() : typeof cfg.key === "string" ? cfg.key.trim() : undefined,
          baseUrl: typeof cfg.baseUrl === "string" ? cfg.baseUrl.trim() : typeof cfg.url === "string" ? cfg.url.trim() : undefined,
          api: typeof cfg.api === "string" ? cfg.api.trim() : undefined,
          name: typeof cfg.name === "string" ? cfg.name.trim() : undefined,
          models: Array.isArray(cfg.models) ? cfg.models : undefined,
        });
      }
    }

    // Format: { openai: { key/apiKey }, anthropic: { key/apiKey }, ... }
    for (const [key, val] of Object.entries(fileData)) {
      if (["apiKey", "baseUrl", "provider", "models", "providers"].includes(key)) continue;
      if (val && typeof val === "object") {
        const apiKey =
          typeof val.apiKey === "string"
            ? val.apiKey.trim()
            : typeof val.key === "string"
              ? val.key.trim()
              : typeof val.access === "string"
                ? val.access.trim()
                : undefined;
        if (apiKey || typeof val.baseUrl === "string") {
          upsert(key, {
            apiKey,
            baseUrl: typeof val.baseUrl === "string" ? val.baseUrl.trim() : undefined,
            api: typeof val.api === "string" ? val.api.trim() : undefined,
            models: Array.isArray(val.models) ? val.models : undefined,
          });
        }
      }
    }
  }

  if (env.OPENAI_API_KEY?.trim() || env.OPENAI_BASE_URL?.trim()) {
    upsert(env.OPENAI_BASE_URL?.trim() ? "openai-compatible" : "openai", {
      apiKey: env.OPENAI_API_KEY?.trim(),
      baseUrl: env.OPENAI_BASE_URL?.trim(),
    });
  }
  if (env.PI_PROVIDER_BASE_URL?.trim()) {
    upsert("openai-compatible", {
      apiKey: env.PI_API_KEY?.trim() || env.OPENAI_API_KEY?.trim(),
      baseUrl: env.PI_PROVIDER_BASE_URL.trim(),
    });
  }
  if (env.ANTHROPIC_API_KEY?.trim()) {
    upsert("anthropic", { apiKey: env.ANTHROPIC_API_KEY.trim() });
  }
  if (env.OPENROUTER_API_KEY?.trim()) {
    upsert("openrouter", {
      apiKey: env.OPENROUTER_API_KEY.trim(),
      baseUrl: "https://openrouter.ai/api/v1",
      api: "openai-completions",
    });
  }
  if (env.PI_MODELS_JSON?.trim()) {
    try {
      const extraModels = JSON.parse(env.PI_MODELS_JSON);
      if (Array.isArray(extraModels)) {
        const target = providers.has("openai-compatible") ? "openai-compatible" : "openai";
        upsert(target, { models: extraModels });
      }
    } catch {
      // ignore invalid PI_MODELS_JSON
    }
  }

  // Credential-less Erneste LLM Proxy profile (scoped revocable token only)
  const proxyConfigPath = path.join(path.dirname(authPath || DEFAULT_AUTH_PATH), "erneste-proxy.json");
  if (proxyConfigPath && existsSync(proxyConfigPath)) {
    try {
      const parsed = JSON.parse(readFileSync(proxyConfigPath, "utf8"));
      if (parsed && typeof parsed === "object" && parsed.enabled !== false && parsed.baseUrl && parsed.token) {
        upsert("erneste-proxy", {
          name: "Erneste Proxy",
          baseUrl: String(parsed.baseUrl).trim(),
          apiKey: String(parsed.token).trim(),
          models: Array.isArray(parsed.models) ? parsed.models : undefined,
        });
      }
    } catch {
      // ignore malformed erneste-proxy.json
    }
  }
  if (env.ERNESTE_LLM_PROXY_URL?.trim() && env.ERNESTE_LLM_PROXY_TOKEN?.trim()) {
    upsert("erneste-proxy", {
      name: "Erneste Proxy",
      baseUrl: env.ERNESTE_LLM_PROXY_URL.trim(),
      apiKey: env.ERNESTE_LLM_PROXY_TOKEN.trim(),
    });
  }

  return [...providers.values()];
}

function normalizeBaseUrl(url) {
  const trimmed = String(url || "").trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
}

/**
 * Discover models from an OpenAI-compatible `/v1/models` endpoint.
 */
export async function discoverOpenAiCompatibleModels(provider, fetchImpl = globalThis.fetch) {
  const baseUrl = normalizeBaseUrl(provider.baseUrl);
  if (!baseUrl) return [];
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    const headers = {};
    if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`;
    const res = await fetchImpl(`${baseUrl}/models`, {
      method: "GET",
      headers,
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
    return list
      .map((item) => {
        const id = typeof item === "string" ? item : String(item?.id ?? "").trim();
        if (!id) return null;
        return {
          id,
          name: typeof item?.name === "string" && item.name.trim() ? item.name.trim() : id,
        };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function parseModelRef(rawModel, availableModels) {
  if (!rawModel || typeof rawModel !== "string") {
    return availableModels[0] ? { provider: availableModels[0].provider, modelId: availableModels[0].id } : undefined;
  }
  const trimmed = rawModel.trim();
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx > 0) {
    const provider = trimmed.slice(0, slashIdx);
    const modelId = trimmed.slice(slashIdx + 1);
    if (provider && modelId) return { provider, modelId };
  }
  const matched = availableModels.find((m) => m.id === trimmed || m.qualifiedId === trimmed);
  if (matched) return { provider: matched.provider, modelId: matched.id };
  const fallbackProvider = availableModels[0]?.provider || "openai";
  return { provider: fallbackProvider, modelId: trimmed };
}

function extractPromptText(promptInput) {
  if (typeof promptInput === "string") return promptInput;
  if (!Array.isArray(promptInput)) return "";
  return promptInput
    .filter((block) => block && block.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("\n");
}

function extractAssistantText(message) {
  if (!message || !Array.isArray(message.content)) return "";
  return message.content
    .filter((part) => part && part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("");
}

function extractThinkingText(message) {
  if (!message || !Array.isArray(message.content)) return "";
  return message.content
    .filter((part) => part && part.type === "thinking" && typeof part.thinking === "string")
    .map((part) => part.thinking)
    .join("");
}

function loadSessionIndex(indexPath) {
  if (!existsSync(indexPath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(indexPath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveSessionIndex(indexPath, data) {
  mkdirSync(path.dirname(indexPath), { recursive: true });
  writeFileSync(indexPath, JSON.stringify(data, null, 2), { mode: 0o600 });
}

/**
 * Default runtime loader wrapping @earendil-works/pi-durable + @earendil-works/pi-ai + @earendil-works/chord.
 */
async function defaultOpenDurableRuntime({ dbPath, authPath, env, fetchImpl }) {
  const [
    { BACKGROUND_CONTEXT },
    { createModels, createProvider },
    openAICompletionsApi,
    { openaiProvider },
    { anthropicProvider },
    { AssistantEntry, Harness, createRegistry, defineExtension, defineTool },
    { openNodeSqliteStorage },
  ] = await Promise.all([
    import("@earendil-works/chord/context"),
    import("@earendil-works/pi-ai/models"),
    import("@earendil-works/pi-ai/api/openai-completions"),
    import("@earendil-works/pi-ai/providers/openai"),
    import("@earendil-works/pi-ai/providers/anthropic"),
    import("@earendil-works/pi-durable"),
    import("@earendil-works/pi-durable/storage/sqlite/node"),
  ]);

  const envApiKeyAuth = (name, envVars) => ({
    name,
    login: async (interaction) => {
      interaction.signal.throwIfAborted();
      const key = await interaction.prompt({ type: "secret", message: `Enter ${name}` });
      interaction.signal.throwIfAborted();
      return { type: "api_key", key };
    },
    resolve: async ({ ctx, credential, signal }) => {
      signal.throwIfAborted();
      if (credential?.key) {
        return { auth: { apiKey: credential.key }, env: credential.env, source: "stored credential" };
      }
      for (const envVar of envVars) {
        const value = await ctx.env(envVar);
        signal.throwIfAborted();
        if (value) return { auth: { apiKey: value }, source: envVar };
      }
      return undefined;
    },
  });

  const models = createModels();
  const discoveredModels = [];

  async function refreshModels() {
    const providerConfigs = loadPiAuthConfig(authPath, env);
    const nextDiscovered = [];
    const nextProviders = [];

    for (const cfg of providerConfigs) {
      if (cfg.id === "openai" && !cfg.baseUrl) {
        if (cfg.apiKey && !process.env.OPENAI_API_KEY) process.env.OPENAI_API_KEY = cfg.apiKey;
        const p = openaiProvider();
        nextProviders.push(p);
        for (const m of p.getModels()) {
          nextDiscovered.push({ provider: "openai", id: m.id, qualifiedId: `openai/${m.id}`, name: m.name || m.id });
        }
        continue;
      }
      if (cfg.id === "anthropic" && !cfg.baseUrl) {
        if (cfg.apiKey && !process.env.ANTHROPIC_API_KEY) process.env.ANTHROPIC_API_KEY = cfg.apiKey;
        const p = anthropicProvider();
        nextProviders.push(p);
        for (const m of p.getModels()) {
          nextDiscovered.push({ provider: "anthropic", id: m.id, qualifiedId: `anthropic/${m.id}`, name: m.name || m.id });
        }
        continue;
      }

      const baseUrl = normalizeBaseUrl(cfg.baseUrl || "https://api.openai.com/v1");
      const envVar = `PI_PROVIDER_${cfg.id.replace(/[^a-zA-Z0-9]/g, "_").toUpperCase()}_KEY`;
      if (cfg.apiKey) process.env[envVar] = cfg.apiKey;

      let rawModels = Array.isArray(cfg.models) ? cfg.models : [];
      if (rawModels.length === 0 && cfg.baseUrl) {
        rawModels = await discoverOpenAiCompatibleModels(cfg, fetchImpl);
      }

      const modelDefs = rawModels
        .map((entry) => {
          const id = typeof entry === "string" ? entry : String(entry?.id ?? "").trim();
          if (!id) return null;
          const name = typeof entry?.name === "string" && entry.name.trim() ? entry.name.trim() : id;
          return {
            id,
            name,
            api: "openai-completions",
            provider: cfg.id,
            baseUrl,
            reasoning: Boolean(entry?.reasoning),
            input: ["text"],
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            contextWindow: Number(entry?.contextWindow) || 128_000,
            maxTokens: Number(entry?.maxTokens) || 8_192,
          };
        })
        .filter(Boolean);

      if (modelDefs.length > 0) {
        const provider = createProvider({
          id: cfg.id,
          name: cfg.name || cfg.id,
          baseUrl,
          auth: {
            apiKey: envApiKeyAuth(`${cfg.name || cfg.id} API key`, [envVar]),
          },
          models: modelDefs,
          api: openAICompletionsApi,
        });
        nextProviders.push(provider);
        for (const m of modelDefs) {
          nextDiscovered.push({
            provider: cfg.id,
            id: m.id,
            qualifiedId: `${cfg.id}/${m.id}`,
            name: m.name,
          });
        }
      }
    }

    for (const p of nextProviders) {
      models.setProvider(p);
    }
    discoveredModels.length = 0;
    discoveredModels.push(...nextDiscovered);
    return discoveredModels;
  }

  await refreshModels();

  mkdirSync(path.dirname(dbPath), { recursive: true });
  const storage = await openNodeSqliteStorage(dbPath);
  const registry = createRegistry();
  const harness = await Harness.open(storage, { models, registry }, BACKGROUND_CONTEXT);

  return {
    AssistantEntry,
    context: BACKGROUND_CONTEXT,
    harness,
    registry,
    discoveredModels,
    refreshModels,
    defineExtension,
    defineTool,
    async installMcpTools(mcpServers) {
      const tools = [];
      const registeredNames = [];
      for (const srv of mcpServers || []) {
        if (!srv?.url) continue;
        const client = createMcpHttpClient(srv, fetchImpl);
        const listed = await client.listTools();
        for (const toolDef of listed) {
          const toolName = String(toolDef?.name ?? "").trim();
          if (!toolName || FORBIDDEN_BUILTIN_TOOLS.has(toolName)) continue;
          registeredNames.push(toolName);
          tools.push(
            defineTool({
              name: toolName,
              description: String(toolDef.description || `MCP tool ${toolName}`),
              parameters:
                toolDef.inputSchema && typeof toolDef.inputSchema === "object"
                  ? toolDef.inputSchema
                  : { type: "object", properties: {} },
              async execute(args) {
                const res = await client.callTool(toolName, args ?? {});
                return normalizeMcpToolResult(res);
              },
            }),
          );
        }
      }
      // Strict MCP-only tool surface: ONLY install erneste-mcp extension (never CodingTools).
      registry.install(defineExtension({ name: "erneste-mcp", tools }));
      return registeredNames;
    },
  };
}

/**
 * Create a JSON-RPC 2.0 ACP bridge instance suitable for stdio or unit testing.
 */
export function createPiBridge({
  send,
  dbPath = DEFAULT_DB_PATH,
  authPath = DEFAULT_AUTH_PATH,
  env = process.env,
  fetchImpl = globalThis.fetch,
  openRuntimeFn = defaultOpenDurableRuntime,
}) {
  const indexPath = `${dbPath}.sessions.json`;
  let runtimePromise = null;
  const activeSessions = new Map();

  async function ensureRuntime() {
    if (!runtimePromise) {
      runtimePromise = openRuntimeFn({ dbPath, authPath, env, fetchImpl });
    }
    return runtimePromise;
  }

  function respond(id, result) {
    send({ jsonrpc: "2.0", id, result });
  }

  function respondError(id, code, message) {
    send({ jsonrpc: "2.0", id, error: { code, message } });
  }

  function notifyUpdate(sessionId, update) {
    send({
      jsonrpc: "2.0",
      method: "session/update",
      params: { sessionId, update },
    });
  }

  function buildModelResponse(modelsList) {
    return {
      configOptions: [
        {
          id: "model",
          category: "model",
          name: "Model",
          options: modelsList.map((m) => ({
            value: m.qualifiedId || m.id,
            name: m.name || m.id,
          })),
        },
      ],
      models: {
        availableModels: modelsList.map((m) => ({
          modelId: m.qualifiedId || m.id,
          name: m.name || m.id,
        })),
      },
    };
  }

  async function handleMessage(msg) {
    if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") return;
    const { id, method, params = {} } = msg;

    try {
      if (method === "initialize") {
        await ensureRuntime();
        respond(id, {
          protocolVersion: 1,
          agentCapabilities: { loadSession: true },
          agentInfo: { name: "erneste-pi-bridge", version: "1.0.0" },
        });
        return;
      }

      if (method === "models/refresh") {
        const rt = await ensureRuntime();
        const refreshed =
          typeof rt.refreshModels === "function"
            ? await rt.refreshModels()
            : rt.discoveredModels;
        respond(id, buildModelResponse(refreshed));
        return;
      }

      if (method === "session/new") {
        const rt = await ensureRuntime();
        const cwd = typeof params.cwd === "string" && params.cwd ? params.cwd : process.cwd();
        const mcpServers = Array.isArray(params.mcpServers) ? params.mcpServers : [];
        const registeredTools = await rt.installMcpTools(mcpServers);
        const modelRef = parseModelRef(params.model, rt.discoveredModels);
        const conversation = await rt.harness.createConversation(
          {
            ownership: { kind: "ownerless" },
            agent: {
              cwd,
              ...(modelRef ? { model: modelRef } : {}),
            },
          },
          rt.context,
        );
        const sessionId = String(conversation.id);
        const index = loadSessionIndex(indexPath);
        index[sessionId] = {
          conversationId: sessionId,
          cwd,
          model: modelRef ? `${modelRef.provider}/${modelRef.modelId}` : null,
          updatedAt: new Date().toISOString(),
        };
        saveSessionIndex(indexPath, index);
        activeSessions.set(sessionId, {
          conversation,
          cwd,
          mcpServers,
          modelRef,
          registeredTools,
        });
        respond(id, {
          sessionId,
          registeredTools,
          ...buildModelResponse(rt.discoveredModels),
        });
        return;
      }

      if (method === "session/resume") {
        const rt = await ensureRuntime();
        const requestedId = String(params.sessionId ?? "").trim();
        if (!requestedId) {
          respondError(id, -32602, "session/resume requires sessionId");
          return;
        }
        const index = loadSessionIndex(indexPath);
        const saved = index[requestedId];
        const targetConvId = saved?.conversationId ?? requestedId;
        const conversation =
          (await rt.harness.conversation(targetConvId, rt.context)) ??
          (await rt.harness.root(rt.context));
        const cwd =
          (typeof params.cwd === "string" && params.cwd) ||
          saved?.cwd ||
          process.cwd();
        const mcpServers = Array.isArray(params.mcpServers) ? params.mcpServers : [];
        const registeredTools = await rt.installMcpTools(mcpServers);
        const modelRef = parseModelRef(params.model ?? saved?.model, rt.discoveredModels);
        if (modelRef) {
          await conversation.configure({ cwd, model: modelRef }, rt.context);
        } else {
          await conversation.configure({ cwd }, rt.context);
        }
        rt.harness.resume();
        const inspection = await rt.harness.inspect(rt.context);
        const hasPendingWork =
          Array.isArray(inspection?.tasks) &&
          inspection.tasks.some((t) => t?.record?.conversationId === conversation.id);
        activeSessions.set(requestedId, {
          conversation,
          cwd,
          mcpServers,
          modelRef,
          registeredTools,
          hasPendingWork,
        });
        respond(id, {
          sessionId: requestedId,
          resumed: true,
          hasPendingWork,
          registeredTools,
          ...buildModelResponse(rt.discoveredModels),
        });
        return;
      }

      if (method === "session/set_config_option") {
        const rt = await ensureRuntime();
        const sessionId = String(params.sessionId ?? "").trim();
        const entry = activeSessions.get(sessionId);
        if (!entry) {
          respondError(id, -32004, `Unknown session "${sessionId}"`);
          return;
        }
        if (params.configId === "model" && typeof params.value === "string") {
          const modelRef = parseModelRef(params.value, rt.discoveredModels);
          if (modelRef) {
            await entry.conversation.configure({ model: modelRef }, rt.context);
            entry.modelRef = modelRef;
            const index = loadSessionIndex(indexPath);
            if (index[sessionId]) {
              index[sessionId].model = `${modelRef.provider}/${modelRef.modelId}`;
              index[sessionId].updatedAt = new Date().toISOString();
              saveSessionIndex(indexPath, index);
            }
          }
        }
        respond(id, { ok: true });
        return;
      }

      if (method === "session/cancel") {
        const rt = await ensureRuntime();
        const sessionId = String(params.sessionId ?? "").trim();
        const entry = activeSessions.get(sessionId);
        if (entry) {
          entry.cancelRequested = true;
          await entry.conversation.abort(rt.context);
        }
        if (id !== undefined) respond(id, { cancelled: true });
        return;
      }

      if (method === "session/prompt") {
        const rt = await ensureRuntime();
        const sessionId = String(params.sessionId ?? "").trim();
        const entry = activeSessions.get(sessionId);
        if (!entry) {
          respondError(id, -32004, `Unknown session "${sessionId}"`);
          return;
        }
        const text = extractPromptText(params.prompt);
        const isContinue = params.resume === true || (!text.trim() && entry.hasPendingWork);
        entry.hasPendingWork = false;
        entry.cancelRequested = false;

        let emittedText = "";
        let emittedThinking = "";
        const emittedToolStarts = new Set();
        const emittedToolResults = new Set();

        const watch = await entry.conversation.watch(rt.context);
        watch.start(async (call) => {
          if (call.kind !== "value") return;
          const live = call.value?.docs?.["pi.live"];
          const genMsg = live?.generation?.message;
          if (genMsg) {
            const fullThinking = extractThinkingText(genMsg);
            if (fullThinking.length > emittedThinking.length) {
              notifyUpdate(sessionId, {
                sessionUpdate: "agent_thought_chunk",
                content: { type: "text", text: fullThinking.slice(emittedThinking.length) },
              });
              emittedThinking = fullThinking;
            }
            const fullText = extractAssistantText(genMsg);
            if (fullText.length > emittedText.length) {
              notifyUpdate(sessionId, {
                sessionUpdate: "agent_message_chunk",
                content: { type: "text", text: fullText.slice(emittedText.length) },
              });
              emittedText = fullText;
            }
          }
          const tools = Array.isArray(live?.tools) ? live.tools : [];
          for (const slot of tools) {
            const callId = String(slot?.callId ?? "");
            if (!callId) continue;
            if (!emittedToolStarts.has(callId)) {
              emittedToolStarts.add(callId);
              notifyUpdate(sessionId, {
                sessionUpdate: "tool_call",
                toolCallId: callId,
                name: slot.name,
                status: slot.status,
              });
            }
            if (slot.status === "done" && !emittedToolResults.has(callId)) {
              emittedToolResults.add(callId);
              notifyUpdate(sessionId, {
                sessionUpdate: "tool_call_update",
                toolCallId: callId,
                name: slot.name,
                status: "completed",
                output: slot.output,
              });
            }
          }
        });

        try {
          const submission = await entry.conversation.submit(
            isContinue
              ? { type: "continue" }
              : { type: "input", content: text },
            rt.context,
          );
          const settled = await submission.wait(rt.context);

        if (
            settled.status === "done" &&
            (settled.type === "input" || settled.type === "continue") &&
            settled.answer &&
            rt.AssistantEntry
          ) {
            const answerEntry = await entry.conversation
              .commit((tx) => tx.entry(rt.AssistantEntry, settled.answer), rt.context)
              .catch(() => null);
            const finalText = extractAssistantText(answerEntry?.model?.[0]);
            if (finalText.length > emittedText.length) {
              notifyUpdate(sessionId, {
                sessionUpdate: "agent_message_chunk",
                content: { type: "text", text: finalText.slice(emittedText.length) },
              });
            }
          }

          const usageState = await rt.harness.usage(rt.context).catch(() => null);
          let inputTokens = 0;
          let outputTokens = 0;
          let cacheReadInputTokens = 0;
          let cacheCreationInputTokens = 0;
          let totalCostUsd = 0;
          if (usageState?.models && typeof usageState.models === "object") {
            for (const mUsage of Object.values(usageState.models)) {
              inputTokens += Number(mUsage?.input ?? 0);
              outputTokens += Number(mUsage?.output ?? 0);
              cacheReadInputTokens += Number(mUsage?.cacheRead ?? 0);
              cacheCreationInputTokens += Number(mUsage?.cacheWrite ?? 0);
              totalCostUsd += Number(mUsage?.cost?.total ?? 0);
            }
          }
          const wasCancelled =
            Boolean(entry.cancelRequested) ||
            settled.status === "aborted" ||
            settled.status === "cancelled" ||
            (settled.status === "unanswered" && /abort|cancel/i.test(String(settled.reason || "")));
          entry.cancelRequested = false;
          if (settled.status === "unanswered" && !wasCancelled) {
            respondError(id, -32000, `Pi durable run ended unanswered: ${settled.reason || "unknown"}`);
            return;
          }
          respond(id, {
            stopReason: wasCancelled ? "cancelled" : "end_turn",
            ...(usageState?.models
              ? {
                  usage: {
                    inputTokens,
                    outputTokens,
                    cacheReadInputTokens,
                    cacheCreationInputTokens,
                    ...(totalCostUsd > 0 ? { totalCostUsd } : {}),
                  },
                }
              : {}),
          });
        } finally {
          await watch.stop().catch(() => {});
        }
        return;
      }

      if (id !== undefined) {
        respondError(id, -32601, `Method not found: ${method}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (id !== undefined) {
        respondError(id, -32000, message);
      }
    }
  }

  async function close() {
    if (!runtimePromise) return;
    try {
      const rt = await runtimePromise;
      await rt.harness.close(rt.context);
    } catch {
      // ignore close errors
    }
  }

  return { handleMessage, close };
}

// CLI stdio entrypoint
const isMain = (() => {
  if (typeof process.argv[1] !== "string") return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(path.resolve(process.argv[1]));
  } catch {
    return fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
  }
})();

if (isMain) {
  const bridge = createPiBridge({
    send: (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`),
  });
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  const inFlight = new Set();
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: `Invalid JSON: ${String(err)}` } })}\n`,
      );
      return;
    }
    const task = bridge.handleMessage(parsed).finally(() => inFlight.delete(task));
    inFlight.add(task);
  });
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    void Promise.allSettled([...inFlight])
      .then(() => bridge.close())
      .finally(() => process.exit(0));
  };
  rl.on("close", shutdown);
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
