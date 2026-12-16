import type { Harness } from "./docker-manager";
import {
  DEFAULT_DOCKER_SOCKET,
  DockerSocketClient,
  resolveDockerSocketPath,
  shouldUseDockerSocket,
} from "./docker-socket";

type LoginProcess = {
  stdin: { write(data: string): unknown; flush(): unknown };
  stdout: ReadableStream<Uint8Array>;
  stderr: ReadableStream<Uint8Array>;
  exited: Promise<number>;
  kill(): unknown;
};
export type LoginRunner = (command: string[]) => LoginProcess;

export class HarnessLoginSession {
  private stdoutListeners = new Set<(chunk: string) => void>();
  private stderrListeners = new Set<(chunk: string) => void>();
  readonly exit: Promise<number>;
  constructor(private process: LoginProcess) {
    const stdout = this.read(process.stdout, this.stdoutListeners);
    const stderr = this.read(process.stderr, this.stderrListeners);
    this.exit = Promise.all([process.exited, stdout, stderr]).then(
      ([code]) => code,
    );
  }
  private async read(
    stream: ReadableStream<Uint8Array>,
    listeners: Set<(chunk: string) => void>,
  ) {
    const decoder = new TextDecoder();
    for await (const chunk of stream) {
      const text = decoder.decode(chunk, { stream: true });
      if (text) for (const listener of listeners) listener(text);
    }
    const tail = decoder.decode();
    if (tail) for (const listener of listeners) listener(tail);
  }
  onStdout(listener: (chunk: string) => void) {
    this.stdoutListeners.add(listener);
    return () => this.stdoutListeners.delete(listener);
  }
  onStderr(listener: (chunk: string) => void) {
    this.stderrListeners.add(listener);
    return () => this.stderrListeners.delete(listener);
  }
  writeInput(text: string) {
    this.process.stdin.write(text);
    this.process.stdin.flush();
  }
  cancel() {
    this.process.kill();
  }
}
export function startInteractiveLogin(
  harness: Harness,
  containerName: string,
  runner?: LoginRunner,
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
  const envList = harness === "antigravity" ? ["GODEBUG=http2client=0"] : [];
  if (!runner && shouldUseDockerSocket()) {
    const socketPath = resolveDockerSocketPath();
    if (!socketPath) {
      throw new Error(
        `Erneste is running inside a Docker container, but no Docker socket was found at ${process.env.ERNESTE_DOCKER_SOCKET || DEFAULT_DOCKER_SOCKET}. Mount /var/run/docker.sock into the container (or set ERNESTE_DOCKER_SOCKET / DOCKER_HOST) to manage sandboxes.`,
      );
    }
    return new HarnessLoginSession(
      new DockerSocketClient(socketPath).execInteractive(
        containerName,
        commands[harness],
        envList,
      ),
    );
  }
  const effectiveRunner: LoginRunner =
    runner ??
    ((command) =>
      Bun.spawn(command, {
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
      }) as LoginProcess);
  const envArgs = envList.flatMap((v) => ["-e", v]);
  return new HarnessLoginSession(
    effectiveRunner(["docker", "exec", "-i", ...envArgs, containerName, ...commands[harness]]),
  );
}
