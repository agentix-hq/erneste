import { AcpAdapter } from "./base";
import type { Transport } from "../acp-client";
export class CodexAdapter extends AcpAdapter {
  constructor(transport?: Transport | (() => Transport), defaultCwd?: string) {
    super("codex", "codex", ["codex-acp"], transport, defaultCwd);
  }
}
