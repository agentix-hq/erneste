import { AcpAdapter } from "./base";
import type { Transport } from "../acp-client";
import type { HarnessModel, McpServerConfig } from "../types";

export class PiAdapter extends AcpAdapter {
  constructor(transport?: Transport | (() => Transport), defaultCwd?: string) {
    super(
      "pi",
      "pi",
      ["node", "/usr/local/bin/erneste-pi-bridge.mjs"],
      transport,
      defaultCwd,
    );
  }

  override async refreshModels(): Promise<HarnessModel[]> {
    const refresh = (async () => {
      const client = this.getClient();
      await (this.initialized ??= client.initialize());
      try {
        const result = await client.request("models/refresh", {});
        return this.parseModelsResponse(result);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (/method not found/i.test(message)) {
          return super.refreshModels();
        }
        throw error;
      }
    })();

    this.discoveredModels = refresh.catch((error) => {
      this.discoveredModels = undefined;
      throw error;
    });
    return this.discoveredModels;
  }

  override async resumeSession(
    sessionId: string,
    cwd: string,
    mcpServers: McpServerConfig[] = [],
  ) {
    return super.resumeSession(sessionId, cwd, mcpServers);
  }
}
