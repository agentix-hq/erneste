import { describe, expect, test } from "bun:test";
import { ClaudeAdapter, createDefaultRegistry, type StreamEvent, type Transport } from "../src";

class MockClaudeBridgeTransport implements Transport {
  sent: Record<string, unknown>[] = [];
  private listeners = new Set<(line: string) => void>();

  write(line: string) {
    const req = JSON.parse(line) as Record<string, unknown>;
    this.sent.push(req);
    const id = req.id;

    queueMicrotask(() => {
      if (req.type === "health") {
        this.emit({ id, type: "health_ok" });
      } else if (req.type === "start_session") {
        this.emit({ id, type: "session_started", sessionId: "claude-sess-1" });
      } else if (req.type === "set_model") {
        this.emit({ id, type: "model_set", sessionId: req.sessionId, model: req.model });
      } else if (req.type === "cancel") {
        this.emit({ id, type: "cancelled" });
      } else if (req.type === "prompt") {
        this.emit({ id, type: "thinking_delta", text: "planning..." });
        this.emit({ id, type: "tool_call_start", toolCallId: "tc-1", data: { name: "search_tools", input: { q: "notes" } } });
        this.emit({ id, type: "tool_call_result", toolCallId: "tc-1", data: { content: "[]" } });
        this.emit({ id, type: "text_delta", text: "Hello from Claude" });
        this.emit({
          id,
          type: "usage",
          usage: {
            inputTokens: 120,
            outputTokens: 45,
            cacheReadInputTokens: 30,
            totalCostUsd: 0.0021,
            durationMs: 850,
            model: "claude-sonnet-4-5",
          },
        });
        this.emit({ id, type: "done", reason: "end_turn" });
      }
    });
  }

  onLine(listener: (line: string) => void) {
    this.listeners.add(listener);
  }

  close() {}

  private emit(msg: unknown) {
    const line = JSON.stringify(msg);
    for (const listener of this.listeners) listener(line);
  }
}

describe("ClaudeAdapter", () => {
  test("is registered in default registry and lists Claude models", async () => {
    const registry = createDefaultRegistry();
    const adapter = registry.get("claude");
    expect(adapter).toBeDefined();
    expect(adapter?.harness).toBe("claude");
    const models = await adapter!.listModels();
    expect(models.length).toBeGreaterThan(0);
    expect(models.some((m) => m.id.includes("claude"))).toBe(true);
  });

  test("handles session lifecycle, streaming events, usage, and cancel", async () => {
    const transport = new MockClaudeBridgeTransport();
    const adapter = new ClaudeAdapter(transport);

    expect(await adapter.healthCheck()).toBe(true);

    const sessionId = await adapter.startSession("/agents/a1", [
      { name: "erneste", type: "http", url: "http://host.docker.internal:3001/api/mcp" },
    ]);
    expect(sessionId).toBe("claude-sess-1");

    await adapter.setModel(sessionId, "claude-sonnet-4-5");

    const events: StreamEvent[] = [];
    for await (const ev of adapter.sendPrompt(sessionId, "Hi")) {
      events.push(ev);
    }

    expect(events.map((e) => e.type)).toEqual([
      "thinking_delta",
      "tool_call_start",
      "tool_call_result",
      "text_delta",
      "usage",
      "done",
    ]);

    const usageEvent = events.find((e) => e.type === "usage");
    expect(usageEvent && usageEvent.type === "usage" ? usageEvent.usage.inputTokens : 0).toBe(120);
    expect(usageEvent && usageEvent.type === "usage" ? usageEvent.usage.totalCostUsd : 0).toBe(0.0021);

    await adapter.cancel(sessionId);
    expect(transport.sent.some((m) => m.type === "cancel" && m.sessionId === sessionId)).toBe(true);
  });
});
