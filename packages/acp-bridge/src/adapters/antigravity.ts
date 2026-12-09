import { AcpAdapter } from "./base";
import type { Transport } from "../acp-client";
export class AntigravityAdapter extends AcpAdapter {
  constructor(transport?: Transport | (() => Transport), defaultCwd?: string) {
    super(
      "antigravity",
      "antigravity",
      ["agy", "acp", "--stdio", "--dangerously-skip-permissions"],
      transport,
      defaultCwd,
    );
  }
}
