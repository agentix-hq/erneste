import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import {
  buildDockerRunArgs,
  DockerHarnessManager,
  WorkspaceManager,
  type CommandRunner,
} from "../src/index";

describe("WorkspaceManager", () => {
  let tmpDir: string;
  let outsideDir: string;
  let manager: WorkspaceManager;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(os.tmpdir(), "erneste-ws-test-"));
    outsideDir = mkdtempSync(join(os.tmpdir(), "erneste-ws-outside-"));
    manager = new WorkspaceManager({ dataDir: tmpDir });
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
    rmSync(outsideDir, { recursive: true, force: true });
  });

  describe("ID validation", () => {
    const invalidIds = [
      "",
      ".",
      "..",
      "../escape",
      "a/b",
      "a\\b",
      "proj\0id",
      "proj id",
      "proj$id",
    ];

    for (const badId of invalidIds) {
      test(`rejects invalid ownerId: ${JSON.stringify(badId)}`, () => {
        expect(() => manager.getWorkspacePath("project", badId)).toThrow();
        expect(() => manager.ensureWorkspace("session", badId)).toThrow();
      });
    }

    test("accepts valid ownerIds", () => {
      expect(manager.getWorkspacePath("project", "proj_123-abc.v1")).toBe(
        join(tmpDir, "workspaces", "projects", "proj_123-abc.v1"),
      );
      expect(manager.getWorkspacePath("session", "sess-01")).toBe(
        join(tmpDir, "workspaces", "sessions", "sess-01"),
      );
    });
  });

  describe("path containment", () => {
    test("rejects traversal, absolute paths, and null bytes", () => {
      manager.ensureWorkspace("project", "p1");

      expect(() => manager.resolveSafePath("project", "p1", "")).toThrow();
      expect(() => manager.resolveSafePath("project", "p1", "../secret.txt")).toThrow();
      expect(() => manager.resolveSafePath("project", "p1", "a/../../b")).toThrow();
      expect(() => manager.resolveSafePath("project", "p1", "/etc/passwd")).toThrow();
      expect(() => manager.resolveSafePath("project", "p1", "\\windows\\system32")).toThrow();
      expect(() => manager.resolveSafePath("project", "p1", "file\0.txt")).toThrow();
    });

    test("rejects symlink pointing outside workspace", () => {
      const wsPath = manager.ensureWorkspace("project", "p1");
      const outsideFile = join(outsideDir, "secret.txt");
      writeFileSync(outsideFile, "top-secret");

      symlinkSync(outsideFile, join(wsPath, "leak.txt"));
      expect(() => manager.resolveSafePath("project", "p1", "leak.txt")).toThrow();
      expect(() => manager.readFile("project", "p1", "leak.txt")).toThrow();

      // Symlinked directory pointing outside workspace (for a new file write)
      symlinkSync(outsideDir, join(wsPath, "escape-dir"));
      expect(() => manager.resolveSafePath("project", "p1", "escape-dir/new.txt")).toThrow();
      expect(() => manager.writeFile("project", "p1", "escape-dir/new.txt", "nope")).toThrow();
    });

    test("listFiles skips symlinks pointing outside workspace", () => {
      const wsPath = manager.ensureWorkspace("project", "p1");
      const outsideFile = join(outsideDir, "secret.txt");
      writeFileSync(outsideFile, "top-secret");

      manager.writeFile("project", "p1", "safe.txt", "hello");
      symlinkSync(outsideFile, join(wsPath, "leak.txt"));

      const files = manager.listFiles("project", "p1");
      expect(files.map((f) => f.path)).toEqual(["safe.txt"]);
    });
  });

  describe("file lifecycle (project and session scopes)", () => {
    for (const scope of ["project", "session"] as const) {
      test(`write, list, read, delete lifecycle for ${scope} scope`, () => {
        const ownerId = `${scope}-1`;

        // Empty list before workspace exists
        expect(manager.listFiles(scope, ownerId)).toEqual([]);

        // Write files (root + nested)
        const entry1 = manager.writeFile(scope, ownerId, "notes.md", "# Hello");
        expect(entry1.path).toBe("notes.md");
        expect(entry1.name).toBe("notes.md");
        expect(entry1.size).toBe(7);
        expect(entry1.mimeType).toBe("text/markdown");
        expect(entry1.scope).toBe(scope);
        expect(entry1.ownerId).toBe(ownerId);

        const entry2 = manager.writeFile(
          scope,
          ownerId,
          "src/data.json",
          Buffer.from('{"ok":true}'),
        );
        expect(entry2.path).toBe("src/data.json");
        expect(entry2.mimeType).toBe("application/json");

        // List files
        const listed = manager.listFiles(scope, ownerId);
        expect(listed.map((f) => f.path)).toEqual(["notes.md", "src/data.json"]);

        // Read file
        const read = manager.readFile(scope, ownerId, "src/data.json");
        expect(read.buffer.toString("utf8")).toBe('{"ok":true}');
        expect(read.size).toBe(11);
        expect(read.mimeType).toBe("application/json");
        expect(read.name).toBe("data.json");

        // Reject deleting a directory
        expect(() => manager.deleteFile(scope, ownerId, "src")).toThrow(
          /Cannot delete a directory/,
        );

        // Delete file
        expect(manager.deleteFile(scope, ownerId, "notes.md")).toBe(true);
        expect(manager.deleteFile(scope, ownerId, "notes.md")).toBe(false);
        expect(manager.listFiles(scope, ownerId).map((f) => f.path)).toEqual([
          "src/data.json",
        ]);

        // Remove workspace
        const wsPath = manager.getWorkspacePath(scope, ownerId);
        expect(existsSync(wsPath)).toBe(true);
        manager.removeWorkspace(scope, ownerId);
        expect(existsSync(wsPath)).toBe(false);
      });
    }
  });
});

describe("docker-manager workspace mount args", () => {
  test("mounts workspaceDir at /workspace (rw) with -w /workspace, separate from Identity Layer", () => {
    const args = buildDockerRunArgs({
      name: "erneste-opencode",
      netName: "erneste-internal",
      proxyHost: "host.docker.internal",
      proxyUrl: "http://host.docker.internal:8080/",
      addHostGateway: true,
      connectionId: "opencode",
      agentId: "agent-1",
      identityDir: "/data/agents/agent-1",
      workspaceDir: "/data/workspaces/projects/proj-1",
      mcpUrl: "http://host.docker.internal:3001/mcp",
      image: "erneste/opencode:latest",
    });

    // Identity Layer mount is preserved separately
    const identityIdx = args.indexOf("/data/agents/agent-1:/agents/agent-1:ro");
    expect(identityIdx).toBeGreaterThan(0);
    expect(args[identityIdx - 1]).toBe("-v");

    // Workspace mount is /workspace:rw
    const wsIdx = args.indexOf("/data/workspaces/projects/proj-1:/workspace:rw");
    expect(wsIdx).toBeGreaterThan(0);
    expect(args[wsIdx - 1]).toBe("-v");

    // Working directory is /workspace
    const workdirIdx = args.indexOf("-w");
    expect(workdirIdx).toBeGreaterThan(0);
    expect(args[workdirIdx + 1]).toBe("/workspace");
  });

  test("falls back to -w /agents/<agentId> when workspaceDir is omitted", () => {
    const args = buildDockerRunArgs({
      name: "erneste-opencode",
      netName: "erneste-internal",
      proxyHost: "host.docker.internal",
      proxyUrl: "http://host.docker.internal:8080",
      connectionId: "opencode",
      agentId: "agent-1",
      identityDir: "/data/agents/agent-1",
      mcpUrl: "http://host.docker.internal:3001/mcp",
      image: "erneste/opencode:latest",
    });

    expect(args.some((a) => a.includes(":/workspace"))).toBe(false);
    const workdirIdx = args.indexOf("-w");
    expect(workdirIdx).toBeGreaterThan(0);
    expect(args[workdirIdx + 1]).toBe("/agents/agent-1");
  });

  test("DockerHarnessManager.startInstance passes workspaceDir to docker run", async () => {
    const calls: string[][] = [];
    const runner: CommandRunner = {
      async run(args) {
        calls.push(args);
        if (args[1] === "network" && args[2] === "inspect") {
          return { exitCode: 0, stdout: '[{"Internal":true}]', stderr: "" };
        }
        return { exitCode: 0, stdout: "container-id", stderr: "" };
      },
    };

    const docker = new DockerHarnessManager({
      runner,
      proxyUrl: "http://127.0.0.1:8080",
      mcpUrl: "http://127.0.0.1:3001/mcp",
      images: {
        opencode: "erneste/opencode:latest",
        antigravity: "erneste/antigravity:latest",
        codex: "erneste/codex:latest",
        fx: "erneste/fx:latest",
        pi: "erneste/pi:latest",
        claude: "erneste/claude:latest",
      },
    });

    await docker.startInstance({
      harness: "opencode",
      agentId: "agent-1",
      workspace: "/data/agents/agent-1",
      workspaceDir: "/data/workspaces/sessions/sess-1",
    });

    const runCall = calls.find((c) => c[1] === "run");
    expect(runCall).toBeDefined();
    expect(runCall).toContain("/data/agents/agent-1:/agents/agent-1:ro");
    expect(runCall).toContain("/data/workspaces/sessions/sess-1:/workspace:rw");
    const workdirIdx = runCall!.indexOf("-w");
    expect(runCall![workdirIdx + 1]).toBe("/workspace");
  });
});
