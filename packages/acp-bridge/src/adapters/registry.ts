import { OpenCodeAdapter } from "./opencode";
import { AntigravityAdapter } from "./antigravity";
import { CodexAdapter } from "./codex";
import { FxAdapter } from "./fx";
import type { HarnessAdapter, HarnessType } from "../types";
export const MODEL_CATALOGS: Record<HarnessType, string[]> = {
  antigravity: [
    "Gemini 4 Neon",
    "Gemini 4 Hydrogen",
    "Gemini 4 Carbon",
    "Claude Opus 5.5",
    "Claude Sonnet 5.5",
  ],
  opencode: ["Big Pickle", "DeepSeek V4.1 Flash", "Claude Sonnet 5.5"],
  codex: ["GPT-6.2 Sol", "GPT-6.2 Astra", "GPT-6.1 Terra"],
  fx: ["Local Default", "Qwen 3 32B", "Llama 4 Scout"],
};
export class HarnessAdapterRegistry {
  private adapters = new Map<HarnessType, HarnessAdapter>();
  register(adapter: HarnessAdapter) {
    this.adapters.set(adapter.harness, adapter);
    return this;
  }
  get(harness: HarnessType) {
    return this.adapters.get(harness);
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
    .register(new FxAdapter());
}
