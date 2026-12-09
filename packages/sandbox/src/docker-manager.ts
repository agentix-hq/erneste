import { existsSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";

export type Harness = "opencode" | "antigravity" | "codex" | "fx" | "pi" | "claude";
export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}
export interface CommandRunner {
  run(args: string[]): Promise<CommandResult>;
}
export const defaultRunner: CommandRunner = {
  async run(args) {
    const p = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(p.stdout).text(),
      new Response(p.stderr).text(),
      p.exited,
    ]);
    return { stdout, stderr, exitCode };
  },
};
export class DockerHarnessManager {
  private activity = new Map<Harness, number>();
  private timer?: ReturnType<typeof setInterval>;
  constructor(
    private options: {
      runner?: CommandRunner;
      proxyUrl: string;
      proxyHost?: string;
      addHostGateway?: boolean;
      internalNetwork?: boolean;
      mcpUrl: string;
      images: Record<Harness, string>;
      idleTimeoutMs?: number;
    },
  ) {}
  private get runner() {
    return this.options.runner ?? defaultRunner;
  }
  private async docker(...args: string[]) {
    const r = await this.runner.run(["docker", ...args]);
    if (r.exitCode) throw new Error(r.stderr || `docker ${args[0]} failed`);
    return r.stdout.trim();
  }
  async ensureNetwork() {
    const internal = this.options.internalNetwork ?? true;
    const netName = internal ? "erneste-internal" : "erneste-sandbox";
    const r = await this.runner.run([
      "docker",
      "network",
      "inspect",
      netName,
    ]);
    if (r.exitCode)
      await this.docker(
        "network",
        "create",
        ...(internal ? ["--internal"] : []),
        netName,
      );
    else if (internal) {
      const info = JSON.parse(r.stdout);
      if (!info[0]?.Internal)
        throw new Error("erneste-internal is not internal");
    }
    return netName;
  }
  async startInstance(options: {
    harness: Harness;
    agentId: string;
    workspace: string;
  }): Promise<string>;
  async startInstance(
    harness: Harness,
    agentId: string,
    workspace: string,
  ): Promise<string>;
  async startInstance(
    first: Harness | { harness: Harness; agentId: string; workspace: string },
    id?: string,
    path?: string,
  ) {
    const { harness, agentId, workspace } =
      typeof first === "string"
        ? { harness: first, agentId: id!, workspace: path! }
        : first;
    if (!/^[a-zA-Z0-9_-]+$/.test(agentId)) throw new Error("Invalid agent ID");
    const netName = await this.ensureNetwork();
    const name = `erneste-${harness}`;
    const proxyHost = this.options.proxyHost ?? "host.docker.internal";
    const proxyUrl = new URL(this.options.proxyUrl);
    proxyUrl.hostname = proxyHost;
    await this.docker(
      "run",
      "-d",
      "--name",
      name,
      "--network",
      netName,
      ...(this.options.addHostGateway ?? true
        ? [`--add-host=${proxyHost}:host-gateway`]
        : []),
      "-v",
      `erneste-auth-${harness}:/home/agent`,
      "-v",
      `${workspace}:/agents/${agentId}`,
      "-w",
      `/agents/${agentId}`,
      "-e",
      "HOME=/home/agent",
      "-e",
      "XDG_CONFIG_HOME=/home/agent/.config",
      "-e",
      "XDG_DATA_HOME=/home/agent/.local/share",
      "-e",
      `HTTP_PROXY=${proxyUrl.toString().replace(/\/$/, "")}`,
      "-e",
      `HTTPS_PROXY=${proxyUrl.toString().replace(/\/$/, "")}`,
      "-e",
      `NO_PROXY=${proxyHost},localhost,127.0.0.1`,
      "-e",
      `ERNESTE_MCP_URL=${this.options.mcpUrl}`,
      this.options.images[harness],
    );
    this.touch(harness);
    if (harness === "codex" && !this.options.runner) {
      const localCodexAuth = join(os.homedir(), ".codex", "auth.json");
      if (existsSync(localCodexAuth)) {
        try {
          await this.docker("exec", name, "mkdir", "-p", "/home/agent/.codex");
          await this.docker("cp", localCodexAuth, `${name}:/home/agent/.codex/auth.json`);
        } catch {
          // Best-effort auto-sync of local Codex auth token
        }
      }
    }
    return name;
  }
  async stopInstance(harness: Harness) {
    await this.docker("rm", "-f", `erneste-${harness}`);
    this.activity.delete(harness);
  }
  async getStatus(harness: Harness) {
    const r = await this.runner.run([
      "docker",
      "inspect",
      "--format",
      "{{.State.Status}}",
      `erneste-${harness}`,
    ]);
    return r.exitCode ? "missing" : r.stdout.trim();
  }
  async listStatuses() {
    const harnesses: Harness[] = ["opencode", "antigravity", "codex", "fx"];
    const statuses = await Promise.all(
      harnesses.map(
        async (harness) => [harness, await this.getStatus(harness)] as const,
      ),
    );
    return Object.fromEntries(statuses) as Record<Harness, string>;
  }
  touch(harness: Harness) {
    this.activity.set(harness, Date.now());
  }
  startReaper(intervalMs = 60000) {
    if (!this.timer)
      this.timer = setInterval(() => {
        void this.reapIdle().catch(console.error);
      }, intervalMs);
  }
  stopReaper() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
  async reapIdle() {
    for (const [harness, last] of this.activity)
      if (Date.now() - last >= (this.options.idleTimeoutMs ?? 900000))
        await this.stopInstance(harness);
  }
}

export { DockerHarnessManager as DockerManager };
