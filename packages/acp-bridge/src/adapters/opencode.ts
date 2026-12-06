import { AcpAdapter } from "./base";
import type { Transport } from "../acp-client";
export class OpenCodeAdapter extends AcpAdapter {
  constructor(transport?: Transport) {
    super(
      "opencode",
      "opencode",
      ["opencode", "acp"],
      transport,
    );
  }
}
