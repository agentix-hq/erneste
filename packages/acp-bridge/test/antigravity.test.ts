import { describe, expect, test } from "bun:test";
import {
  AntigravityAdapter,
  MockAcpTransport,
  parseAntigravityQuotaStatus,
  parseAntigravityRunUsage,
  type StreamEvent,
} from "../src";

describe("parseAntigravityRunUsage", () => {
  test("parses camelCase token fields and preserves rawUsageJson", () => {
    const payload = {
      inputTokens: 1200,
      outputTokens: 350,
      cacheReadInputTokens: 400,
      cacheCreationInputTokens: 50,
      model: "gemini-2.5-pro",
      durationMs: 1850,
    };

    const result = parseAntigravityRunUsage(payload);
    expect(result).toEqual({
      inputTokens: 1200,
      outputTokens: 350,
      cacheReadTokens: 400,
      cacheWriteTokens: 50,
      model: "gemini-2.5-pro",
      durationMs: 1850,
      rawUsageJson: JSON.stringify(payload),
    });
  });

  test("parses snake_case token fields from a JSON string preserving original rawUsageJson", () => {
    const rawJson =
      '{"prompt_tokens": 500, "completion_tokens": 120, "cache_read_tokens": 80, "cache_write_tokens": 10, "model_id": "claude-sonnet-4", "duration_ms": 920}';

    const result = parseAntigravityRunUsage(rawJson);
    expect(result).toEqual({
      inputTokens: 500,
      outputTokens: 120,
      cacheReadTokens: 80,
      cacheWriteTokens: 10,
      model: "claude-sonnet-4",
      durationMs: 920,
      rawUsageJson: rawJson,
    });
  });

  test("parses Gemini usageMetadata token fields", () => {
    const payload = {
      usageMetadata: {
        promptTokenCount: 2048,
        candidatesTokenCount: 512,
        cachedContentTokenCount: 1024,
      },
      model: "gemini-2.5-flash",
    };

    const result = parseAntigravityRunUsage(payload);
    expect(result).toEqual({
      inputTokens: 2048,
      outputTokens: 512,
      cacheReadTokens: 1024,
      cacheWriteTokens: 0,
      model: "gemini-2.5-flash",
      rawUsageJson: JSON.stringify(payload),
    });
  });

  test("returns null for quota-only payloads and never conflates quota with per-run usage", () => {
    const quotaPayload = {
      command: {
        name: "usage",
        data: {
          groups: [
            {
              name: "Gemini",
              buckets: [
                {
                  label: "Gemini Pro",
                  window: "5h",
                  remaining_fraction: 0.82,
                  reset_time: "2026-12-11T15:00:00Z",
                },
              ],
            },
          ],
        },
      },
    };

    expect(parseAntigravityRunUsage(quotaPayload)).toBeNull();
    expect(parseAntigravityRunUsage(JSON.stringify(quotaPayload))).toBeNull();
    expect(
      parseAntigravityRunUsage({ remaining_fraction: 0.5, window: "daily" }),
    ).toBeNull();
    expect(parseAntigravityRunUsage("not json")).toBeNull();
    expect(parseAntigravityRunUsage(null)).toBeNull();
  });
});

describe("parseAntigravityQuotaStatus", () => {
  test("parses agy usage --json groups and buckets with clamping", () => {
    const raw = JSON.stringify({
      command: {
        data: {
          groups: [
            {
              name: "Gemini",
              buckets: [
                {
                  label: "Gemini 2.5 Pro",
                  window: "5h",
                  remaining_fraction: 0.75,
                  reset_time: "2026-12-11T14:00:00Z",
                },
                {
                  label: "Gemini 2.5 Flash",
                  window: "daily",
                  remaining_fraction: 1.25,
                },
              ],
            },
            {
              name: "Claude",
              buckets: [
                {
                  window: "weekly",
                  remaining_fraction: -0.1,
                  reset_time: "2026-12-18T00:00:00Z",
                },
              ],
            },
          ],
        },
      },
    });

    const fetchedAt = "2026-12-11T09:00:00Z";
    const status = parseAntigravityQuotaStatus(raw, fetchedAt);

    expect(status).toEqual({
      harness: "antigravity",
      summary:
        "Gemini 2.5 Pro: 75% remaining, Gemini 2.5 Flash: 100% remaining, Claude (weekly): 0% remaining",
      fetchedAt,
      windows: [
        {
          group: "Gemini",
          label: "Gemini 2.5 Pro",
          window: "5h",
          remainingPercent: 75,
          usedPercent: 25,
          resetsAt: "2026-12-11T14:00:00Z",
        },
        {
          group: "Gemini",
          label: "Gemini 2.5 Flash",
          window: "daily",
          remainingPercent: 100,
          usedPercent: 0,
        },
        {
          group: "Claude",
          label: "Claude (weekly)",
          window: "weekly",
          remainingPercent: 0,
          usedPercent: 100,
          resetsAt: "2026-12-18T00:00:00Z",
        },
      ],
    });
  });

  test("returns null for non-quota payloads", () => {
    expect(parseAntigravityQuotaStatus({ inputTokens: 100 })).toBeNull();
    expect(parseAntigravityQuotaStatus("{invalid")).toBeNull();
  });
});

describe("AntigravityAdapter", () => {
  test("handles session lifecycle, streaming, and emits usage with rawUsageJson", async () => {
    const usagePayload = {
      inputTokens: 900,
      outputTokens: 210,
      cacheReadTokens: 300,
      model: "gemini-2.5-pro",
    };

    const transport = new MockAcpTransport((msg, respond) => {
      if (msg.method === "initialize") {
        respond({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1 } });
      } else if (msg.method === "session/new") {
        respond({
          jsonrpc: "2.0",
          id: msg.id,
          result: { sessionId: "agy-sess-1" },
        });
      } else if (msg.method === "session/prompt") {
        respond({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: "agy-sess-1",
            update: {
              sessionUpdate: "agent_message_chunk",
              content: { text: "Hello from Antigravity" },
            },
          },
        });
        respond({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            stopReason: "end_turn",
            usage: usagePayload,
          },
        });
      }
    });

    const adapter = new AntigravityAdapter(transport, "/workspace");
    const sessionId = await adapter.startSession("/workspace");
    expect(sessionId).toBe("agy-sess-1");

    const events: StreamEvent[] = [];
    for await (const event of adapter.sendPrompt(sessionId, "hi")) {
      events.push(event);
    }

    expect(events).toEqual([
      { type: "text_delta", text: "Hello from Antigravity" },
      {
        type: "usage",
        usage: {
          inputTokens: 900,
          outputTokens: 210,
          cacheReadInputTokens: 300,
          model: "gemini-2.5-pro",
          rawUsageJson: JSON.stringify(usagePayload),
        },
      },
      { type: "done", reason: "end_turn" },
    ]);
  });

  test("queryQuotaStatus invokes agy usage --json via runner and parses result", async () => {
    const calls: string[][] = [];
    const adapter = new AntigravityAdapter();

    const status = await adapter.queryQuotaStatus(async (cmd) => {
      calls.push(cmd);
      return {
        exitCode: 0,
        stderr: "",
        stdout: JSON.stringify({
          command: {
            data: {
              groups: [
                {
                  name: "Gemini",
                  buckets: [
                    {
                      label: "Gemini Pro",
                      window: "5h",
                      remaining_fraction: 0.6,
                      reset_time: "2026-12-11T16:00:00Z",
                    },
                  ],
                },
              ],
            },
          },
        }),
      };
    });

    expect(calls).toEqual([["agy", "usage", "--json"]]);
    expect(status).not.toBeNull();
    expect(status?.harness).toBe("antigravity");
    expect(status?.windows).toEqual([
      {
        group: "Gemini",
        label: "Gemini Pro",
        window: "5h",
        remainingPercent: 60,
        usedPercent: 40,
        resetsAt: "2026-12-11T16:00:00Z",
      },
    ]);

    const failed = await adapter.queryQuotaStatus(async () => ({
      exitCode: 1,
      stdout: "",
      stderr: "not logged in",
    }));
    expect(failed).toBeNull();
  });
});
