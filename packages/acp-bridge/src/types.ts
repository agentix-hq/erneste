export type ContextTier = "compact" | "standard" | "full";

export interface PromptRequest {
  sessionId: string;
  prompt: string;
}

export interface HandoffMessage {
  role: string;
  content: string;
  toolCalls?: unknown[];
}

export type HarnessType = "opencode" | "antigravity" | "codex" | "fx" | "pi" | "claude";
export interface HarnessModel {
  id: string;
  name: string;
}
export interface UsageMetrics {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens?: number;
  cacheCreationInputTokens?: number;
  totalCostUsd?: number;
  durationMs?: number;
  model?: string;
  rawUsageJson?: string;
}
export interface RunUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  model?: string;
  durationMs?: number;
  rawUsageJson: string;
}
export interface AntigravityQuotaWindow {
  group: string;
  label: string;
  window: string;
  remainingPercent: number;
  usedPercent: number;
  resetsAt?: string;
}
export interface AntigravityQuotaStatus {
  harness: "antigravity";
  summary: string;
  windows: AntigravityQuotaWindow[];
  fetchedAt: string;
}
export type StreamEvent =
  | { type: "text_delta" | "thinking_delta"; text: string }
  | { type: "tool_call_start" | "tool_call_result"; id: string; data: unknown }
  | {
      type: "approval_required" | "approval_resolved";
      id: string;
      data: unknown;
    }
  | { type: "handoff_started" | "handoff_completed"; data?: unknown }
  | { type: "session_title"; title: string }
  | { type: "usage"; usage: UsageMetrics }
  | { type: "done"; reason?: string }
  | { type: "error"; message: string };
export interface McpServerConfig {
  name: string;
  type: "http";
  url: string;
  headers?: Array<{ name: string; value: string }>;
}
export interface HarnessAdapter {
  readonly id: string;
  readonly harness: HarnessType;
  startSession(cwd: string, mcpServers?: McpServerConfig[]): Promise<string>;
  resumeSession?(
    sessionId: string,
    cwd: string,
    mcpServers?: McpServerConfig[],
  ): Promise<{ sessionId: string; resumed: boolean; hasPendingWork: boolean }>;
  setModel?(sessionId: string, modelId: string): Promise<void>;
  setConfigOption?(sessionId: string, configId: string, value: string): Promise<void>;
  sendPrompt(sessionId: string, prompt: string): AsyncIterable<StreamEvent>;
  cancel(sessionId: string): Promise<void>;
  healthCheck(): Promise<boolean>;
  listModels(): Promise<HarnessModel[]>;
  refreshModels?(): Promise<HarnessModel[]>;
}
