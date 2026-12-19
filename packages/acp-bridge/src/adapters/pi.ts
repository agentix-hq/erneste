import { AcpAdapter } from "./base";
import type { Transport } from "../acp-client";
import type { McpServerConfig } from "../types";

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

  override async resumeSession(
    sessionId: string,
    cwd: string,
    mcpServers: McpServerConfig[] = [],
  ) {
    return super.resumeSession(sessionId, cwd, mcpServers);
  }
}
