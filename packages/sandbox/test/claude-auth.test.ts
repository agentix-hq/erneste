import { describe, expect, test } from "bun:test";
import { HarnessAuth, startInteractiveLogin, type CommandRunner } from "../src";

describe("Claude sandbox auth & usage", () => {
  test("login with API key writes erneste-api-key in erneste-claude", async () => {
    const calls: string[][] = [];
    const runner: CommandRunner = {
      async run(args) {
        calls.push(args);
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    };
    const auth = new HarnessAuth(runner);
    const res = await auth.login("claude", "sk-ant-test-123");
    expect(res.exitCode).toBe(0);
    expect(calls[0]).toContain("erneste-claude");
    expect(calls[0]).toContain("ANTHROPIC_API_KEY=sk-ant-test-123");
  });

  test("checkStatus detects API key auth mode", async () => {
    const runner: CommandRunner = {
      async run() {
        return { exitCode: 0, stdout: "API_KEY\n", stderr: "" };
      },
    };
    const auth = new HarnessAuth(runner);
    const status = await auth.checkStatus("claude");
    expect(status.authenticated).toBe(true);
    expect(status.authStatus).toContain("API Key");
  });

  test("checkStatus detects OAuth login and parses subscription quota windows", async () => {
    let step = 0;
    const runner: CommandRunner = {
      async run() {
        step += 1;
        if (step === 1) return { exitCode: 0, stdout: "NONE\n", stderr: "" };
        if (step === 2) return { exitCode: 0, stdout: "OAUTH_CREDS_PRESENT\n", stderr: "" };
        return {
          exitCode: 0,
          stdout: JSON.stringify({
            five_hour: { utilization: 42.4, resets_at: "2026-12-10T03:00:00Z" },
            seven_day: { utilization: 18.1, resets_at: "2026-12-15T00:00:00Z" },
          }),
          stderr: "",
        };
      },
    };
    const auth = new HarnessAuth(runner);
    const status = await auth.checkStatus("claude");
    expect(status.authenticated).toBe(true);
    expect(status.authStatus).toContain("OAuth");
    expect(status.usageLimits?.windows).toEqual([
      { label: "5h limit", usedPercent: 42, resetsAt: "2026-12-10T03:00:00Z" },
      { label: "Weekly limit", usedPercent: 18, resetsAt: "2026-12-15T00:00:00Z" },
    ]);
  });

  test("startInteractiveLogin spawns claude login inside container", async () => {
    let spawned: string[] = [];
    const session = startInteractiveLogin("claude", "erneste-claude", (cmd) => {
      spawned = cmd;
      return {
        stdin: { write() {}, flush() {} },
        stdout: new ReadableStream({ start(c) { c.close(); } }),
        stderr: new ReadableStream({ start(c) { c.close(); } }),
        exited: Promise.resolve(0),
        kill() {},
      };
    });
    expect(await session.exit).toBe(0);
    expect(spawned).toEqual(["docker", "exec", "-i", "erneste-claude", "claude", "login"]);
  });

  test("logout clears both API key and OAuth credentials", async () => {
    const calls: string[][] = [];
    const runner: CommandRunner = {
      async run(args) {
        calls.push(args);
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    };
    const auth = new HarnessAuth(runner);
    await auth.logout("claude");
    expect(calls[0]).toContain("erneste-claude");
    expect(calls[0].join(" ")).toContain("erneste-api-key");
    expect(calls[0].join(" ")).toContain(".credentials.json");
  });
});
