export interface PiProviderEntry {
  id: string;
  apiKey?: string;
  baseUrl?: string;
  api?: string;
  name?: string;
  models: Array<string | { id: string; name?: string; reasoning?: boolean; contextWindow?: number; maxTokens?: number }>;
}

export function loadPiAuthConfig(authPath?: string, env?: Record<string, string | undefined>): PiProviderEntry[];

export function discoverOpenAiCompatibleModels(
  provider: Partial<PiProviderEntry>,
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>,
): Promise<Array<{ id: string; name: string }>>;

export function parseMcpResponse(response: Response): Promise<Record<string, any> | null>;

export function createMcpHttpClient(
  serverConfig: { name?: string; type?: string; url: string; headers?: Array<{ name: string; value: string }> },
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>,
): {
  name: string;
  url: string;
  listTools(): Promise<Array<Record<string, any>>>;
  callTool(name: string, args?: Record<string, unknown>): Promise<Record<string, any> | null>;
};

export function createPiBridge(options: {
  send: (msg: Record<string, unknown>) => void;
  dbPath?: string;
  authPath?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof globalThis.fetch;
  openRuntimeFn?: (ctx: Record<string, unknown>) => Promise<Record<string, any>>;
}): {
  handleMessage(msg: Record<string, unknown>): Promise<void>;
  close(): Promise<void>;
};
