import { AcpAdapter } from "./base";
import type { Transport } from "../acp-client";
import type {
  AntigravityQuotaStatus,
  AntigravityQuotaWindow,
  RunUsage,
} from "../types";

export type QuotaCommandRunner = (
  cmd: string[],
) => Promise<{ exitCode: number; stdout: string; stderr: string }>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readFiniteNonNegativeNumber(
  obj: Record<string, unknown>,
  keys: string[],
): number | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
      return val;
    }
  }
  return undefined;
}

function readNonEmptyString(
  obj: Record<string, unknown>,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

function clampPercent(value: number): number {
  const clamped = Math.min(100, Math.max(0, value));
  return Math.round(clamped * 100) / 100;
}

function extractTokenContainer(
  obj: Record<string, unknown>,
): Record<string, unknown> {
  const nestedKeys = ["usage", "tokenUsage", "usageMetadata", "metrics"];
  for (const key of nestedKeys) {
    const candidate = obj[key];
    if (isRecord(candidate)) {
      return candidate;
    }
  }
  return obj;
}

function hasQuotaMarkers(obj: Record<string, unknown>): boolean {
  if (
    "remaining_fraction" in obj ||
    "remainingFraction" in obj ||
    "groups" in obj ||
    "buckets" in obj
  ) {
    return true;
  }
  const command = isRecord(obj.command) ? obj.command : undefined;
  const data = isRecord(command?.data)
    ? command.data
    : isRecord(obj.data)
      ? obj.data
      : undefined;
  if (data && ("groups" in data || "buckets" in data)) {
    return true;
  }
  return false;
}

export function parseAntigravityRunUsage(raw: unknown): RunUsage | null {
  let rawUsageJson: string;
  let parsed: unknown;

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return null;
    }
    rawUsageJson = raw;
  } else if (isRecord(raw)) {
    parsed = raw;
    rawUsageJson = JSON.stringify(raw);
  } else {
    return null;
  }

  if (!isRecord(parsed)) return null;

  const container = extractTokenContainer(parsed);

  const inputTokens = readFiniteNonNegativeNumber(container, [
    "inputTokens",
    "input_tokens",
    "promptTokens",
    "prompt_tokens",
    "promptTokenCount",
  ]);
  const outputTokens = readFiniteNonNegativeNumber(container, [
    "outputTokens",
    "output_tokens",
    "completionTokens",
    "completion_tokens",
    "candidatesTokenCount",
  ]);
  const cacheReadTokens = readFiniteNonNegativeNumber(container, [
    "cacheReadTokens",
    "cache_read_tokens",
    "cacheReadInputTokens",
    "cache_read_input_tokens",
    "cachedContentTokenCount",
    "cachedTokens",
    "cached_tokens",
  ]);
  const cacheWriteTokens = readFiniteNonNegativeNumber(container, [
    "cacheWriteTokens",
    "cache_write_tokens",
    "cacheCreationInputTokens",
    "cache_creation_input_tokens",
  ]);

  const hasAnyTokenCount =
    inputTokens !== undefined ||
    outputTokens !== undefined ||
    cacheReadTokens !== undefined ||
    cacheWriteTokens !== undefined;

  if (!hasAnyTokenCount) {
    return null;
  }

  if (hasQuotaMarkers(parsed) && inputTokens === undefined && outputTokens === undefined) {
    return null;
  }

  const model =
    readNonEmptyString(container, ["model", "modelId", "model_id", "modelName", "model_name"]) ??
    readNonEmptyString(parsed, ["model", "modelId", "model_id", "modelName", "model_name"]);
  const durationMs =
    readFiniteNonNegativeNumber(container, ["durationMs", "duration_ms"]) ??
    readFiniteNonNegativeNumber(parsed, ["durationMs", "duration_ms"]);

  return {
    inputTokens: inputTokens ?? 0,
    outputTokens: outputTokens ?? 0,
    cacheReadTokens: cacheReadTokens ?? 0,
    cacheWriteTokens: cacheWriteTokens ?? 0,
    ...(model !== undefined ? { model } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    rawUsageJson,
  };
}

export function parseAntigravityQuotaStatus(
  raw: unknown,
  fetchedAt?: string,
): AntigravityQuotaStatus | null {
  let parsed: unknown;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return null;
    }
  } else if (isRecord(raw)) {
    parsed = raw;
  } else {
    return null;
  }

  if (!isRecord(parsed)) return null;

  const command = isRecord(parsed.command) ? parsed.command : undefined;
  const data = isRecord(command?.data)
    ? command.data
    : isRecord(parsed.data)
      ? parsed.data
      : parsed;

  const groups = Array.isArray(data.groups) ? data.groups : null;
  if (!groups) return null;

  const windows: AntigravityQuotaWindow[] = [];

  for (const groupEntry of groups) {
    if (!isRecord(groupEntry)) continue;
    const groupName =
      readNonEmptyString(groupEntry, ["name", "group", "label", "id"]) ?? "default";
    const buckets = Array.isArray(groupEntry.buckets) ? groupEntry.buckets : [];

    for (const bucket of buckets) {
      if (!isRecord(bucket)) continue;

      const fraction =
        typeof bucket.remaining_fraction === "number" &&
        Number.isFinite(bucket.remaining_fraction)
          ? bucket.remaining_fraction
          : typeof bucket.remainingFraction === "number" &&
              Number.isFinite(bucket.remainingFraction)
            ? bucket.remainingFraction
            : undefined;

      if (fraction === undefined) continue;

      const remainingPercent = clampPercent(fraction * 100);
      const usedPercent = clampPercent(100 - remainingPercent);
      const windowName =
        readNonEmptyString(bucket, ["window", "window_name", "windowName"]) ??
        "unknown";
      const label =
        readNonEmptyString(bucket, ["label", "model", "name"]) ??
        `${groupName} (${windowName})`;
      const resetsAt = readNonEmptyString(bucket, [
        "reset_time",
        "resetsAt",
        "resetTime",
      ]);

      windows.push({
        group: groupName,
        label,
        window: windowName,
        remainingPercent,
        usedPercent,
        ...(resetsAt !== undefined ? { resetsAt } : {}),
      });
    }
  }

  const summary =
    readNonEmptyString(parsed, ["summary"]) ??
    readNonEmptyString(data, ["summary"]) ??
    (windows.length > 0
      ? windows.map((w) => `${w.label}: ${w.remainingPercent}% remaining`).join(", ")
      : "No quota windows reported");

  return {
    harness: "antigravity",
    summary,
    windows,
    fetchedAt: fetchedAt ?? new Date().toISOString(),
  };
}

async function defaultQuotaRunner(
  cmd: string[],
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
}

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

  async queryQuotaStatus(
    runner: QuotaCommandRunner = defaultQuotaRunner,
  ): Promise<AntigravityQuotaStatus | null> {
    const result = await runner(["agy", "usage", "--json"]);
    if (result.exitCode !== 0 || !result.stdout.trim()) {
      return null;
    }
    return parseAntigravityQuotaStatus(result.stdout);
  }
}
