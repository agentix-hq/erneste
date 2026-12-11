export interface TestSuiteOverrides {
  agentId?: string;
  presetId?: string;
  model?: string;
  modifiedPrompt?: string;
}

export interface TestSuiteVariant extends TestSuiteOverrides {
  id: string;
}

export interface TestSuiteCase extends TestSuiteOverrides {
  id: string;
  prompt: string;
  expectAgent: string;
}

export interface TestSuiteV1 {
  version: 1;
  name?: string;
  defaults?: TestSuiteOverrides;
  variants: TestSuiteVariant[];
  set: TestSuiteCase[];
}

export interface TestClientOptions {
  baseUrl: string;
  apiKey: string;
  fetcher?: typeof fetch;
}

export interface TestClient {
  validateSuite<T = unknown>(suite: TestSuiteV1): Promise<T>;
  runSuite<T = unknown>(suite: TestSuiteV1): Promise<T>;
  listRuns<T = unknown>(): Promise<T>;
  getRun<T = unknown>(runId: string): Promise<T>;
  rerun<T = unknown>(runId: string): Promise<T>;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

export function createTestClient(options: TestClientOptions): TestClient {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const fetcher = options.fetcher ?? globalThis.fetch;

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const url = `${baseUrl}${path}`;
    const init: RequestInit = {
      method,
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        'Content-Type': 'application/json',
      },
    };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
    }

    const res = await fetcher(url, init);
    if (!res.ok) {
      let detail = '';
      try {
        const text = await res.text();
        if (text) detail = `: ${text}`;
      } catch {
        // ignore body read errors
      }
      throw new Error(`Erneste Test SDK request failed (${method} ${path} -> ${res.status} ${res.statusText})${detail}`);
    }

    return (await res.json()) as T;
  }

  return {
    validateSuite: <T = unknown>(suite: TestSuiteV1) =>
      request<T>('POST', '/api/test-pipelines/validate', suite),
    runSuite: <T = unknown>(suite: TestSuiteV1) =>
      request<T>('POST', '/api/test-pipelines/runs', suite),
    listRuns: <T = unknown>() =>
      request<T>('GET', '/api/test-pipelines/runs'),
    getRun: <T = unknown>(runId: string) =>
      request<T>('GET', `/api/test-pipelines/runs/${encodeURIComponent(runId)}`),
    rerun: <T = unknown>(runId: string) =>
      request<T>('POST', `/api/test-pipelines/runs/${encodeURIComponent(runId)}/rerun`),
  };
}
