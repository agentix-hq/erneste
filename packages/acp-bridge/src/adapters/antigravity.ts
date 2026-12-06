import { AcpAdapter } from "./base";
import type { Transport } from "../acp-client";
export class AntigravityAdapter extends AcpAdapter {
  constructor(transport?: Transport) {
    super(
      "antigravity",
      "antigravity",
      ["agy", "acp"],
      transport,
    );
  }
}
