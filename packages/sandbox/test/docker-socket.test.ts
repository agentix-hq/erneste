import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, unlinkSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DockerHarnessManager } from "../src/docker-manager";
import {
  createDockerCommandRunner,
  demuxDockerStream,
  DockerSocketRunner,
  isRunningInContainer,
  resolveDockerSocketPath,
  shouldUseDockerSocket,
} from "../src/docker-socket";
import { HarnessAuth } from "../src/harness-auth";

function encodeDockerFrame(streamType: 1 | 2, text: string): Buffer {
  const payload = Buffer.from(text, "utf8");
  const header = Buffer.alloc(8);
  header[0] = streamType;
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

describe("Docker container & socket detection", () => {
  test("detects container environment via env, /.dockerenv, or cgroup", () => {
    expect(isRunningInContainer({ ERNESTE_IN_DOCKER: "1" }, () => false, () => "")).toBe(true);
    expect(isRunningInContainer({ ERNESTE_IN_DOCKER: "0" }, () => true, () => "docker")).toBe(false);
    expect(isRunningInContainer({}, (p) => p === "/.dockerenv", () => "")).toBe(true);
    expect(isRunningInContainer({}, () => false, () => "0::/docker/abc123")).toBe(true);
    expect(isRunningInContainer({}, () => false, () => "0::/user.slice")).toBe(false);
  });

  test("resolves socket path from ERNESTE_DOCKER_SOCKET, DOCKER_HOST, or default", () => {
    expect(
      resolveDockerSocketPath(
        { ERNESTE_DOCKER_SOCKET: "/custom/docker.sock" },
        (p) => p === "/custom/docker.sock",
      ),
    ).toBe("/custom/docker.sock");
    expect(
      resolveDockerSocketPath(
        { DOCKER_HOST: "unix:///run/podman.sock" },
        (p) => p === "/run/podman.sock",
      ),
    ).toBe("/run/podman.sock");
    expect(
      resolveDockerSocketPath({}, (p) => p === "/var/run/docker.sock"),
    ).toBe("/var/run/docker.sock");
    expect(resolveDockerSocketPath({}, () => false)).toBeNull();
  });

  test("prefers socket in container or when docker CLI is absent", () => {
    expect(
      shouldUseDockerSocket({ ERNESTE_IN_DOCKER: "1" }, () => false, () => true),
    ).toBe(true);
    expect(
      shouldUseDockerSocket({}, (p) => p === "/var/run/docker.sock", () => false),
    ).toBe(true);
    expect(
      shouldUseDockerSocket({ ERNESTE_IN_DOCKER: "0" }, () => true, () => true),
    ).toBe(false);
  });

  test("throws actionable error when in container without mounted Docker socket", () => {
    const dummyCli = { run: async () => ({ exitCode: 0, stdout: "", stderr: "" }) };
    expect(() =>
      createDockerCommandRunner(
        dummyCli,
        { ERNESTE_IN_DOCKER: "1" },
        () => false,
        () => false,
      ),
    ).toThrow(/Mount \/var\/run\/docker\.sock/);
  });

  test("demuxDockerStream separates stdout and stderr frames", () => {
    const buf = Buffer.concat([
      encodeDockerFrame(1, "hello "),
      encodeDockerFrame(2, "warn\n"),
      encodeDockerFrame(1, "world\n"),
    ]);
    const result = demuxDockerStream(new Uint8Array(buf));
    expect(result).toEqual({ stdout: "hello world\n", stderr: "warn\n" });
  });
});

describe("DockerSocketRunner over Unix socket", () => {
  let server: http.Server | null = null;
  let socketPath = "";

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
    if (socketPath && existsSync(socketPath)) {
      try {
        unlinkSync(socketPath);
      } catch {
        // ignore
      }
    }
  });

  test("manages networks, containers, and exec via Docker Engine Unix socket", async () => {
    socketPath = path.join(
      os.tmpdir(),
      `erneste-docker-mock-${Date.now()}-${Math.random().toString(16).slice(2)}.sock`,
    );

    const networks = new Map<string, { Name: string; Internal: boolean }>();
    const networkMembers = new Map<string, Set<string>>();
    const containers = new Map<
      string,
      { Id: string; Name: string; Status: string; CreateBody: any }
    >();
    const execs = new Map<string, { Cmd: string[]; Env?: string[] }>();

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url || "/", "http://localhost");
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const rawBody = Buffer.concat(chunks).toString("utf8");
      const jsonBody = rawBody ? JSON.parse(rawBody) : undefined;

      // GET /networks/:name
      if (req.method === "GET" && url.pathname.startsWith("/networks/")) {
        const name = decodeURIComponent(url.pathname.slice("/networks/".length));
        const net = networks.get(name);
        if (!net) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ message: `network ${name} not found` }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(net));
        return;
      }

      // POST /networks/create
      if (req.method === "POST" && url.pathname === "/networks/create") {
        networks.set(jsonBody.Name, {
          Name: jsonBody.Name,
          Internal: Boolean(jsonBody.Internal),
        });
        networkMembers.set(jsonBody.Name, new Set());
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ Id: `net-${jsonBody.Name}` }));
        return;
      }

      // POST /networks/:name/connect
      if (
        req.method === "POST" &&
        url.pathname.startsWith("/networks/") &&
        url.pathname.endsWith("/connect")
      ) {
        const netName = decodeURIComponent(
          url.pathname.slice("/networks/".length, -"/connect".length),
        );
        const members = networkMembers.get(netName) ?? new Set<string>();
        networkMembers.set(netName, members);
        if (members.has(jsonBody.Container)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              message: `endpoint with name ${jsonBody.Container} already exists in network ${netName}`,
            }),
          );
          return;
        }
        members.add(jsonBody.Container);
        res.writeHead(200);
        res.end();
        return;
      }

      // POST /containers/create
      if (req.method === "POST" && url.pathname === "/containers/create") {
        const name = url.searchParams.get("name") || "unnamed";
        const id = `cid-${name}`;
        containers.set(name, {
          Id: id,
          Name: name,
          Status: "created",
          CreateBody: jsonBody,
        });
        containers.set(id, containers.get(name)!);
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ Id: id }));
        return;
      }

      // POST /containers/:id/start
      if (
        req.method === "POST" &&
        url.pathname.startsWith("/containers/") &&
        url.pathname.endsWith("/start")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/containers/".length, -"/start".length),
        );
        const c = containers.get(id);
        if (c) c.Status = "running";
        res.writeHead(204);
        res.end();
        return;
      }

      // GET /containers/:name/json
      if (
        req.method === "GET" &&
        url.pathname.startsWith("/containers/") &&
        url.pathname.endsWith("/json")
      ) {
        const name = decodeURIComponent(
          url.pathname.slice("/containers/".length, -"/json".length),
        );
        const c = containers.get(name);
        if (!c) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ message: "No such container" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ Id: c.Id, State: { Status: c.Status } }));
        return;
      }

      // DELETE /containers/:name
      if (req.method === "DELETE" && url.pathname.startsWith("/containers/")) {
        const name = decodeURIComponent(
          url.pathname.slice("/containers/".length),
        );
        const c = containers.get(name);
        if (c) {
          containers.delete(c.Name);
          containers.delete(c.Id);
        }
        res.writeHead(204);
        res.end();
        return;
      }

      // POST /containers/:name/exec
      if (
        req.method === "POST" &&
        url.pathname.startsWith("/containers/") &&
        url.pathname.endsWith("/exec")
      ) {
        const execId = `exec-${execs.size + 1}`;
        execs.set(execId, { Cmd: jsonBody.Cmd, Env: jsonBody.Env });
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ Id: execId }));
        return;
      }

      // POST /exec/:id/start
      if (
        req.method === "POST" &&
        url.pathname.startsWith("/exec/") &&
        url.pathname.endsWith("/start")
      ) {
        res.writeHead(200, { "Content-Type": "application/vnd.docker.raw-stream" });
        res.end(encodeDockerFrame(1, "Logged in as test@example.com\n"));
        return;
      }

      // GET /exec/:id/json
      if (
        req.method === "GET" &&
        url.pathname.startsWith("/exec/") &&
        url.pathname.endsWith("/json")
      ) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ExitCode: 0 }));
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server!.listen(socketPath, resolve));

    const runner = new DockerSocketRunner(socketPath);
    const manager = new DockerHarnessManager({
      runner,
      proxyUrl: "http://127.0.0.1:8080",
      proxyHost: "erneste-self-id",
      selfContainerId: "erneste-self-id",
      addHostGateway: false,
      mcpUrl: "http://erneste-self-id:3001/api/mcp",
      images: {
        opencode: "erneste-opencode",
        antigravity: "erneste-antigravity",
        codex: "erneste-codex",
        fx: "erneste-fx",
        pi: "erneste-pi",
        claude: "erneste-claude",
      },
    });

    expect(await manager.getStatus("antigravity")).toBe("missing");

    const name = await manager.startInstance(
      "antigravity",
      "default",
      "/tmp/workspace",
    );
    expect(name).toBe("erneste-antigravity");
    expect(await manager.getStatus("antigravity")).toBe("running");

    const created = containers.get("erneste-antigravity")!.CreateBody;
    expect(created.Image).toBe("erneste-antigravity");
    expect(created.WorkingDir).toBe("/agents/default");
    expect(created.HostConfig.NetworkMode).toBe("erneste-internal");
    expect(created.HostConfig.Binds).toContain("erneste-auth-antigravity:/home/agent");
    expect(created.HostConfig.Binds).toContain("/tmp/workspace:/agents/default:ro");
    expect(created.HostConfig.ExtraHosts).toEqual([]);
    expect(created.Env).toContain("HTTP_PROXY=http://erneste-self-id:8080");
    expect(networkMembers.get("erneste-internal")?.has("erneste-self-id")).toBe(true);
    // Calling ensureNetwork again is idempotent even when already connected
    expect(await manager.ensureNetwork()).toBe("erneste-internal");

    const auth = new HarnessAuth(runner);
    const status = await auth.checkStatus("codex");
    expect(status.authenticated).toBe(true);
    expect(status.authStatus).toContain("Logged in as test@example.com");

    await manager.stopInstance("antigravity");
    expect(await manager.getStatus("antigravity")).toBe("missing");
  });

  test("parses --rm and --entrypoint for foreground docker run and waits for exit", async () => {
    socketPath = path.join(
      os.tmpdir(),
      `erneste-docker-entrypoint-${Date.now()}-${Math.random().toString(16).slice(2)}.sock`,
    );

    let capturedCreateBody: any = null;
    let waited = false;

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url || "/", "http://localhost");
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const rawBody = Buffer.concat(chunks).toString("utf8");
      const jsonBody = rawBody ? JSON.parse(rawBody) : undefined;

      if (req.method === "POST" && url.pathname === "/containers/create") {
        capturedCreateBody = jsonBody;
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ Id: "cid-init" }));
        return;
      }
      if (req.method === "POST" && url.pathname === "/containers/cid-init/start") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method === "POST" && url.pathname === "/containers/cid-init/wait") {
        waited = true;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ StatusCode: 0 }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server!.listen(socketPath, resolve));

    const runner = new DockerSocketRunner(socketPath);
    const res = await runner.run([
      "docker",
      "run",
      "--rm",
      "--entrypoint",
      "sh",
      "-v",
      "/tmp/auth/pi:/target",
      "erneste-pi",
      "-c",
      "cp -an /home/agent/. /target/ 2>/dev/null || true",
    ]);

    expect(res.exitCode).toBe(0);
    expect(capturedCreateBody.Image).toBe("erneste-pi");
    expect(capturedCreateBody.Entrypoint).toEqual(["sh"]);
    expect(capturedCreateBody.Cmd).toEqual([
      "-c",
      "cp -an /home/agent/. /target/ 2>/dev/null || true",
    ]);
    expect(capturedCreateBody.HostConfig.Binds).toEqual(["/tmp/auth/pi:/target"]);
    expect(capturedCreateBody.HostConfig.AutoRemove).toBe(true);
    expect(waited).toBe(true);
  });

  test("talks to real Docker daemon over /var/run/docker.sock when available", async () => {
    if (!existsSync("/var/run/docker.sock")) {
      return;
    }
    const runner = new DockerSocketRunner("/var/run/docker.sock");
    const res = await runner.run([
      "docker",
      "inspect",
      "--format",
      "{{.State.Status}}",
      "erneste-nonexistent-socket-test-container",
    ]);
    expect(res.exitCode).toBe(1);
  });
});
