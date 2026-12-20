import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { decryptSecret } from '@erneste/mcp-gateway';
import type { HarnessAdapter } from '@erneste/acp-bridge';
import type { ErnesteDb } from './db/index';
import * as schema from './db/schema';
import { runOpenAiChatCompletion } from './direct-api';
import { getOAuthSecretKey } from './oauth-store';

export const DEFAULT_TTS_CLEANUP_PROMPT =
  'Rewrite the text so it sounds natural when read aloud by a text-to-speech model. Expand numbers, dates, times, currencies, percentages, and common abbreviations into natural spoken words. Remove residual markdown symbols or raw URLs while preserving the exact meaning. Output only the spoken text with no commentary.';

export const DEFAULT_SESSION_SUMMARY_PROMPT =
  'Summarize the latest exchange in one very brief plain-text sentence (no markdown, no bullet points, no quotes, under 100 characters) suitable for a compact session card.';

export const DEFAULT_FOLLOW_UP_SUGGESTIONS_PROMPT =
  'Given the latest user and assistant exchange, suggest 0 to 3 concise, concrete follow-up prompts the user might send next (under 80 characters each, written from the user perspective). Return ONLY valid JSON in the form {"suggestions": ["..."]}. If nothing concrete is needed, return {"suggestions": []}.';

export const InternalGenerationConfigSchema = z.object({
  enabled: z.boolean().default(false),
  engineType: z.enum(['direct-openai', 'harness']).default('direct-openai'),
  providerId: z.string().trim().max(128).optional(),
  harness: z.string().trim().max(128).optional(),
  model: z.string().trim().max(256).optional(),
  systemPrompt: z.string().trim().min(1).max(4096),
  timeoutMs: z.number().int().min(1000).max(30000).default(8000),
});

export type InternalGenerationConfig = z.infer<typeof InternalGenerationConfigSchema>;

export function defaultTtsCleanupConfig(): InternalGenerationConfig {
  return {
    enabled: false,
    engineType: 'direct-openai',
    systemPrompt: DEFAULT_TTS_CLEANUP_PROMPT,
    timeoutMs: 8000,
  };
}

export function defaultSessionSummaryConfig(): InternalGenerationConfig {
  return {
    enabled: false,
    engineType: 'direct-openai',
    systemPrompt: DEFAULT_SESSION_SUMMARY_PROMPT,
    timeoutMs: 8000,
  };
}

export function defaultFollowUpSuggestionsConfig(): InternalGenerationConfig {
  return {
    enabled: false,
    engineType: 'direct-openai',
    systemPrompt: DEFAULT_FOLLOW_UP_SUGGESTIONS_PROMPT,
    timeoutMs: 8000,
  };
}

export function sanitizeInternalGenerationOutput(raw: string, opts?: { preserveQuotes?: boolean }): string {
  let out = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!opts?.preserveQuotes && out.length >= 2) {
    if ((out.startsWith('"') && out.endsWith('"')) || (out.startsWith("'") && out.endsWith("'"))) {
      out = out.slice(1, -1).trim();
    }
  }
  return out;
}

export function parseFollowUpSuggestions(raw: string): string[] {
  let cleaned = sanitizeInternalGenerationOutput(raw, { preserveQuotes: true });
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    cleaned = fenced[1].trim();
  }
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    const arr = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { suggestions?: unknown }).suggestions)
        ? (parsed as { suggestions: unknown[] }).suggestions
        : [];
    return arr
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.replace(/\s+/g, ' ').trim())
      .filter((item) => item.length > 0)
      .slice(0, 3)
      .map((item) => (item.length > 120 ? `${item.slice(0, 117)}...` : item));
  } catch {
    return [];
  }
}

export function loadInternalGenerationConfig(
  db: ErnesteDb,
  key: 'internal_generation_summary' | 'internal_generation_followups',
  fallbackFactory: () => InternalGenerationConfig,
): InternalGenerationConfig {
  const fallback = fallbackFactory();
  const row = db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key)).get();
  if (!row) return fallback;
  try {
    const parsed = JSON.parse(row.value) as Partial<InternalGenerationConfig>;
    const merged = {
      ...fallback,
      ...parsed,
      systemPrompt:
        typeof parsed.systemPrompt === 'string' && parsed.systemPrompt.trim()
          ? parsed.systemPrompt.trim()
          : fallback.systemPrompt,
    };
    const validated = InternalGenerationConfigSchema.safeParse(merged);
    return validated.success ? validated.data : fallback;
  } catch {
    return fallback;
  }
}

export function saveInternalGenerationConfig(
  db: ErnesteDb,
  key: 'internal_generation_summary' | 'internal_generation_followups',
  config: InternalGenerationConfig,
): InternalGenerationConfig {
  const validated = InternalGenerationConfigSchema.parse(config);
  const value = JSON.stringify(validated);
  const now = new Date().toISOString();
  const existing = db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key)).get();
  if (existing) {
    db.update(schema.appSettings).set({ value, updatedAt: now }).where(eq(schema.appSettings.key, key)).run();
  } else {
    db.insert(schema.appSettings).values({ key, value, updatedAt: now }).run();
  }
  return validated;
}

export interface InternalGenerationDeps {
  db: ErnesteDb;
  adapters?: { get(id: string): HarnessAdapter | undefined };
  workspaceDir?: string;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
}

export interface InternalGenerationResult {
  ok: boolean;
  text: string;
  usedFallback: boolean;
  latencyMs: number;
  error?: string;
}

export async function runInternalGeneration(
  input: string,
  config: InternalGenerationConfig,
  deps: InternalGenerationDeps,
  opts?: { preserveQuotes?: boolean; maxOutputChars?: number },
): Promise<InternalGenerationResult> {
  const started = performance.now();
  const elapsed = () => Math.max(0, Math.round(performance.now() - started));

  if (!config.enabled) {
    return { ok: true, text: input, usedFallback: false, latencyMs: 0 };
  }

  const timeoutMs = Math.min(30_000, Math.max(1000, config.timeoutMs || 8000));
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = deps.signal ? AbortSignal.any([deps.signal, timeoutSignal]) : timeoutSignal;

  try {
    let rawOutput = '';

    if (config.engineType === 'direct-openai') {
      const providerId = config.providerId?.trim();
      if (!providerId) {
        throw new Error('No Direct API provider selected for internal generation');
      }
      const dp = deps.db
        .select()
        .from(schema.directApiProviders)
        .where(eq(schema.directApiProviders.id, providerId))
        .get();
      if (!dp || !dp.enabled) {
        throw new Error(`Direct API provider "${providerId}" not found or disabled`);
      }
      const model = config.model?.trim() || dp.modelId?.trim();
      if (!model) {
        throw new Error(`No model configured for Direct API provider "${dp.name}"`);
      }
      rawOutput = await runOpenAiChatCompletion({
        baseUrl: dp.baseUrl,
        model,
        apiKey: dp.apiKeyEnc ? decryptSecret(dp.apiKeyEnc, getOAuthSecretKey()) : undefined,
        allowInsecureTls: dp.allowInsecureTls,
        system: config.systemPrompt,
        prompt: input,
        timeoutMs,
        signal,
        fetcher: deps.fetcher,
      });
    } else {
      const harnessId = config.harness?.trim();
      if (!harnessId) {
        throw new Error('No ACP harness selected for internal generation');
      }
      const adapter = deps.adapters?.get(harnessId);
      if (!adapter) {
        throw new Error(`ACP harness adapter "${harnessId}" is not available`);
      }
      const workspaceDir = deps.workspaceDir || process.cwd();
      // Always pass empty mcpServers ([]) so internal generation runs with zero tools.
      const sessionId = await adapter.startSession(workspaceDir, []);
      try {
        if (signal.aborted) {
          throw new Error('Internal generation aborted');
        }
        if (config.model?.trim()) {
          await adapter.setModel?.(sessionId, config.model.trim());
        }
        const combinedPrompt = `${config.systemPrompt.trim()}\n\n---\n\n${input}`;
        for await (const ev of adapter.sendPrompt(sessionId, combinedPrompt)) {
          if (signal.aborted) {
            throw new Error('Internal generation timed out');
          }
          if (ev.type === 'text_delta') {
            rawOutput += ev.text;
          } else if (ev.type === 'error') {
            throw new Error(ev.message || 'ACP internal generation error');
          }
        }
      } catch (err) {
        if (signal.aborted) {
          await adapter.cancel(sessionId).catch(() => {});
        }
        throw err;
      }
    }

    const sanitized = sanitizeInternalGenerationOutput(rawOutput, {
      preserveQuotes: opts?.preserveQuotes,
    });
    if (!sanitized) {
      throw new Error('Internal generation returned empty output');
    }
    const maxChars = opts?.maxOutputChars ?? 16_384;
    const bounded = sanitized.length > maxChars ? sanitized.slice(0, maxChars).trim() : sanitized;

    return {
      ok: true,
      text: bounded,
      usedFallback: false,
      latencyMs: elapsed(),
    };
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : 'Internal generation failed';
    console.warn(`[internal-generation] fail-open fallback (${elapsed()}ms): ${message}`);
    return {
      ok: false,
      text: input,
      usedFallback: true,
      latencyMs: elapsed(),
      error: message,
    };
  }
}
