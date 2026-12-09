import { OpenCodeAdapter } from "./opencode";
import { AntigravityAdapter } from "./antigravity";
import { CodexAdapter } from "./codex";
import { FxAdapter } from "./fx";
import { PiAdapter } from "./pi";
import { ClaudeAdapter } from "./claude";
import type { HarnessAdapter, HarnessType } from "../types";
export const FX_MODEL_CATALOG = ["Local Default", "Qwen 3 32B", "Llama 4 Scout"];
export class HarnessAdapterRegistry {
  private adapters = new Map<string, HarnessAdapter>();
  register(adapter: HarnessAdapter, key?: string) {
    this.adapters.set(key ?? adapter.harness, adapter);
    return this;
  }
  get(harness: string) {
    return this.adapters.get(harness);
  }
  delete(key: string) {
    return this.adapters.delete(key);
  }
  list() {
    return [...this.adapters.values()];
  }
}

export function createDefaultRegistry(): HarnessAdapterRegistry {
  return new HarnessAdapterRegistry()
    .register(new OpenCodeAdapter())
    .register(new AntigravityAdapter())
    .register(new CodexAdapter())
    .register(new FxAdapter())
    .register(new PiAdapter())
    .register(new ClaudeAdapter());
}
