import { test, expect } from "bun:test";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { EgressProxy, generateIdentityLayer, DockerManager } from "../src";

test("proxy allows gateway and rejects other hosts", async () => {
  const upstream = Bun.serve({ port: 0, fetch: () => new Response("ok") });
  const proxy = new EgressProxy({
    allowedDomains: [],
    gateway: { host: "127.0.0.1", port: upstream.port! },
  });
  const port = await proxy.start();
  try {
    const allowed = await fetch(`http://127.0.0.1:${upstream.port}/`, {
      proxy: `http://127.0.0.1:${port}`,
    });
    expect(await allowed.text()).toBe("ok");
    const blocked = await fetch("http://example.com/", {
      proxy: `http://127.0.0.1:${port}`,
    });
    expect(blocked.status).toBe(403);
  } finally {
    await proxy.stop();
    upstream.stop();
  }
});
test("proxy allows explicit host:port entries and blocks other ports", async () => {
  const upstream = Bun.serve({ port: 0, fetch: () => new Response("provider-ok") });
  const proxy = new EgressProxy({
    allowedDomains: [`127.0.0.1:${upstream.port}`],
    gateway: { host: "gateway.internal", port: 3001 },
  });
  const port = await proxy.start();
  try {
    const allowed = await fetch(`http://127.0.0.1:${upstream.port}/v1/models`, {
      proxy: `http://127.0.0.1:${port}`,
    });
    expect(allowed.status).toBe(200);
    expect(await allowed.text()).toBe("provider-ok");
    const wrongPort = await fetch(`http://127.0.0.1:${upstream.port === 8081 ? 8082 : 8081}/`, {
      proxy: `http://127.0.0.1:${port}`,
    });
    expect(wrongPort.status).toBe(403);
  } finally {
    await proxy.stop();
    upstream.stop();
  }
});
test("identity tiers filter hints and skills", async () => {
  const root = await mkdtemp(
    join(process.cwd(), "packages/sandbox/test/identity-"),
  );
  try {
    for (const tier of ["compact", "standard", "full"] as const) {
      const path = await generateIdentityLayer({
        root,
        agentId: tier,
        tier,
        instructions: "base",
        conciseHints: "concise",
        detailedHints: "detail",
        skills: [
          { name: "core", content: "core" },
          { name: "extra", content: "extra", tier: "full" },
        ],
      });
      const text = await readFile(join(path, "AGENTS.md"), "utf8");
      expect(text.includes("concise")).toBe(tier !== "compact");
      expect(text.includes("detail")).toBe(tier === "full");
      expect((await readdir(join(path, ".skills"))).length).toBe(
        tier === "compact" ? 0 : tier === "standard" ? 1 : 2,
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("docker command includes isolation and mounts", async () => {
  const calls: string[][] = [];
  const runner = {
    async run(args: string[]) {
      calls.push(args);
      return {
        exitCode: args[1] === "network" && args[2] === "inspect" ? 1 : 0,
        stdout: "",
        stderr: "",
      };
    },
  };
  const manager = new DockerManager({
    runner,
    proxyUrl: "http://proxy:8080",
    mcpUrl: "http://gateway:3000",
    images: {
      opencode: "image",
      codex: "image",
      antigravity: "image",
      fx: "image",
      pi: "image",
      claude: "image",
    },
  });
  await manager.startInstance("opencode", "agent", "/workspace");
  const netCreateCall = calls.find((c) => c[1] === "network" && c[2] === "create");
  const runCall = calls.find((c) => c[1] === "run");
  expect(netCreateCall).toContain("--internal");
  expect(runCall).toContain("erneste-auth-opencode:/home/agent");
  expect(runCall).toContain("--add-host=host.docker.internal:host-gateway");
  expect(runCall).toContain("HOME=/home/agent");
  expect(runCall).toContain("XDG_CONFIG_HOME=/home/agent/.config");
  expect(runCall).toContain("XDG_DATA_HOME=/home/agent/.local/share");
  expect(runCall).toContain("/workspace:/agents/agent:ro");
  expect(runCall).toContain("HTTP_PROXY=http://host.docker.internal:8080");
  const custom = new DockerManager({
    runner,
    proxyUrl: "http://proxy:8080",
    proxyHost: "proxy.example",
    addHostGateway: false,
    mcpUrl: "http://gateway:3000",
    images: { opencode: "image", codex: "image", antigravity: "image", fx: "image", pi: "image", claude: "image" },
  });
  await custom.startInstance("fx", "agent", "/workspace");
  const customRun = calls.at(-1)!;
  expect(customRun).toContain("HTTP_PROXY=http://proxy.example:8080");
  expect(customRun.some((arg) => arg.startsWith("--add-host="))).toBe(false);
  expect(customRun).toContain("erneste-auth-fx:/home/agent");
});

test("CONNECT tunnels allowed destinations and blocks others", async () => {
  const net = await import("node:net");
  const upstream = net.createServer((socket) => socket.pipe(socket));
  await new Promise<void>((resolve) =>
    upstream.listen(0, "127.0.0.1", resolve),
  );
  const upstreamPort = (upstream.address() as import("node:net").AddressInfo)
    .port;
  const blocked: string[] = [];
  const proxy = new EgressProxy({
    allowedDomains: [],
    gateway: { host: "127.0.0.1", port: upstreamPort },
    onBlocked: (message) => blocked.push(message),
  });
  const port = await proxy.start();
  const connect = (target: string) =>
    new Promise<string>((resolve, reject) => {
      const socket = net.connect(port, "127.0.0.1", () =>
        socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`),
      );
      socket.once("data", (data) => {
        resolve(data.toString());
        socket.destroy();
      });
      socket.on("error", reject);
    });
  try {
    expect(await connect(`127.0.0.1:${upstreamPort}`)).toContain(
      "200 Connection Established",
    );
    expect(await connect("example.com:443")).toContain("403 Forbidden");
    expect(blocked).toHaveLength(1);
  } finally {
    await proxy.stop();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});

test("idle reaper and native authentication construct container commands", async () => {
  const { HarnessAuth } = await import("../src");
  const calls: string[][] = [];
  const runner = {
    async run(args: string[]) {
      calls.push(args);
      return {
        exitCode: 0,
        stdout: args[1] === "network" ? '[{"Internal":true}]' : "running",
        stderr: "",
      };
    },
  };
  const manager = new DockerManager({
    runner,
    proxyUrl: "http://proxy:8080",
    mcpUrl: "http://gateway:3000",
    images: {
      opencode: "image",
      codex: "image",
      antigravity: "image",
      fx: "image",
      pi: "image",
      claude: "image",
    },
    idleTimeoutMs: 0,
  });
  await manager.startInstance({
    harness: "codex",
    agentId: "agent",
    workspace: "/workspace",
  });
  await manager.reapIdle();
  expect(calls).toContainEqual(["docker", "rm", "-f", "erneste-codex"]);
  const auth = new HarnessAuth(runner);
  await auth.login("antigravity");
  await auth.login("codex");
  await auth.login("opencode");
  await auth.login("fx", "test-key");
  expect(calls).toContainEqual([
    "docker",
    "exec",
    "-i",
    "erneste-antigravity",
    "agy",
    "acp",
    "--login",
  ]);
  expect(calls).toContainEqual([
    "docker",
    "exec",
    "-i",
    "erneste-codex",
    "codex",
    "login",
  ]);
  expect(calls).toContainEqual([
    "docker",
    "exec",
    "-i",
    "erneste-opencode",
    "opencode",
    "auth",
    "login",
  ]);
  expect(calls).toContainEqual([
    "docker",
    "exec",
    "-i",
    "-e",
    "FX_API_KEY=test-key",
    "erneste-fx",
    "fx",
  ]);
});

test("HarnessAuth.checkStatus reports OpenCode ready with free models even without provider auth", async () => {
  const { HarnessAuth } = await import("../src");
  const freeOnlyAuth = new HarnessAuth({
    async run() {
      return { exitCode: 0, stdout: JSON.stringify({ ok: true, providers: [] }), stderr: "" };
    },
  });
  const freeStatus = await freeOnlyAuth.checkStatus("opencode");
  expect(freeStatus.authenticated).toBe(true);
  expect(freeStatus.authStatus).toMatch(/free models/i);

  const withProviderAuth = new HarnessAuth({
    async run() {
      return {
        exitCode: 0,
        stdout: JSON.stringify({ ok: true, providers: ["openai", "anthropic"] }),
        stderr: "",
      };
    },
  });
  const providerStatus = await withProviderAuth.checkStatus("opencode");
  expect(providerStatus.authenticated).toBe(true);
  expect(providerStatus.authStatus).toContain("openai, anthropic");
});

test("buildDockerRunArgs uses bind-mounted authDir when provided and named volume otherwise", async () => {
  const { buildDockerRunArgs } = await import("../src");
  const base = {
    name: "erneste-antigravity",
    netName: "erneste-internal",
    proxyHost: "host.docker.internal",
    proxyUrl: "http://host.docker.internal:8080",
    connectionId: "antigravity",
    agentId: "default",
    identityDir: "/data/agents/default",
    mcpUrl: "http://erneste:3001/mcp",
    image: "erneste-antigravity",
  };

  const withVolume = buildDockerRunArgs(base);
  expect(withVolume).toContain("erneste-auth-antigravity:/home/agent");

  const withBindDir = buildDockerRunArgs({
    ...base,
    authDir: "/srv/erneste-data/sandbox-auth/antigravity",
  });
  expect(withBindDir).toContain("/srv/erneste-data/sandbox-auth/antigravity:/home/agent");
  expect(withBindDir).not.toContain("erneste-auth-antigravity:/home/agent");
});

test("startInstance removes stale exited container before docker run", async () => {
  const calls: string[][] = [];
  const runner = {
    async run(args: string[]) {
      calls.push(args);
      if (args[1] === "network" && args[2] === "inspect") {
        return { exitCode: 0, stdout: '[{"Internal":true}]', stderr: "" };
      }
      if (args[1] === "inspect") {
        return { exitCode: 0, stdout: "exited\n", stderr: "" };
      }
      return { exitCode: 0, stdout: "", stderr: "" };
    },
  };
  const manager = new DockerManager({
    runner,
    proxyUrl: "http://proxy:8080",
    mcpUrl: "http://gateway:3000",
    images: {
      opencode: "image",
      codex: "image",
      antigravity: "image",
      fx: "image",
      pi: "image",
      claude: "image",
    },
  });

  const name = await manager.startInstance("antigravity", "agent", "/workspace");
  expect(name).toBe("erneste-antigravity");
  const rmIndex = calls.findIndex(
    (c) => c[1] === "rm" && c[2] === "-f" && c[3] === "erneste-antigravity",
  );
  const runIndex = calls.findIndex((c) => c[1] === "run");
  expect(rmIndex).toBeGreaterThan(-1);
  expect(runIndex).toBeGreaterThan(rmIndex);
});

test("startInstance reuses already-running container without recreating", async () => {
  const calls: string[][] = [];
  const runner = {
    async run(args: string[]) {
      calls.push(args);
      if (args[1] === "network" && args[2] === "inspect") {
        return { exitCode: 0, stdout: '[{"Internal":true}]', stderr: "" };
      }
      if (args[1] === "inspect") {
        return { exitCode: 0, stdout: "running\n", stderr: "" };
      }
      return { exitCode: 0, stdout: "", stderr: "" };
    },
  };
  const manager = new DockerManager({
    runner,
    proxyUrl: "http://proxy:8080",
    mcpUrl: "http://gateway:3000",
    images: {
      opencode: "image",
      codex: "image",
      antigravity: "image",
      fx: "image",
      pi: "image",
      claude: "image",
    },
  });

  const name = await manager.startInstance("antigravity", "agent", "/workspace");
  expect(name).toBe("erneste-antigravity");
  expect(calls.some((c) => c[1] === "rm")).toBe(false);
  expect(calls.some((c) => c[1] === "run")).toBe(false);
});
