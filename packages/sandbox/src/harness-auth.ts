import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  defaultRunner,
  type CommandRunner,
  type Harness,
} from "./docker-manager";
export async function loginHarness(
  harness: Harness,
  runner: CommandRunner = defaultRunner,
  connectionId?: string,
) {
  const commands: Record<Harness, string[]> = {
    antigravity: ["agy", "acp", "--login"],
    codex: ["codex", "login"],
    opencode: ["opencode", "auth", "login"],
    pi: ["pi", "login"],
    claude: ["claude", "login"],
    fx: [],
  };
  if (!commands[harness].length)
    throw new Error("fx requires API key configuration");
  const container = `erneste-${connectionId ?? harness}`;
  return runner.run([
    "docker",
    "exec",
    "-i",
    container,
    ...commands[harness],
  ]);
}

export interface HarnessUsageWindow {
  label: string;
  usedPercent?: number;
  resetsAt?: string;
}

export interface HarnessAuthInfo {
  authenticated: boolean;
  authStatus: string;
  usageLimits?: {
    summary?: string;
    windows?: HarnessUsageWindow[];
  };
}

export class HarnessAuth {
  private agyUsageCache = new Map<string, { fetchedAt: number; limits?: HarnessAuthInfo["usageLimits"] }>();
  private agyPollIntervalMs = new Map<string, number>();

  constructor(private runner: CommandRunner = defaultRunner) {}

  setAntigravityPollIntervalMinutes(minutes: number, connectionId = "antigravity") {
    this.agyPollIntervalMs.set(
      connectionId,
      minutes <= 0 ? Number.POSITIVE_INFINITY : minutes * 60 * 1000,
    );
    this.agyUsageCache.delete(connectionId);
  }

  clearAntigravityUsageCache(connectionId = "antigravity") {
    this.agyUsageCache.delete(connectionId);
  }

  private async fetchAntigravityUsage(connectionId = "antigravity"): Promise<HarnessAuthInfo["usageLimits"]> {
    const now = Date.now();
    const cached = this.agyUsageCache.get(connectionId);
    const pollMs = this.agyPollIntervalMs.get(connectionId) ?? 5 * 60 * 1000;
    if (cached && now - cached.fetchedAt < pollMs) {
      return cached.limits;
    }
    try {
      const usageRes = await this.runner.run([
        "docker",
        "exec",
        "-e",
        "GODEBUG=http2client=0",
        `erneste-${connectionId}`,
        "agy",
        "usage",
        "--json",
      ]);
      if (usageRes.exitCode === 0 && usageRes.stdout.trim()) {
        const parsed = JSON.parse(usageRes.stdout) as {
          command?: {
            data?: {
              groups?: Array<{
                name?: string;
                buckets?: Array<{
                  name?: string;
                  window?: string;
                  remaining_fraction?: number;
                  reset_time?: string;
                }>;
              }>;
            };
          };
        };
        const groups = parsed.command?.data?.groups ?? [];
        const windows: NonNullable<HarnessAuthInfo["usageLimits"]>["windows"] = [];
        for (const group of groups) {
          const groupName = group.name || "Antigravity";
          for (const bucket of group.buckets ?? []) {
            if (typeof bucket.remaining_fraction !== "number") continue;
            const windowLabel =
              bucket.window === "weekly"
                ? "Weekly"
                : bucket.window === "5h"
                  ? "5-hour"
                  : bucket.name || "Limit";
            windows.push({
              label: `${groupName} · ${windowLabel}`,
              usedPercent: Math.max(0, Math.min(100, Math.round((1 - bucket.remaining_fraction) * 100))),
              resetsAt: bucket.reset_time,
            });
          }
        }
        const limits: HarnessAuthInfo["usageLimits"] | undefined = windows.length
          ? { summary: "Antigravity Quota", windows }
          : undefined;
        this.agyUsageCache.set(connectionId, { fetchedAt: now, limits });
        return limits;
      }
    } catch {
      // ignore usage fetch failures
    }
    return this.agyUsageCache.get(connectionId)?.limits;
  }

  async checkStatus(harness: Harness, connectionId?: string): Promise<HarnessAuthInfo> {
    const id = connectionId ?? harness;
    const container = `erneste-${id}`;
    if (harness === "antigravity") {
      const res = await this.runner.run([
        "docker",
        "exec",
        container,
        "sh",
        "-c",
        "GODEBUG=http2client=0 agy models 2>&1",
      ]);
      const output = (res.stdout || res.stderr || "").trim();
      const authenticated =
        res.exitCode === 0 &&
        output.length > 0 &&
        !/not logged in|unauthenticated|login required|sign in/i.test(output);
      const usageLimits = authenticated ? await this.fetchAntigravityUsage(id) : undefined;
      return {
        authenticated,
        authStatus: authenticated
          ? "Logged in to Antigravity"
          : output || "Not logged in — run Sign in to authenticate with Google",
        usageLimits,
      };
    }
    if (harness === "codex") {
      const res = await this.runner.run([
        "docker",
        "exec",
        container,
        "codex",
        "login",
        "status",
      ]);
      const output = (res.stdout || res.stderr || "").trim();
      const authenticated =
        res.exitCode === 0 && /logged in/i.test(output) && !/not logged in/i.test(output);
      let usageLimits: HarnessAuthInfo["usageLimits"];
      if (authenticated) {
        try {
          const usageRes = await this.runner.run([
            "docker",
            "exec",
            container,
            "sh",
            "-c",
            `node -e '
              const fs = require("fs");
              const auth = JSON.parse(fs.readFileSync("/home/agent/.codex/auth.json", "utf8"));
              const token = auth?.tokens?.access_token;
              if (!token) process.exit(0);
              fetch("https://chatgpt.com/backend-api/wham/usage", {
                headers: { Authorization: "Bearer " + token, "User-Agent": "codex-cli" }
              }).then(r => r.ok ? r.json() : null).then(d => {
                if (d) console.log(JSON.stringify(d));
              }).catch(() => {});
            '`,
          ]);
          if (usageRes.exitCode === 0 && usageRes.stdout.trim()) {
            const data = JSON.parse(usageRes.stdout.trim());
            const windows: HarnessUsageWindow[] = [];
            const rl = data?.rate_limit;
            if (rl?.primary_window) {
              windows.push({
                label: "5h limit",
                usedPercent: Number(rl.primary_window.used_percent ?? 0),
                resetsAt: rl.primary_window.reset_at
                  ? new Date(rl.primary_window.reset_at * 1000).toISOString()
                  : undefined,
              });
            }
            if (rl?.secondary_window) {
              windows.push({
                label: "Weekly limit",
                usedPercent: Number(rl.secondary_window.used_percent ?? 0),
                resetsAt: rl.secondary_window.reset_at
                  ? new Date(rl.secondary_window.reset_at * 1000).toISOString()
                  : undefined,
              });
            }
            if (windows.length || data?.plan_type) {
              usageLimits = {
                summary: data?.plan_type ? `Plan: ${data.plan_type}` : undefined,
                windows,
              };
            }
          }
        } catch {
          // Best-effort usage limit fetch
        }
      }
      return {
        authenticated,
        authStatus: output || (authenticated ? "Logged in" : "Not logged in"),
        usageLimits,
      };
    }
    if (harness === "pi") {
      const res = await this.runner.run([
        "docker",
        "exec",
        container,
        "sh",
        "-c",
        "test -s /home/agent/.pi/auth.json && echo 'Authenticated (Pi sandbox)' || echo 'Not logged in'",
      ]);
      const output = (res.stdout || res.stderr || "").trim();
      const authenticated = res.exitCode === 0 && /authenticated/i.test(output);
      return {
        authenticated,
        authStatus: output || (authenticated ? "Authenticated" : "Not logged in"),
      };
    }
    if (harness === "claude") {
      const apiKeyRes = await this.runner.run([
        "docker",
        "exec",
        container,
        "sh",
        "-c",
        "test -s /home/agent/.claude/erneste-api-key && echo 'API_KEY' || echo 'NONE'",
      ]);
      if (apiKeyRes.exitCode === 0 && apiKeyRes.stdout.trim() === "API_KEY") {
        return {
          authenticated: true,
          authStatus: "Authenticated (Anthropic API Key)",
        };
      }
      const oauthRes = await this.runner.run([
        "docker",
        "exec",
        container,
        "sh",
        "-c",
        "(claude auth status 2>&1 || true); test -s /home/agent/.claude/.credentials.json && echo 'OAUTH_CREDS_PRESENT'",
      ]);
      const output = (oauthRes.stdout || oauthRes.stderr || "").trim();
      const authenticated =
        (/logged in|authenticated|OAUTH_CREDS_PRESENT/i.test(output) &&
          !/not logged in|unauthenticated/i.test(output)) ||
        output.includes("OAUTH_CREDS_PRESENT");
      let usageLimits: HarnessAuthInfo["usageLimits"];
      if (authenticated) {
        try {
          const usageRes = await this.runner.run([
            "docker",
            "exec",
            container,
            "sh",
            "-c",
            `node -e '
              const fs = require("fs");
              const p = "/home/agent/.claude/.credentials.json";
              if (!fs.existsSync(p)) process.exit(0);
              const creds = JSON.parse(fs.readFileSync(p, "utf8"));
              const token = creds?.claudeAiOauth?.accessToken;
              if (!token) process.exit(0);
              fetch("https://api.anthropic.com/api/oauth/usage", {
                headers: { Authorization: "Bearer " + token, "anthropic-beta": "oauth-2025-04-20" }
              }).then(r => r.ok ? r.json() : null).then(d => {
                if (d) console.log(JSON.stringify(d));
              }).catch(() => {});
            '`,
          ]);
          if (usageRes.exitCode === 0 && usageRes.stdout.trim()) {
            const data = JSON.parse(usageRes.stdout.trim());
            const windows: HarnessUsageWindow[] = [];
            if (typeof data?.five_hour?.utilization === "number") {
              windows.push({
                label: "5h limit",
                usedPercent: Math.max(0, Math.min(100, Math.round(data.five_hour.utilization))),
                resetsAt: data.five_hour.resets_at ?? undefined,
              });
            }
            if (typeof data?.seven_day?.utilization === "number") {
              windows.push({
                label: "Weekly limit",
                usedPercent: Math.max(0, Math.min(100, Math.round(data.seven_day.utilization))),
                resetsAt: data.seven_day.resets_at ?? undefined,
              });
            }
            if (windows.length) {
              usageLimits = {
                summary: "Claude Subscription Quota",
                windows,
              };
            }
          }
        } catch {
          // Best-effort OAuth quota fetch
        }
      }
      return {
        authenticated,
        authStatus: authenticated
          ? "Authenticated (Claude OAuth)"
          : "Not logged in — run Sign in (OAuth) or provide an Anthropic API key",
        usageLimits,
      };
    }
    return { authenticated: false, authStatus: "Login status unavailable" };
  }

  async login(harness: Harness, apiKey?: string, connectionId?: string) {
    const id = connectionId ?? harness;
    const container = `erneste-${id}`;
    if (harness === "fx") {
      if (!apiKey) throw new Error("fx requires an API key");
      return this.runner.run([
        "docker",
        "exec",
        "-i",
        "-e",
        `FX_API_KEY=${apiKey}`,
        container,
        "fx",
      ]);
    }
    if (harness === "codex" && this.runner === defaultRunner && id === "codex") {
      const localCodexAuth = path.join(os.homedir(), ".codex", "auth.json");
      if (existsSync(localCodexAuth)) {
        await this.runner.run(["docker", "exec", container, "mkdir", "-p", "/home/agent/.codex"]);
        const cp = await this.runner.run(["docker", "cp", localCodexAuth, `${container}:/home/agent/.codex/auth.json`]);
        if (cp.exitCode === 0) {
          return { exitCode: 0, stdout: "Authenticated using local ~/.codex/auth.json", stderr: "" };
        }
      }
    }
    if (harness === "pi" && apiKey) {
      return this.runner.run([
        "docker",
        "exec",
        "-i",
        "-e",
        `PI_API_KEY=${apiKey}`,
        container,
        "sh",
        "-c",
        `mkdir -p /home/agent/.pi && node -e 'const fs=require("fs"); fs.writeFileSync("/home/agent/.pi/auth.json", JSON.stringify({ apiKey: process.env.PI_API_KEY }, null, 2));'`,
      ]);
    }
    if (harness === "claude" && apiKey) {
      return this.runner.run([
        "docker",
        "exec",
        "-i",
        "-e",
        `ANTHROPIC_API_KEY=${apiKey}`,
        container,
        "sh",
        "-c",
        `mkdir -p /home/agent/.claude && node -e 'const fs=require("fs"); fs.writeFileSync("/home/agent/.claude/erneste-api-key", process.env.ANTHROPIC_API_KEY || "", { mode: 0o600 });'`,
      ]);
    }
    return loginHarness(harness, this.runner, id);
  }

  async logout(harness: Harness, connectionId?: string) {
    const id = connectionId ?? harness;
    const container = `erneste-${id}`;
    if (harness === "codex") {
      return this.runner.run([
        "docker",
        "exec",
        container,
        "sh",
        "-c",
        "codex logout 2>/dev/null || true; rm -f /home/agent/.codex/auth.json",
      ]);
    }
    if (harness === "antigravity") {
      this.agyUsageCache.delete(id);
      return this.runner.run([
        "docker",
        "exec",
        container,
        "sh",
        "-c",
        "rm -rf /home/agent/.config/agy /home/agent/.gemini /home/agent/.local/share/antigravity-cli",
      ]);
    }
    if (harness === "opencode") {
      return this.runner.run([
        "docker",
        "exec",
        container,
        "sh",
        "-c",
        "opencode auth logout 2>/dev/null || true",
      ]);
    }
    if (harness === "pi") {
      return this.runner.run([
        "docker",
        "exec",
        container,
        "sh",
        "-c",
        "rm -f /home/agent/.pi/auth.json",
      ]);
    }
    if (harness === "claude") {
      return this.runner.run([
        "docker",
        "exec",
        container,
        "sh",
        "-c",
        "claude logout 2>/dev/null || true; rm -f /home/agent/.claude/erneste-api-key /home/agent/.claude/.credentials.json",
      ]);
    }
    return { exitCode: 0, stdout: "", stderr: "" };
  }
}
