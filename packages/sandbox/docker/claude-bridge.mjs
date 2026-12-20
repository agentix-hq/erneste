#!/usr/bin/env node
/**
 * In-container NDJSON bridge for @anthropic-ai/claude-agent-sdk.
 * Runs inside erneste-claude via `docker exec -i erneste-claude node /usr/local/bin/erneste-claude-bridge.mjs`.
 *
 * Enforces:
 * - Strict MCP-only tool boundary (all Claude Code built-in tools disabled)
 * - Zero-ToS-Violation additive Identity Layer (never overwrites native system prompt)
 * - Per-turn usage reporting from SDK `result` messages
 */
import { existsSync, readFileSync } from "node:fs";
import readline from "node:readline";

const BUILTIN_TOOLS_DISABLED = [
  "Bash",
  "Read",
  "Write",
  "Edit",
  "MultiEdit",
  "Glob",
  "Grep",
  "WebFetch",
  "WebSearch",
  "NotebookEdit",
  "TodoWrite",
  "Task",
];

// Load optional API key stored by HarnessAuth.login("claude", apiKey)
const API_KEY_PATH = "/home/agent/.claude/erneste-api-key";
if (!process.env.ANTHROPIC_API_KEY && existsSync(API_KEY_PATH)) {
  try {
    const key = readFileSync(API_KEY_PATH, "utf8").trim();
    if (key) process.env.ANTHROPIC_API_KEY = key;
  } catch {
    // ignore read failure
  }
}

function send(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

const activeAborts = new Map();
let sdkModule = null;

async function getSdk() {
  if (!sdkModule) {
    sdkModule = await import("@anthropic-ai/claude-agent-sdk");
  }
  return sdkModule;
}

const sessions = new Map();

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch (err) {
    send({ type: "error", message: `Invalid JSON: ${String(err)}` });
    return;
  }

  const id = req.id;

  if (req.type === "health") {
    try {
      await getSdk();
      send({ id, type: "health_ok" });
    } catch (err) {
      send({ id, type: "error", message: String(err) });
    }
    return;
  }

  if (req.type === "start_session") {
    const sessionId = req.sessionId || `claude-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    sessions.set(sessionId, {
      cwd: req.cwd || process.cwd(),
      mcpServers: req.mcpServers || [],
      model: req.model,
      sdkSessionId: undefined,
    });
    send({ id, type: "session_started", sessionId });
    return;
  }

  if (req.type === "set_model") {
    const session = sessions.get(req.sessionId);
    if (session) session.model = req.model;
    send({ id, type: "model_set", sessionId: req.sessionId, model: req.model });
    return;
  }

  if (req.type === "cancel") {
    if (req.sessionId && activeAborts.has(req.sessionId)) {
      activeAborts.get(req.sessionId).abort();
      activeAborts.delete(req.sessionId);
    } else if (!req.sessionId) {
      for (const controller of activeAborts.values()) {
        controller.abort();
      }
      activeAborts.clear();
    }
    send({ id, type: "cancelled" });
    return;
  }

  if (req.type === "prompt") {
    const session = sessions.get(req.sessionId) || {
      cwd: req.cwd || process.cwd(),
      mcpServers: req.mcpServers || [],
      model: req.model,
      sdkSessionId: undefined,
    };
    const controller = new AbortController();
    if (req.sessionId) {
      activeAborts.set(req.sessionId, controller);
    }

    try {
      const { query } = await getSdk();
      const mcpServers = {};
      for (const srv of session.mcpServers || []) {
        const headers = {};
        for (const h of srv.headers || []) headers[h.name] = h.value;
        mcpServers[srv.name] = {
          type: "http",
          url: srv.url,
          headers,
        };
      }

      const options = {
        cwd: session.cwd,
        abortController: controller,
        tools: [],
        disallowedTools: BUILTIN_TOOLS_DISABLED,
        mcpServers,
        includePartialMessages: true,
        ...(session.model ? { model: session.model } : {}),
        ...(session.sdkSessionId ? { resume: session.sdkSessionId } : {}),
      };

      for await (const msg of query({ prompt: req.prompt, options })) {
        if (msg?.session_id && !session.sdkSessionId) {
          session.sdkSessionId = msg.session_id;
        }
        if (msg?.type === "stream_event" && msg.event) {
          const ev = msg.event;
          if (ev.type === "content_block_delta") {
            if (ev.delta?.type === "text_delta" && ev.delta.text) {
              send({ id, type: "text_delta", text: ev.delta.text });
            } else if (ev.delta?.type === "thinking_delta" && ev.delta.thinking) {
              send({ id, type: "thinking_delta", text: ev.delta.thinking });
            }
          }
        } else if (msg?.type === "assistant" && Array.isArray(msg.message?.content)) {
          for (const block of msg.message.content) {
            if (block.type === "tool_use") {
              send({
                id,
                type: "tool_call_start",
                toolCallId: block.id || `tool-${Date.now()}`,
                data: { name: block.name, input: block.input },
              });
            }
          }
        } else if (msg?.type === "user" && Array.isArray(msg.message?.content)) {
          for (const block of msg.message.content) {
            if (block.type === "tool_result") {
              send({
                id,
                type: "tool_call_result",
                toolCallId: block.tool_use_id || `tool-${Date.now()}`,
                data: { content: block.content, isError: block.is_error },
              });
            }
          }
        } else if (msg?.type === "result") {
          const usage = msg.usage || {};
          send({
            id,
            type: "usage",
            usage: {
              inputTokens: Number(usage.input_tokens ?? 0),
              outputTokens: Number(usage.output_tokens ?? 0),
              cacheReadInputTokens: Number(usage.cache_read_input_tokens ?? 0),
              cacheCreationInputTokens: Number(usage.cache_creation_input_tokens ?? 0),
              totalCostUsd: typeof msg.total_cost_usd === "number" ? msg.total_cost_usd : undefined,
              durationMs: typeof msg.duration_ms === "number" ? msg.duration_ms : undefined,
              model: session.model,
            },
          });
          if (msg.is_error) {
            send({ id, type: "error", message: msg.result || "Claude Agent SDK error" });
          } else {
            send({ id, type: "done", reason: msg.subtype || "end_turn" });
          }
        }
      }
    } catch (err) {
      if (controller.signal.aborted) {
        send({ id, type: "done", reason: "cancelled" });
      } else {
        send({ id, type: "error", message: err instanceof Error ? err.message : String(err) });
      }
    } finally {
      if (req.sessionId && activeAborts.get(req.sessionId) === controller) {
        activeAborts.delete(req.sessionId);
      }
    }
  }
});
