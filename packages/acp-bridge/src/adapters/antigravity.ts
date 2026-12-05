import { AcpAdapter } from "./base";
import { MODEL_CATALOGS } from "./registry";
import type { Transport } from "../acp-client";
export class AntigravityAdapter extends AcpAdapter {
  constructor(transport?: Transport) {
    super(
      "antigravity",
      "antigravity",
      ["agy", "acp"],
      MODEL_CATALOGS.antigravity,
      transport,
    );
  }
}
