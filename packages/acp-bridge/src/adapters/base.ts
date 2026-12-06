import { AcpClient, StdioTransport, type Transport } from "../acp-client";
import type { HarnessAdapter, HarnessModel, HarnessType } from "../types";
export class AcpAdapter implements HarnessAdapter {
  private client?: AcpClient;
  private initialized?: Promise<unknown>;
  private discoveredModels?: Promise<HarnessModel[]>;
  constructor(
    public readonly id: string,
    public readonly harness: HarnessType,
    private command: string[],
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
  listModels() {
    return (this.discoveredModels ??= this.discoverModels().catch((error) => {
      this.discoveredModels = undefined;
      throw error;
    }));
  }
  private async discoverModels(): Promise<HarnessModel[]> {
    const client = this.getClient();
    await (this.initialized ??= client.initialize());
    const session = await client.request('session/new', {
      cwd: process.cwd(),
      mcpServers: [],
    });
    const options = Array.isArray(session?.configOptions)
      ? session.configOptions.find(
          (option: any) => option.category === 'model' || option.id === 'model' || option.configId === 'model',
        )?.options
      : undefined;
    return Array.isArray(options)
      ? options.map((option: any) => ({
          id: String(option.value ?? option.id ?? ''),
          name: String(option.name ?? option.value ?? option.id ?? ''),
        })).filter((model: HarnessModel) => model.id && model.name)
      : (Array.isArray(session?.models?.availableModels)
          ? session.models.availableModels.map((model: any) => ({
              id: String(model.modelId ?? model.id ?? ''),
              name: String(model.name ?? model.modelId ?? model.id ?? ''),
            })).filter((model: HarnessModel) => model.id && model.name)
          : []);
  }
}
