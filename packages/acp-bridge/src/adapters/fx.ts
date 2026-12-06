import { FX_MODEL_CATALOG } from "./registry";
import type { HarnessAdapter, StreamEvent } from "../types";

/** Runs each prompt as a direct fx process in the session's working directory. */
export class FxAdapter implements HarnessAdapter {
  readonly id = "fx";
  readonly harness = "fx" as const;
  private sessions = new Map<string, string>();
  private active = new Map<string, ReturnType<typeof Bun.spawn>>();
  constructor(private command: string[] = ["fx"]) {}
  async startSession(cwd: string) {
    const id = crypto.randomUUID();
    this.sessions.set(id, cwd);
    return id;
  }
  async *sendPrompt(
    sessionId: string,
    prompt: string,
  ): AsyncIterable<StreamEvent> {
    const cwd = this.sessions.get(sessionId);
    if (!cwd) throw new Error("Unknown session");
    if (this.active.has(sessionId))
      throw new Error("Session already has an active prompt");
    let process: ReturnType<typeof Bun.spawn> | undefined;
    try {
      process = Bun.spawn(this.command, {
        cwd,
        stdin: "pipe",
        stdout: "pipe",
        stderr: "inherit",
      });
      this.active.set(sessionId, process);
      (process.stdin as Bun.FileSink).write(prompt);
      (process.stdin as Bun.FileSink).end();
      const reader = (process.stdout as ReadableStream<Uint8Array>).getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline: number;
        while ((newline = buffer.indexOf("\n")) !== -1) {
          yield { type: "text_delta", text: buffer.slice(0, newline + 1) };
          buffer = buffer.slice(newline + 1);
        }
      }
      buffer += decoder.decode();
      if (buffer) yield { type: "text_delta", text: buffer };
      const code = await process.exited;
      if (code === 0) yield { type: "done" };
      else yield { type: "error", message: `fx exited with code ${code}` };
    } catch (error) {
      yield { type: "error", message: String(error) };
    } finally {
      if (process && this.active.get(sessionId) === process) {
        process.kill();
        this.active.delete(sessionId);
      }
    }
  }
  async cancel(sessionId: string) {
    this.active.get(sessionId)?.kill();
  }
  async healthCheck() {
    return !!Bun.which(this.command[0]);
  }
  async listModels() {
    return FX_MODEL_CATALOG.map((name) => ({ id: name, name }));
  }
}
