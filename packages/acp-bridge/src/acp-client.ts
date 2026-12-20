import {
  DEFAULT_DOCKER_SOCKET,
  DockerSocketClient,
  resolveDockerSocketPath,
  shouldUseDockerSocket,
} from "../../sandbox/src/docker-socket";
import type { McpServerConfig, StreamEvent, UsageMetrics } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNum(
  obj: Record<string, unknown>,
  keys: string[],
): number | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
      return val;
    }
  }
  return undefined;
}

function readStr(
  obj: Record<string, unknown>,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

function extractUsageMetrics(payload: unknown): UsageMetrics | null {
  if (!isRecord(payload)) return null;

  const nestedKeys = ["usage", "tokenUsage", "usageMetadata", "metrics"];
  let rawPayload: Record<string, unknown> = payload;
  let container: Record<string, unknown> = payload;

  for (const key of nestedKeys) {
    const candidate = payload[key];
    if (isRecord(candidate)) {
      rawPayload = candidate;
      container = candidate;
      break;
    }
  }

  const inputTokens = readNum(container, [
    "inputTokens",
    "input_tokens",
    "promptTokens",
    "prompt_tokens",
    "promptTokenCount",
  ]);
  const outputTokens = readNum(container, [
    "outputTokens",
    "output_tokens",
    "completionTokens",
    "completion_tokens",
    "candidatesTokenCount",
  ]);
  const cacheReadInputTokens = readNum(container, [
    "cacheReadInputTokens",
    "cache_read_input_tokens",
    "cacheReadTokens",
    "cache_read_tokens",
    "cachedReadTokens",
    "cachedContentTokenCount",
    "cachedTokens",
    "cached_tokens",
  ]);
  const cacheCreationInputTokens = readNum(container, [
    "cacheCreationInputTokens",
    "cache_creation_input_tokens",
    "cacheWriteTokens",
    "cache_write_tokens",
  ]);

  if (
    inputTokens === undefined &&
    outputTokens === undefined &&
    cacheReadInputTokens === undefined &&
    cacheCreationInputTokens === undefined
  ) {
    return null;
  }

  const totalCostUsd = readNum(container, [
    "totalCostUsd",
    "total_cost_usd",
    "costUsd",
    "cost_usd",
  ]);
  const durationMs =
    readNum(container, ["durationMs", "duration_ms"]) ??
    readNum(payload, ["durationMs", "duration_ms"]);
  const model =
    readStr(container, ["model", "modelId", "model_id", "modelName", "model_name"]) ??
    readStr(payload, ["model", "modelId", "model_id", "modelName", "model_name"]);

  return {
    inputTokens: inputTokens ?? 0,
    outputTokens: outputTokens ?? 0,
    ...(cacheReadInputTokens !== undefined ? { cacheReadInputTokens } : {}),
    ...(cacheCreationInputTokens !== undefined
      ? { cacheCreationInputTokens }
      : {}),
    ...(totalCostUsd !== undefined ? { totalCostUsd } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(model !== undefined ? { model } : {}),
    rawUsageJson: JSON.stringify(rawPayload),
  };
}
export interface AcpTransport {
  write(line: string): void;
  onLine(callback: (line: string) => void): void;
  close?(): void;
  onExit?(callback: (error: Error) => void): void;
}
export class MockAcpTransport implements AcpTransport {
  private listener: (line: string) => void = () => {};
  constructor(
    private handler: (message: any, respond: (message: any) => void) => void,
  ) {}
  write(line: string) {
    this.handler(JSON.parse(line), (message) =>
      this.listener(JSON.stringify(message)),
    );
  }
  onLine(callback: (line: string) => void) {
    this.listener = callback;
  }
}
export interface SubprocessHandle {
  stdin: { write(data: string): unknown; flush(): unknown };
  stdout: ReadableStream<Uint8Array>;
  exited: Promise<number>;
  kill(): unknown;
}
export class SubprocessAcpTransport implements AcpTransport {
  private listener: (line: string) => void = () => {};
  private process: SubprocessHandle;
  private exitListeners: Array<(error: Error) => void> = [];
  private exitError?: Error;
  constructor(commandOrProcess: string[] | SubprocessHandle) {
    this.process = Array.isArray(commandOrProcess)
      ? (Bun.spawn(commandOrProcess, {
          stdin: "pipe",
          stdout: "pipe",
          stderr: "inherit",
        }) as SubprocessHandle)
      : commandOrProcess;
    void this.read().catch(() => {});
    void this.process.exited.then((code) => {
      this.exitError = new Error(`ACP subprocess exited with code ${code}`);
      for (const listener of this.exitListeners) listener(this.exitError);
    });
  }
  private async read() {
    const reader = this.process.stdout.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let i: number;
      while ((i = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 1);
        if (line.trim()) this.listener(line);
      }
    }
  }
  onExit(callback: (error: Error) => void) {
    this.exitListeners.push(callback);
    if (this.exitError) callback(this.exitError);
  }
  write(line: string) {
    if (this.exitError) throw this.exitError;
    this.process.stdin.write(line + "\n");
    this.process.stdin.flush();
  }
  onLine(callback: (line: string) => void) {
    this.listener = callback;
  }
  close() {
    this.process.kill();
  }
}
export class DockerExecAcpTransport extends SubprocessAcpTransport {
  constructor(containerName: string, command: string[]) {
    if (shouldUseDockerSocket()) {
      const socketPath = resolveDockerSocketPath();
      if (!socketPath) {
        throw new Error(
          `Erneste is running inside a Docker container, but no Docker socket was found at ${process.env.ERNESTE_DOCKER_SOCKET || DEFAULT_DOCKER_SOCKET}. Mount /var/run/docker.sock into the container (or set ERNESTE_DOCKER_SOCKET / DOCKER_HOST) to manage sandboxes.`,
        );
      }
      super(new DockerSocketClient(socketPath).execInteractive(containerName, command));
    } else {
      super(["docker", "exec", "-i", containerName, ...command]);
    }
  }
}
export class AcpClient {
  private nextId = 0;
  private exitError?: Error;
  private pending = new Map<
    number,
    { resolve: (v: any) => void; reject: (e: Error) => void }
  >();
  private streams = new Map<string, (event: StreamEvent) => void>();
  constructor(private transport: AcpTransport) {
    transport.onLine((line) => this.receive(line));
    transport.onExit?.((error) => {
      this.exitError = error;
      for (const request of this.pending.values()) request.reject(error);
      this.pending.clear();
    });
  }
  private receive(line: string) {
    let msg: any;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (typeof msg.id === "number" && !msg.method) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      msg.error
        ? p.reject(new Error(msg.error.message))
        : p.resolve(msg.result);
      return;
    }
    if (
      (typeof msg.id === "number" || typeof msg.id === "string") &&
      msg.method === "session/request_permission"
    ) {
      const options = Array.isArray(msg.params?.options)
        ? msg.params.options
        : [];
      const selected =
        options.find(
          (o: any) => o?.kind === "allow_once" || o?.kind === "allow_always",
        ) ?? options[0];
      try {
        this.transport.write(
          JSON.stringify({
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              outcome: selected?.optionId
                ? { outcome: "selected", optionId: selected.optionId }
                : { outcome: "cancelled" },
            },
          }),
        );
      } catch {
        // ignore write errors on closed transport
      }
      return;
    }
    if (msg.method !== "session/update") return;
    const update = msg.params?.update;
    const emit = this.streams.get(msg.params?.sessionId);
    if (!emit || !update) return;
    switch (update.sessionUpdate) {
      case "agent_message_chunk":
        emit({ type: "text_delta", text: update.content?.text ?? "" });
        break;
      case "agent_thought_chunk":
        emit({ type: "thinking_delta", text: update.content?.text ?? "" });
        break;
      case "tool_call":
        emit({ type: "tool_call_start", id: update.toolCallId, data: update });
        break;
      case "tool_call_update":
        emit({ type: "tool_call_result", id: update.toolCallId, data: update });
        break;
      case "session_info_update":
        if (typeof update.title === "string" && update.title.trim()) {
          emit({ type: "session_title", title: update.title.trim() });
        }
        break;
      case "usage":
      case "usage_update":
      case "token_usage":
      case "metrics": {
        const usage = extractUsageMetrics(update);
        if (usage) emit({ type: "usage", usage });
        return;
      }
    }
    if (
      isRecord(update) &&
      ("usage" in update ||
        "tokenUsage" in update ||
        "usageMetadata" in update ||
        "metrics" in update)
    ) {
      const usage = extractUsageMetrics(update);
      if (usage) emit({ type: "usage", usage });
    }
  }
  request(method: string, params: unknown): Promise<any> {
    if (this.exitError) return Promise.reject(this.exitError);
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.transport.write(
          JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        );
      } catch (e) {
        this.pending.delete(id);
        reject(e);
      }
    });
  }
  async healthCheck(): Promise<boolean> {
    try {
      await this.initialize();
      return true;
    } catch {
      return false;
    }
  }
  initialize() {
    return this.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: {},
    });
  }
  async startSession(cwd: string, mcpServers: McpServerConfig[] = []) {
    const result = await this.request("session/new", { cwd, mcpServers });
    return result.sessionId as string;
  }
  async resumeSession(
    sessionId: string,
    cwd: string,
    mcpServers: McpServerConfig[] = [],
  ) {
    const result = await this.request("session/resume", {
      sessionId,
      cwd,
      mcpServers,
    });
    return {
      sessionId: String(result?.sessionId ?? sessionId),
      resumed: Boolean(result?.resumed ?? true),
      hasPendingWork: Boolean(result?.hasPendingWork),
    };
  }
  async setConfigOption(sessionId: string, configId: string, value: string) {
    return this.request("session/set_config_option", {
      sessionId,
      configId,
      value,
    });
  }
  async cancel(sessionId: string) {
    if (this.exitError) return;
    try {
      this.transport.write(
        JSON.stringify({
          jsonrpc: "2.0",
          method: "session/cancel",
          params: { sessionId },
        }),
      );
    } catch {
      // ignore write errors on closed transport
    }
  }
  async *prompt(sessionId: string, text: string): AsyncIterable<StreamEvent> {
    if (this.streams.has(sessionId))
      throw new Error("Session already has an active prompt");
    const queue: StreamEvent[] = [];
    let wake: (() => void) | undefined;
    let finished = false;
    const emit = (event: StreamEvent) => {
      queue.push(event);
      wake?.();
    };
    this.streams.set(sessionId, emit);
    void this.request("session/prompt", {
      sessionId,
      prompt: [{ type: "text", text }],
    })
      .then(
        (result) => {
          const usage = extractUsageMetrics(result);
          if (usage) emit({ type: "usage", usage });
          emit({ type: "done", reason: result?.stopReason });
        },
        (error) =>
          emit({ type: "error", message: String(error.message ?? error) }),
      )
      .finally(() => {
        finished = true;
        wake?.();
      });
    try {
      while (!finished || queue.length) {
        if (queue.length) yield queue.shift()!;
        else
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        wake = undefined;
      }
    } finally {
      this.streams.delete(sessionId);
    }
  }
}

export type Transport = AcpTransport;
export {
  MockAcpTransport as MockTransport,
  SubprocessAcpTransport as StdioTransport,
};
