import { AcpAdapter } from "./base";
import { MODEL_CATALOGS } from "./registry";
import type { Transport } from "../acp-client";
export class OpenCodeAdapter extends AcpAdapter {
  constructor(transport?: Transport) {
    super(
      "opencode",
      "opencode",
      ["opencode", "acp"],
      MODEL_CATALOGS.opencode,
      transport,
    );
  }
}
