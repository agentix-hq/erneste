import { AcpAdapter } from "./base";
import type { Transport } from "../acp-client";

export class OpenCodeAdapter extends AcpAdapter {
  constructor(transport?: Transport | (() => Transport), defaultCwd?: string) {
    super(
      "opencode",
      "opencode",
      ["opencode", "acp", "--pure"],
      transport,
      defaultCwd,
    );
  }
}
