import { AcpAdapter } from "./base";
import type { Transport } from "../acp-client";

export class PiAdapter extends AcpAdapter {
  constructor(transport?: Transport | (() => Transport), defaultCwd?: string) {
    super("pi", "pi", ["pi-acp", "--no-builtin-tools"], transport, defaultCwd);
  }
}
