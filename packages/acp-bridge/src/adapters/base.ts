import { AcpClient, StdioTransport, type Transport } from "../acp-client";
import type { HarnessAdapter, HarnessType } from "../types";
export class AcpAdapter implements HarnessAdapter {
  private client?: AcpClient;
  private initialized?: Promise<unknown>;
  constructor(
    public readonly id: string,
    public readonly harness: HarnessType,
    private command: string[],
    private models: string[],
    private transport?: Transport,
  ) {}
  private getClient() {
    return (this.client ??= new AcpClient(
      this.transport ?? new StdioTransport(this.command),
    ));
  }
  async startSession(cwd: string) {
    const client = this.getClient();
    await (this.initialized ??= client.initialize());
    return client.startSession(cwd);
  }
  sendPrompt(sessionId: string, prompt: string) {
    return this.getClient().prompt(sessionId, prompt);
  }
  cancel(sessionId: string) {
    return this.getClient().cancel(sessionId);
  }
  async healthCheck() {
    try {
      await (this.initialized ??= this.getClient().initialize());
      return true;
    } catch {
      this.initialized = undefined;
      return false;
    }
  }
  async listModels() {
    return [...this.models];
  }
}
