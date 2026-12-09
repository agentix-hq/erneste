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
) {
  const commands: Record<Harness, string[]> = {
    antigravity: ["agy", "acp", "--login"],
    codex: ["codex", "login"],
    opencode: ["opencode", "auth", "login"],
    pi: ["pi", "login"],
    fx: [],
  };
  if (!commands[harness].length)
    throw new Error("fx requires API key configuration");
  return runner.run([
    "docker",
    "exec",
    "-i",
    `erneste-${harness}`,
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
  constructor(private runner: CommandRunner = defaultRunner) {}

  async checkStatus(harness: Harness): Promise<HarnessAuthInfo> {
    if (harness === "antigravity") {
      const res = await this.runner.run([
        "docker",
        "exec",
        "erneste-antigravity",
        "sh",
        "-c",
        "GODEBUG=http2client=0 agy models 2>&1",
      ]);
      const output = (res.stdout || res.stderr || "").trim();
      const authenticated =
        res.exitCode === 0 &&
        output.length > 0 &&
        !/not logged in|unauthenticated|login required|sign in/i.test(output);
      return {
        authenticated,
        authStatus: authenticated
          ? "Logged in to Antigravity"
          : output || "Not logged in — run Sign in to authenticate with Google",
      };
    }
    if (harness === "codex") {
      const res = await this.runner.run([
        "docker",
        "exec",
        "erneste-codex",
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
            "erneste-codex",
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
        "erneste-pi",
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
    return { authenticated: false, authStatus: "Login status unavailable" };
  }

  async login(harness: Harness, apiKey?: string) {
    if (harness === "fx") {
      if (!apiKey) throw new Error("fx requires an API key");
      return this.runner.run([
        "docker",
        "exec",
        "-i",
        "-e",
        `FX_API_KEY=${apiKey}`,
        "erneste-fx",
        "fx",
      ]);
    }
    if (harness === "codex" && this.runner === defaultRunner) {
      const localCodexAuth = path.join(os.homedir(), ".codex", "auth.json");
      if (existsSync(localCodexAuth)) {
        await this.runner.run(["docker", "exec", "erneste-codex", "mkdir", "-p", "/home/agent/.codex"]);
        const cp = await this.runner.run(["docker", "cp", localCodexAuth, "erneste-codex:/home/agent/.codex/auth.json"]);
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
        "erneste-pi",
        "sh",
        "-c",
        `mkdir -p /home/agent/.pi && node -e 'const fs=require("fs"); fs.writeFileSync("/home/agent/.pi/auth.json", JSON.stringify({ apiKey: process.env.PI_API_KEY }, null, 2));'`,
      ]);
    }
    return loginHarness(harness, this.runner);
  }

  async logout(harness: Harness) {
    if (harness === "codex") {
      return this.runner.run([
        "docker",
        "exec",
        "erneste-codex",
        "sh",
        "-c",
        "codex logout 2>/dev/null || true; rm -f /home/agent/.codex/auth.json",
      ]);
    }
    if (harness === "antigravity") {
      return this.runner.run([
        "docker",
        "exec",
        "erneste-antigravity",
        "sh",
        "-c",
        "rm -rf /home/agent/.config/agy /home/agent/.gemini /home/agent/.local/share/antigravity-cli",
      ]);
    }
    if (harness === "opencode") {
      return this.runner.run([
        "docker",
        "exec",
        "erneste-opencode",
        "sh",
        "-c",
        "opencode auth logout 2>/dev/null || true",
      ]);
    }
    if (harness === "pi") {
      return this.runner.run([
        "docker",
        "exec",
        "erneste-pi",
        "sh",
        "-c",
        "rm -f /home/agent/.pi/auth.json",
      ]);
    }
    return { exitCode: 0, stdout: "", stderr: "" };
  }
}
