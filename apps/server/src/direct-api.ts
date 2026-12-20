export interface DirectApiRequestOptions {
  baseUrl: string;
  apiKey?: string;
  allowInsecureTls?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
}

function buildFetchInit(
  opts: DirectApiRequestOptions,
  extra: RequestInit = {},
): RequestInit & { tls?: { rejectUnauthorized: boolean } } {
  const headers = new Headers(extra.headers);
  if (opts.apiKey) headers.set('Authorization', `Bearer ${opts.apiKey}`);
  headers.set('Accept', 'application/json');
  const timeoutSignal = AbortSignal.timeout(opts.timeoutMs ?? 15_000);
  return {
    ...extra,
    headers,
    signal: opts.signal ? AbortSignal.any([opts.signal, timeoutSignal]) : timeoutSignal,
    ...(opts.allowInsecureTls ? { tls: { rejectUnauthorized: false } } : {}),
  };
}

/** Auto-discover model IDs from an OpenAI-compatible endpoint (/models or /v1/models). */
export async function discoverOpenAiModels(opts: DirectApiRequestOptions): Promise<string[]> {
  const base = opts.baseUrl.trim().replace(/\/+$/, '');
  const fn = opts.fetcher ?? fetch;
  const candidates = base.endsWith('/v1') ? [`${base}/models`] : [`${base}/v1/models`, `${base}/models`];
  let lastError: unknown;
  for (const url of candidates) {
    try {
      const res = await fn(url, buildFetchInit(opts, { method: 'GET' }));
      if (!res.ok) {
        lastError = new Error(`HTTP ${res.status} from ${url}`);
        continue;
      }
      const payload = (await res.json()) as { data?: Array<{ id?: string }> } | Array<{ id?: string }>;
      const list = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : [];
      return list.map((item) => String(item?.id ?? '').trim()).filter(Boolean);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError ?? 'Model discovery failed'));
}

/** Run a single non-streaming OpenAI-compatible chat completion. */
export async function runOpenAiChatCompletion(
  opts: DirectApiRequestOptions & { model: string; prompt: string; system?: string },
): Promise<string> {
  const base = opts.baseUrl.trim().replace(/\/+$/, '');
  const url = base.endsWith('/v1') ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
  const fn = opts.fetcher ?? fetch;
  const messages: Array<{ role: string; content: string }> = [];
  if (opts.system?.trim()) messages.push({ role: 'system', content: opts.system.trim() });
  messages.push({ role: 'user', content: opts.prompt });

  const res = await fn(
    url,
    buildFetchInit(opts, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: opts.model,
        messages,
        temperature: 0,
        stream: false,
      }),
    }),
  );
  if (!res.ok) throw new Error(`OpenAI API HTTP ${res.status}`);
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string }; text?: string }>;
  };
  return String(data?.choices?.[0]?.message?.content ?? data?.choices?.[0]?.text ?? '').trim();
}

/** Run a Jev-compatible Decision Model `choice` call for routing. */
export async function runJevChoice(
  opts: DirectApiRequestOptions & {
    model: string;
    state: string;
    instructions: string;
    options: string[];
  },
): Promise<{ selected: string; confidence?: number }> {
  const url = opts.baseUrl.trim();
  const fn = opts.fetcher ?? fetch;
  const res = await fn(
    url,
    buildFetchInit(opts, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: opts.model || 'jev-latest',
        state: opts.state,
        questions: {
          route: {
            type: 'choice',
            instructions: opts.instructions,
            options: opts.options,
          },
        },
      }),
    }),
  );
  if (!res.ok) throw new Error(`Jev API HTTP ${res.status}`);
  const data = (await res.json()) as {
    choices?: { route?: { selected?: string; confidence?: number } };
    selected?: string;
    choice?: string;
    id?: string;
  };
  const selected = String(
    data?.choices?.route?.selected ?? data?.selected ?? data?.choice ?? data?.id ?? '',
  ).trim();
  return {
    selected,
    confidence: data?.choices?.route?.confidence,
  };
}

export interface RoutableAgent {
  id: string;
  name: string;
  description: string;
}

/** Filter eligible agents using optional whitelist and blacklist. */
export function filterEligibleAgents(
  allAgents: RoutableAgent[],
  whitelistIds: string[],
  blacklistIds: string[],
): RoutableAgent[] {
  const blacklist = new Set(blacklistIds);
  const whitelist = new Set(whitelistIds);
  return allAgents.filter((a) => {
    if (blacklist.has(a.id)) return false;
    if (whitelist.size > 0 && !whitelist.has(a.id)) return false;
    return true;
  });
}

/** Build the LLM routing prompt. */
export function buildRouterPrompt(
  query: string,
  candidates: RoutableAgent[],
  extraInstructions?: string,
): string {
  const list = candidates
    .map((a) => `${a.id}: ${a.name}${a.description ? ` — ${a.description}` : ''}`)
    .join('\n');
  return [
    extraInstructions?.trim(),
    `Route this request: ${query}`,
    `To one of the agents:\n[${list}]`,
    'Output ONLY the exact agent id for the one to route to.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Extract a matching candidate agent ID from raw model output. */
export function parseRoutedAgentId(rawOutput: string, candidates: RoutableAgent[]): string | null {
  const trimmed = rawOutput.trim();
  if (!trimmed) return null;
  const exact = candidates.find((c) => c.id === trimmed);
  if (exact) return exact.id;
  for (const c of candidates) {
    if (trimmed.includes(c.id)) return c.id;
  }
  const lower = trimmed.toLowerCase();
  const byName = candidates.find((c) => c.name.toLowerCase() === lower || lower.includes(c.name.toLowerCase()));
  return byName?.id ?? null;
}
