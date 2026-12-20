import { AcpClient, StdioTransport, type Transport } from "../acp-client";
import type { HarnessAdapter, HarnessModel, HarnessType, McpServerConfig } from "../types";
export class AcpAdapter implements HarnessAdapter {
  private client?: AcpClient;
  protected initialized?: Promise<unknown>;
  protected discoveredModels?: Promise<HarnessModel[]>;
  constructor(
    public readonly id: string,
    public readonly harness: HarnessType,
    private command: string[],
    private transport?: Transport | (() => Transport),
    private defaultCwd?: string,
  ) {}
  protected getClient() {
    if (!this.client) {
      const transport =
        typeof this.transport === "function"
          ? this.transport()
          : (this.transport ?? new StdioTransport(this.command));
      transport.onExit?.(() => {
        this.client = undefined;
        this.initialized = undefined;
        this.discoveredModels = undefined;
      });
      this.client = new AcpClient(transport);
    }
    return this.client;
  }
  async startSession(cwd: string, mcpServers: McpServerConfig[] = []) {
    const client = this.getClient();
    await (this.initialized ??= client.initialize());
    return client.startSession(this.defaultCwd ?? cwd, mcpServers);
  }
  async resumeSession(
    sessionId: string,
    cwd: string,
    mcpServers: McpServerConfig[] = [],
  ) {
    const client = this.getClient();
    await (this.initialized ??= client.initialize());
    return client.resumeSession(sessionId, this.defaultCwd ?? cwd, mcpServers);
  }
  async setModel(sessionId: string, modelId: string) {
    if (!modelId) return;
    const client = this.getClient();
    await (this.initialized ??= client.initialize());
    try {
      await client.setConfigOption(sessionId, "model", modelId);
    } catch {
      // Some harnesses don't support session/set_config_option for model
    }
  }
  sendPrompt(sessionId: string, prompt: string) {
    return this.getClient().prompt(sessionId, prompt);
  }
  cancel(sessionId: string) {
    return this.getClient().cancel(sessionId);
  }
  async setConfigOption(sessionId: string, configId: string, value: string): Promise<void> {
    if (!configId || !value) return;
    const client = this.getClient();
    await (this.initialized ??= client.initialize());
    await client.setConfigOption(sessionId, configId, value);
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
  refreshModels(): Promise<HarnessModel[]> {
    this.discoveredModels = undefined;
    return this.listModels();
  }
  protected parseModelsResponse(session: any): HarnessModel[] {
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
  private async discoverModels(): Promise<HarnessModel[]> {
    const client = this.getClient();
    await (this.initialized ??= client.initialize());
    const session = await client.request('session/new', {
      cwd: this.defaultCwd ?? process.cwd(),
      mcpServers: [],
    });
    return this.parseModelsResponse(session);
  }
}
