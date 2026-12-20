import { StdioTransport, type Transport } from "../acp-client";
import type {
  HarnessAdapter,
  HarnessModel,
  McpServerConfig,
  StreamEvent,
  UsageMetrics,
} from "../types";

export const CLAUDE_MODEL_CATALOG: HarnessModel[] = [
  { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5" },
  { id: "claude-opus-4-5", name: "Claude Opus 4.5" },
  { id: "claude-haiku-4-5", name: "Claude Haiku 4.5" },
];

export class ClaudeAdapter implements HarnessAdapter {
  readonly id = "claude";
  readonly harness = "claude" as const;
  private transport?: Transport;
  private requestCounter = 0;
  private listeners = new Set<(msg: Record<string, unknown>) => void>();

  constructor(
    private transportInput?: Transport | (() => Transport),
    private defaultCwd = process.cwd(),
  ) {}

  private ensureTransport(): Transport {
    if (this.transport) return this.transport;
    const created =
      typeof this.transportInput === "function"
        ? this.transportInput()
        : (this.transportInput ??
          new StdioTransport(["node", "/usr/local/bin/erneste-claude-bridge.mjs"]));
    created.onLine((line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const raw = JSON.parse(trimmed);
        if (raw && typeof raw === "object") {
          for (const listener of this.listeners) {
            listener(raw as Record<string, unknown>);
          }
        }
      } catch {
        // ignore non-JSON lines
      }
    });
    this.transport = created;
    return created;
  }

  private nextId() {
    this.requestCounter += 1;
    return `claude-req-${this.requestCounter}`;
  }

  private async request(
    payload: Record<string, unknown>,
    expectedType: string,
    timeoutMs = 15_000,
  ): Promise<Record<string, unknown>> {
    const transport = this.ensureTransport();
    const id = this.nextId();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(onMsg);
        reject(new Error(`Claude bridge request timed out (${String(payload.type)})`));
      }, timeoutMs);
      const onMsg = (msg: Record<string, unknown>) => {
        if (msg.id !== id) return;
        if (msg.type === expectedType) {
          clearTimeout(timer);
          this.listeners.delete(onMsg);
          resolve(msg);
        } else if (msg.type === "error") {
          clearTimeout(timer);
          this.listeners.delete(onMsg);
          reject(new Error(String(msg.message ?? "Claude bridge error")));
        }
      };
      this.listeners.add(onMsg);
      transport.write(JSON.stringify({ ...payload, id }));
    });
  }

  async startSession(cwd: string, mcpServers?: McpServerConfig[]): Promise<string> {
    const res = await this.request(
      {
        type: "start_session",
        cwd,
        mcpServers: mcpServers ?? [],
      },
      "session_started",
    );
    return String(res.sessionId);
  }

  async setModel(sessionId: string, modelId: string): Promise<void> {
    await this.request(
      {
        type: "set_model",
        sessionId,
        model: modelId,
      },
      "model_set",
    );
  }

  async *sendPrompt(sessionId: string, prompt: string): AsyncIterable<StreamEvent> {
    const transport = this.ensureTransport();
    const id = this.nextId();
    const queue: StreamEvent[] = [];
    let notify: (() => void) | null = null;
    let finished = false;

    const push = (event: StreamEvent) => {
      queue.push(event);
      if (event.type === "done" || event.type === "error") {
        finished = true;
      }
      const fn = notify;
      notify = null;
      fn?.();
    };

    const onMsg = (msg: Record<string, unknown>) => {
      if (msg.id !== id) return;
      switch (msg.type) {
        case "text_delta":
          push({ type: "text_delta", text: String(msg.text ?? "") });
          break;
        case "thinking_delta":
          push({ type: "thinking_delta", text: String(msg.text ?? "") });
          break;
        case "tool_call_start":
          push({
            type: "tool_call_start",
            id: String(msg.toolCallId ?? ""),
            data: msg.data,
          });
          break;
        case "tool_call_result":
          push({
            type: "tool_call_result",
            id: String(msg.toolCallId ?? ""),
            data: msg.data,
          });
          break;
        case "usage":
          if (msg.usage && typeof msg.usage === "object") {
            push({ type: "usage", usage: msg.usage as UsageMetrics });
          }
          break;
        case "done":
          push({ type: "done", reason: msg.reason ? String(msg.reason) : undefined });
          break;
        case "error":
          push({ type: "error", message: String(msg.message ?? "Claude bridge error") });
          break;
      }
    };

    this.listeners.add(onMsg);
    try {
      transport.write(JSON.stringify({ type: "prompt", id, sessionId, prompt }));
      while (!finished || queue.length > 0) {
        if (queue.length === 0) {
          await new Promise<void>((resolve) => {
            notify = resolve;
          });
        }
        while (queue.length > 0) {
          yield queue.shift()!;
        }
      }
    } finally {
      this.listeners.delete(onMsg);
    }
  }

  async cancel(sessionId: string): Promise<void> {
    if (!this.transport) return;
    try {
      await this.request({ type: "cancel", sessionId }, "cancelled", 5_000);
    } catch {
      // best-effort cancel
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.request({ type: "health" }, "health_ok", 5_000);
      return true;
    } catch {
      return false;
    }
  }

  async listModels(): Promise<HarnessModel[]> {
    return CLAUDE_MODEL_CATALOG;
  }
}
