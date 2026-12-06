import { AcpAdapter } from "./base";
import { MODEL_CATALOGS } from "./registry";
import type { Transport } from "../acp-client";
export class CodexAdapter extends AcpAdapter {
  constructor(transport?: Transport) {
    super("codex", "codex", ["codex", "acp"], MODEL_CATALOGS.codex, transport);
  }
}
