import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import type { CommandResult, CommandRunner } from "./docker-manager";

export const DEFAULT_DOCKER_SOCKET = "/var/run/docker.sock";

/**
 * Detects whether the current process is running inside a Docker/OCI container.
 */
export function isRunningInContainer(
  env: Record<string, string | undefined> = process.env,
  fsExists: (path: string) => boolean = existsSync,
  readCgroup: () => string = () => {
    try {
      return readFileSync("/proc/1/cgroup", "utf8");
    } catch {
      return "";
    }
  },
): boolean {
  if (env.ERNESTE_IN_DOCKER === "1" || env.ERNESTE_IN_DOCKER === "true") {
    return true;
  }
  if (env.ERNESTE_IN_DOCKER === "0" || env.ERNESTE_IN_DOCKER === "false") {
    return false;
  }
  if (fsExists("/.dockerenv")) {
    return true;
  }
  const cgroup = readCgroup();
  if (/(docker|containerd|kubepods)/i.test(cgroup)) {
    return true;
  }
  return false;
}

/**
 * Resolves the Docker Unix socket path from environment variables or the default path.
 * Returns null if no usable Unix socket is found.
 */
export function resolveDockerSocketPath(
  env: Record<string, string | undefined> = process.env,
  fsExists: (path: string) => boolean = existsSync,
): string | null {
  const explicit = env.ERNESTE_DOCKER_SOCKET?.trim();
  if (explicit) {
    return fsExists(explicit) ? explicit : null;
  }
  const dockerHost = env.DOCKER_HOST?.trim();
  if (dockerHost?.startsWith("unix://")) {
    const sockPath = dockerHost.slice("unix://".length);
    return fsExists(sockPath) ? sockPath : null;
  }
  if (fsExists(DEFAULT_DOCKER_SOCKET)) {
    return DEFAULT_DOCKER_SOCKET;
  }
  return null;
}

/**
 * Checks whether the `docker` CLI binary is available in $PATH.
 */
export function hasDockerCli(): boolean {
  try {
    return Boolean(Bun.which("docker"));
  } catch {
    return false;
  }
}

/**
 * Determines whether Erneste should talk directly to the Docker Engine Unix socket
 * instead of spawning the `docker` CLI.
 *
 * Uses the Docker socket when:
 * - Running inside a Docker container (always prefers the mounted socket), OR
 * - The `docker` CLI is not installed in $PATH and a Docker socket is available.
 */
export function shouldUseDockerSocket(
  env: Record<string, string | undefined> = process.env,
  fsExists: (path: string) => boolean = existsSync,
  cliAvailable: () => boolean = hasDockerCli,
): boolean {
  if (isRunningInContainer(env, fsExists)) {
    return true;
  }
  if (!cliAvailable() && resolveDockerSocketPath(env, fsExists)) {
    return true;
  }
  return false;
}

/**
 * Demultiplexes a Docker Engine non-TTY multiplexed stream (8-byte frame header:
 * [streamType, 0, 0, 0, sizeBE32]) into separate stdout and stderr strings.
 */
export function demuxDockerStream(buffer: Uint8Array): {
  stdout: string;
  stderr: string;
} {
  const stdoutChunks: Uint8Array[] = [];
  const stderrChunks: Uint8Array[] = [];
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let offset = 0;

  while (offset + 8 <= buffer.byteLength) {
    const streamType = buffer[offset];
    const size = view.getUint32(offset + 4, false);
    offset += 8;
    if (offset + size > buffer.byteLength) {
      // Partial frame; append remaining bytes to stdout as fallback
      const slice = buffer.subarray(offset);
      if (streamType === 2) stderrChunks.push(slice);
      else stdoutChunks.push(slice);
      break;
    }
    const payload = buffer.subarray(offset, offset + size);
    if (streamType === 2) {
      stderrChunks.push(payload);
    } else {
      stdoutChunks.push(payload);
    }
    offset += size;
  }

  const decoder = new TextDecoder();
  const concat = (chunks: Uint8Array[]) => {
    const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
    const merged = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) {
      merged.set(c, pos);
      pos += c.byteLength;
    }
    return decoder.decode(merged);
  };

  return {
    stdout: concat(stdoutChunks),
    stderr: concat(stderrChunks),
  };
}

export interface InteractiveExecProcess {
  stdin: { write(data: string): unknown; flush(): unknown };
  stdout: ReadableStream<Uint8Array>;
  stderr: ReadableStream<Uint8Array>;
  exited: Promise<number>;
  kill(): unknown;
}

export class DockerSocketClient {
  constructor(public readonly socketPath: string) {}

  private async request(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Response> {
    const headers: Record<string, string> = {};
    let payload: string | undefined;
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    return fetch(`http://localhost${path}`, {
      method,
      headers,
      body: payload,
      unix: this.socketPath,
    } as RequestInit & { unix: string });
  }

  private async extractError(res: Response, fallback: string): Promise<string> {
    try {
      const text = await res.text();
      if (!text) return fallback;
      try {
        const parsed = JSON.parse(text) as { message?: string };
        return parsed.message || text;
      } catch {
        return text;
      }
    } catch {
      return fallback;
    }
  }

  async inspectNetwork(name: string): Promise<CommandResult> {
    const res = await this.request(
      "GET",
      `/networks/${encodeURIComponent(name)}`,
    );
    if (res.status === 404) {
      return {
        exitCode: 1,
        stdout: "",
        stderr: await this.extractError(res, `No such network: ${name}`),
      };
    }
    if (!res.ok) {
      return {
        exitCode: 1,
        stdout: "",
        stderr: await this.extractError(res, `network inspect failed (${res.status})`),
      };
    }
    const data = await res.json();
    return { exitCode: 0, stdout: JSON.stringify([data]), stderr: "" };
  }

  async createNetwork(name: string, internal: boolean): Promise<CommandResult> {
    const res = await this.request("POST", "/networks/create", {
      Name: name,
      Internal: internal,
    });
    if (!res.ok) {
      return {
        exitCode: 1,
        stdout: "",
        stderr: await this.extractError(res, `network create failed (${res.status})`),
      };
    }
    const data = (await res.json()) as { Id?: string };
    return { exitCode: 0, stdout: `${data.Id ?? ""}\n`, stderr: "" };
  }

  async removeNetwork(name: string): Promise<CommandResult> {
    const res = await this.request(
      "DELETE",
      `/networks/${encodeURIComponent(name)}`,
    );
    if (!res.ok) {
      return {
        exitCode: 1,
        stdout: "",
        stderr: await this.extractError(res, `network rm failed (${res.status})`),
      };
    }
    return { exitCode: 0, stdout: `${name}\n`, stderr: "" };
  }

  async connectNetwork(
    network: string,
    container: string,
  ): Promise<CommandResult> {
    const res = await this.request(
      "POST",
      `/networks/${encodeURIComponent(network)}/connect`,
      { Container: container },
    );
    if (!res.ok) {
      const msg = await this.extractError(
        res,
        `network connect failed (${res.status})`,
      );
      // Treat already-connected container as a no-op success
      if (res.status === 403 || res.status === 409 || /already exists/i.test(msg)) {
        return { exitCode: 0, stdout: "", stderr: "" };
      }
      return { exitCode: 1, stdout: "", stderr: msg };
    }
    return { exitCode: 0, stdout: "", stderr: "" };
  }

  async inspectContainerStatus(name: string): Promise<CommandResult> {
    const res = await this.request(
      "GET",
      `/containers/${encodeURIComponent(name)}/json`,
    );
    if (res.status === 404) {
      return {
        exitCode: 1,
        stdout: "",
        stderr: await this.extractError(res, `No such container: ${name}`),
      };
    }
    if (!res.ok) {
      return {
        exitCode: 1,
        stdout: "",
        stderr: await this.extractError(res, `inspect failed (${res.status})`),
      };
    }
    const data = (await res.json()) as { State?: { Status?: string } };
    return {
      exitCode: 0,
      stdout: `${data.State?.Status ?? "unknown"}\n`,
      stderr: "",
    };
  }

  async removeContainer(name: string, force: boolean): Promise<CommandResult> {
    const res = await this.request(
      "DELETE",
      `/containers/${encodeURIComponent(name)}?force=${force ? "true" : "false"}`,
    );
    if (res.status === 404 && force) {
      return { exitCode: 0, stdout: "", stderr: "" };
    }
    if (!res.ok) {
      return {
        exitCode: 1,
        stdout: "",
        stderr: await this.extractError(res, `rm failed (${res.status})`),
      };
    }
    return { exitCode: 0, stdout: `${name}\n`, stderr: "" };
  }

  async runContainer(options: {
    name?: string;
    network?: string;
    extraHosts: string[];
    binds: string[];
    workdir?: string;
    env: string[];
    entrypoint?: string[];
    autoRemove?: boolean;
    detach?: boolean;
    image: string;
    cmd: string[];
  }): Promise<CommandResult> {
    const query = options.name
      ? `?name=${encodeURIComponent(options.name)}`
      : "";
    const createBody: Record<string, unknown> = {
      Image: options.image,
      Env: options.env,
      HostConfig: {
        Binds: options.binds,
        ExtraHosts: options.extraHosts,
        ...(options.network ? { NetworkMode: options.network } : {}),
        ...(options.autoRemove ? { AutoRemove: true } : {}),
      },
    };
    if (options.entrypoint && options.entrypoint.length > 0) {
      createBody.Entrypoint = options.entrypoint;
    }
    if (options.workdir) {
      createBody.WorkingDir = options.workdir;
    }
    if (options.cmd.length > 0) {
      createBody.Cmd = options.cmd;
    }

    const createRes = await this.request(
      "POST",
      `/containers/create${query}`,
      createBody,
    );
    if (!createRes.ok) {
      return {
        exitCode: 1,
        stdout: "",
        stderr: await this.extractError(
          createRes,
          `container create failed (${createRes.status})`,
        ),
      };
    }
    const created = (await createRes.json()) as { Id: string };

    const startRes = await this.request(
      "POST",
      `/containers/${encodeURIComponent(created.Id)}/start`,
    );
    if (!startRes.ok && startRes.status !== 304) {
      return {
        exitCode: 1,
        stdout: "",
        stderr: await this.extractError(
          startRes,
          `container start failed (${startRes.status})`,
        ),
      };
    }
    if (options.detach === false) {
      const waitRes = await this.request(
        "POST",
        `/containers/${encodeURIComponent(created.Id)}/wait`,
      );
      if (waitRes.status === 404 && options.autoRemove) {
        return { exitCode: 0, stdout: `${created.Id}\n`, stderr: "" };
      }
      if (!waitRes.ok) {
        return {
          exitCode: 1,
          stdout: "",
          stderr: await this.extractError(
            waitRes,
            `container wait failed (${waitRes.status})`,
          ),
        };
      }
      const waitData = (await waitRes.json()) as { StatusCode?: number };
      const statusCode =
        typeof waitData.StatusCode === "number" ? waitData.StatusCode : 0;
      return { exitCode: statusCode, stdout: `${created.Id}\n`, stderr: "" };
    }
    return { exitCode: 0, stdout: `${created.Id}\n`, stderr: "" };
  }

  async execCommand(
    container: string,
    cmd: string[],
    env: string[] = [],
  ): Promise<CommandResult> {
    const createRes = await this.request(
      "POST",
      `/containers/${encodeURIComponent(container)}/exec`,
      {
        AttachStdin: false,
        AttachStdout: true,
        AttachStderr: true,
        Tty: false,
        Cmd: cmd,
        ...(env.length > 0 ? { Env: env } : {}),
      },
    );
    if (!createRes.ok) {
      return {
        exitCode: 1,
        stdout: "",
        stderr: await this.extractError(
          createRes,
          `exec create failed (${createRes.status})`,
        ),
      };
    }
    const { Id: execId } = (await createRes.json()) as { Id: string };

    const startRes = await this.request(
      "POST",
      `/exec/${encodeURIComponent(execId)}/start`,
      { Detach: false, Tty: false },
    );
    if (!startRes.ok) {
      return {
        exitCode: 1,
        stdout: "",
        stderr: await this.extractError(
          startRes,
          `exec start failed (${startRes.status})`,
        ),
      };
    }
    const raw = new Uint8Array(await startRes.arrayBuffer());
    const { stdout, stderr } = demuxDockerStream(raw);

    const inspectRes = await this.request(
      "GET",
      `/exec/${encodeURIComponent(execId)}/json`,
    );
    let exitCode = 0;
    if (inspectRes.ok) {
      const info = (await inspectRes.json()) as { ExitCode?: number | null };
      exitCode = typeof info.ExitCode === "number" ? info.ExitCode : 0;
    }
    return { exitCode, stdout, stderr };
  }

  /**
   * Starts an interactive `exec` session over the Docker Unix socket using
   * HTTP/1.1 connection hijacking (`Upgrade: tcp`), returning a process-like
   * handle compatible with `HarnessLoginSession` and `DockerExecAcpTransport`.
   */
  execInteractive(
    container: string,
    cmd: string[],
    env: string[] = [],
  ): InteractiveExecProcess {
    let socket: net.Socket | null = null;
    let killed = false;
    const pendingWrites: string[] = [];

    let stdoutController!: ReadableStreamDefaultController<Uint8Array>;
    let stderrController!: ReadableStreamDefaultController<Uint8Array>;
    let resolveExit!: (code: number) => void;

    const stdout = new ReadableStream<Uint8Array>({
      start(controller) {
        stdoutController = controller;
      },
    });
    const stderr = new ReadableStream<Uint8Array>({
      start(controller) {
        stderrController = controller;
      },
    });
    const exited = new Promise<number>((resolve) => {
      resolveExit = resolve;
    });

    const closeStreams = (code: number) => {
      try {
        stdoutController.close();
      } catch {
        // already closed
      }
      try {
        stderrController.close();
      } catch {
        // already closed
      }
      resolveExit(code);
    };

    const start = async () => {
      try {
        const createRes = await this.request(
          "POST",
          `/containers/${encodeURIComponent(container)}/exec`,
          {
            AttachStdin: true,
            AttachStdout: true,
            AttachStderr: true,
            Tty: false,
            Cmd: cmd,
            ...(env.length > 0 ? { Env: env } : {}),
          },
        );
        if (!createRes.ok) {
          const msg = await this.extractError(
            createRes,
            `exec create failed (${createRes.status})`,
          );
          stderrController.enqueue(new TextEncoder().encode(msg));
          closeStreams(1);
          return;
        }
        const { Id: execId } = (await createRes.json()) as { Id: string };
        if (killed) {
          closeStreams(1);
          return;
        }

        const startBody = JSON.stringify({ Detach: false, Tty: false });
        const rawReq =
          `POST /exec/${encodeURIComponent(execId)}/start HTTP/1.1\r\n` +
          `Host: localhost\r\n` +
          `Content-Type: application/json\r\n` +
          `Connection: Upgrade\r\n` +
          `Upgrade: tcp\r\n` +
          `Content-Length: ${Buffer.byteLength(startBody)}\r\n` +
          `\r\n` +
          startBody;

        socket = net.createConnection(this.socketPath);
        let headersParsed = false;
        let leftover: Buffer = Buffer.alloc(0);

        const processFrames = (buf: Buffer): Buffer => {
          let offset = 0;
          while (offset + 8 <= buf.length) {
            const streamType = buf[offset];
            const size = buf.readUInt32BE(offset + 4);
            if (offset + 8 + size > buf.length) {
              break;
            }
            const payload = new Uint8Array(
              buf.subarray(offset + 8, offset + 8 + size),
            );
            if (streamType === 2) {
              stderrController.enqueue(payload);
            } else {
              stdoutController.enqueue(payload);
            }
            offset += 8 + size;
          }
          return buf.subarray(offset);
        };

        socket.on("connect", () => {
          socket?.write(rawReq);
        });

        socket.on("data", (chunk: Buffer) => {
          leftover = Buffer.concat([leftover, chunk]);
          if (!headersParsed) {
            const headerEnd = leftover.indexOf("\r\n\r\n");
            if (headerEnd === -1) return;
            headersParsed = true;
            leftover = leftover.subarray(headerEnd + 4);
            for (const queued of pendingWrites.splice(0)) {
              socket?.write(queued);
            }
          }
          if (leftover.length > 0) {
            leftover = processFrames(leftover);
          }
        });

        socket.on("error", (err) => {
          try {
            stderrController.enqueue(
              new TextEncoder().encode(err.message || "Docker socket error"),
            );
          } catch {
            // ignore
          }
          closeStreams(1);
        });

        socket.on("close", async () => {
          let exitCode = killed ? 1 : 0;
          if (!killed) {
            try {
              const inspectRes = await this.request(
                "GET",
                `/exec/${encodeURIComponent(execId)}/json`,
              );
              if (inspectRes.ok) {
                const info = (await inspectRes.json()) as {
                  ExitCode?: number | null;
                };
                if (typeof info.ExitCode === "number") {
                  exitCode = info.ExitCode;
                }
              }
            } catch {
              // ignore inspect errors on close
            }
          }
          closeStreams(exitCode);
        });
      } catch (err) {
        try {
          stderrController.enqueue(
            new TextEncoder().encode(
              err instanceof Error ? err.message : String(err),
            ),
          );
        } catch {
          // ignore
        }
        closeStreams(1);
      }
    };

    void start();

    return {
      stdin: {
        write(data: string) {
          if (killed) return;
          if (socket && !socket.destroyed) {
            socket.write(data);
          } else {
            pendingWrites.push(data);
          }
        },
        flush() {
          // net.Socket flushes automatically
        },
      },
      stdout,
      stderr,
      exited,
      kill() {
        killed = true;
        socket?.destroy();
      },
    };
  }
}

/**
 * A CommandRunner that executes `docker ...` commands directly against the
 * Docker Engine Unix socket without requiring the `docker` CLI binary.
 */
export class DockerSocketRunner implements CommandRunner {
  private client: DockerSocketClient;

  constructor(socketPath: string) {
    this.client = new DockerSocketClient(socketPath);
  }

  async run(args: string[]): Promise<CommandResult> {
    if (args[0] !== "docker") {
      throw new Error(`DockerSocketRunner only supports docker commands, got: ${args[0]}`);
    }
    const sub = args[1];
    const rest = args.slice(2);

    if (sub === "network") {
      const action = rest[0];
      if (action === "inspect" && rest[1]) {
        return this.client.inspectNetwork(rest[1]);
      }
      if (action === "create") {
        const internal = rest.includes("--internal");
        const name = rest[rest.length - 1];
        return this.client.createNetwork(name, internal);
      }
      if (action === "rm" && rest[1]) {
        return this.client.removeNetwork(rest[1]);
      }
      if (action === "connect" && rest[1] && rest[2]) {
        return this.client.connectNetwork(rest[1], rest[2]);
      }
    }

    if (sub === "inspect") {
      const name = rest[rest.length - 1];
      return this.client.inspectContainerStatus(name);
    }

    if (sub === "rm") {
      const force = rest.includes("-f") || rest.includes("--force");
      const name = rest[rest.length - 1];
      return this.client.removeContainer(name, force);
    }

    if (sub === "run") {
      let name: string | undefined;
      let network: string | undefined;
      let workdir: string | undefined;
      let entrypoint: string[] | undefined;
      let autoRemove = false;
      let detach = false;
      const extraHosts: string[] = [];
      const binds: string[] = [];
      const env: string[] = [];
      let image = "";
      const cmd: string[] = [];

      let i = 0;
      while (i < rest.length) {
        const arg = rest[i];
        if (image) {
          cmd.push(arg);
          i++;
          continue;
        }
        if (arg === "-d" || arg === "--detach") {
          detach = true;
          i++;
        } else if (arg === "--rm") {
          autoRemove = true;
          i++;
        } else if (arg.startsWith("--entrypoint=")) {
          entrypoint = [arg.slice("--entrypoint=".length)];
          i++;
        } else if (arg === "--entrypoint") {
          entrypoint = [rest[++i]];
          i++;
        } else if (arg === "--name") {
          name = rest[++i];
          i++;
        } else if (arg === "--network") {
          network = rest[++i];
          i++;
        } else if (arg.startsWith("--add-host=")) {
          extraHosts.push(arg.slice("--add-host=".length));
          i++;
        } else if (arg === "--add-host") {
          extraHosts.push(rest[++i]);
          i++;
        } else if (arg === "-v" || arg === "--volume") {
          binds.push(rest[++i]);
          i++;
        } else if (arg === "-w" || arg === "--workdir") {
          workdir = rest[++i];
          i++;
        } else if (arg === "-e" || arg === "--env") {
          env.push(rest[++i]);
          i++;
        } else if (arg.startsWith("-")) {
          i++;
        } else {
          image = arg;
          i++;
        }
      }

      if (!image) {
        return { exitCode: 1, stdout: "", stderr: "docker run missing image" };
      }

      return this.client.runContainer({
        name,
        network,
        extraHosts,
        binds,
        workdir,
        env,
        entrypoint,
        autoRemove,
        detach,
        image,
        cmd,
      });
    }

    if (sub === "exec") {
      const env: string[] = [];
      let container = "";
      const cmd: string[] = [];
      let i = 0;
      while (i < rest.length) {
        const arg = rest[i];
        if (container) {
          cmd.push(arg);
          i++;
          continue;
        }
        if (arg === "-i" || arg === "-t" || arg === "-it" || arg === "-d") {
          i++;
        } else if (arg === "-e" || arg === "--env") {
          env.push(rest[++i]);
          i++;
        } else if (arg.startsWith("-")) {
          i++;
        } else {
          container = arg;
          i++;
        }
      }
      if (!container || cmd.length === 0) {
        return { exitCode: 1, stdout: "", stderr: "docker exec missing container or command" };
      }
      return this.client.execCommand(container, cmd, env);
    }

    return {
      exitCode: 1,
      stdout: "",
      stderr: `Unsupported docker subcommand over socket: ${sub}`,
    };
  }
}

/**
 * Returns the appropriate default CommandRunner for Docker operations:
 * - Uses DockerSocketRunner when running inside a container (or when `docker` CLI is absent and socket exists).
 * - Throws a clear error if running inside a container without a mounted Docker socket.
 * - Falls back to spawning the `docker` CLI on host environments where it is available.
 */
export function createDockerCommandRunner(
  cliRunner: CommandRunner,
  env: Record<string, string | undefined> = process.env,
  fsExists: (path: string) => boolean = existsSync,
  cliAvailable: () => boolean = hasDockerCli,
): CommandRunner {
  if (shouldUseDockerSocket(env, fsExists, cliAvailable)) {
    const socketPath = resolveDockerSocketPath(env, fsExists);
    if (!socketPath) {
      throw new Error(
        `Erneste is running inside a Docker container, but no Docker socket was found at ${env.ERNESTE_DOCKER_SOCKET || DEFAULT_DOCKER_SOCKET}. Mount /var/run/docker.sock into the container (or set ERNESTE_DOCKER_SOCKET / DOCKER_HOST) to manage sandboxes.`,
      );
    }
    return new DockerSocketRunner(socketPath);
  }
  return cliRunner;
}
