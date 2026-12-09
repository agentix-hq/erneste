import { RemoteMcpClient } from './remote-mcp';

export interface NormalizedSearchResult {
  title: string;
  url: string;
  snippet: string;
  published?: string;
}

export interface NormalizedSearchResponse {
  provider: string;
  query: string;
  results: NormalizedSearchResult[];
  rawText?: string;
}

export interface WebSearchProvider {
  search(query: string): Promise<unknown>;
}

function extractMcpText(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return typeof raw === 'string' ? raw : '';
  const record = raw as Record<string, unknown>;
  if (Array.isArray(record.content)) {
    return record.content
      .map((item) =>
        item && typeof item === 'object' && typeof (item as Record<string, unknown>).text === 'string'
          ? String((item as Record<string, unknown>).text)
          : '',
      )
      .filter(Boolean)
      .join('\n\n');
  }
  return '';
}

function parseExaText(text: string): NormalizedSearchResult[] {
  const blocks = text.split(/\n---\n/).map((b) => b.trim()).filter(Boolean);
  const results: NormalizedSearchResult[] = [];
  for (const block of blocks) {
    const title = block.match(/^Title:\s*(.+)$/m)?.[1]?.trim() ?? '';
    const url = block.match(/^URL:\s*(.+)$/m)?.[1]?.trim() ?? '';
    const published = block.match(/^Published:\s*(.+)$/m)?.[1]?.trim();
    const highlightsIdx = block.indexOf('Highlights:');
    const snippet =
      highlightsIdx >= 0
        ? block.slice(highlightsIdx + 'Highlights:'.length).trim().slice(0, 600)
        : block.slice(0, 600);
    if (title || url) {
      results.push({
        title: title || url,
        url,
        snippet,
        ...(published && published !== 'N/A' ? { published } : {}),
      });
    }
  }
  return results;
}

export class SearXNGProvider implements WebSearchProvider {
  constructor(
    private url: string,
    private fetcher: (input: string | URL | Request, init?: RequestInit) => Promise<Response> = fetch,
  ) {}
  async search(query: string): Promise<NormalizedSearchResponse> {
    const url = new URL('/search', this.url);
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'json');
    const response = await this.fetcher(url);
    if (!response.ok) throw new Error(`Search HTTP ${response.status}`);
    const text = await response.text();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error(`SearXNG returned non-JSON response (HTTP ${response.status})`);
    }
    const rawResults = Array.isArray(parsed.results) ? parsed.results : [];
    const results: NormalizedSearchResult[] = rawResults.map((item) => {
      const r = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        title: String(r.title ?? r.url ?? ''),
        url: String(r.url ?? ''),
        snippet: String(r.content ?? r.snippet ?? ''),
        ...(typeof r.publishedDate === 'string' ? { published: r.publishedDate } : {}),
      };
    });
    return { provider: 'searxng', query, results };
  }
}

export class McpSearchProvider implements WebSearchProvider {
  constructor(
    private client: RemoteMcpClient,
    private tool: string,
    private argument = 'query',
    private providerName = 'mcp',
  ) {}
  async search(query: string): Promise<unknown> {
    const raw = await this.client.execute(this.tool, { [this.argument]: query });
    return this.normalize(query, raw);
  }
  protected normalize(query: string, raw: unknown): unknown {
    if (!raw || typeof raw !== 'object') return raw;
    const record = raw as Record<string, unknown>;
    // Firecrawl structuredContent.data.web
    const structured = record.structuredContent as Record<string, unknown> | undefined;
    const structuredData = structured?.data as Record<string, unknown> | undefined;
    if (Array.isArray(structuredData?.web)) {
      const results: NormalizedSearchResult[] = structuredData.web.map((item) => {
        const w = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        return {
          title: String(w.title ?? w.url ?? ''),
          url: String(w.url ?? ''),
          snippet: String(w.description ?? w.markdown ?? w.snippet ?? ''),
        };
      });
      return { provider: this.providerName, query, results };
    }
    const text = extractMcpText(raw);
    if (text) {
      // Firecrawl sometimes returns JSON string inside content[0].text
      if (text.trimStart().startsWith('{')) {
        try {
          const parsed = JSON.parse(text) as Record<string, unknown>;
          const web = Array.isArray(parsed.web)
            ? parsed.web
            : Array.isArray((parsed.data as Record<string, unknown> | undefined)?.web)
              ? ((parsed.data as Record<string, unknown>).web as unknown[])
              : null;
          if (web) {
            return {
              provider: this.providerName,
              query,
              results: web.map((item) => {
                const w = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
                return {
                  title: String(w.title ?? w.url ?? ''),
                  url: String(w.url ?? ''),
                  snippet: String(w.description ?? w.markdown ?? w.snippet ?? ''),
                };
              }),
            };
          }
        } catch {
          // Fall through to Exa/text parsing
        }
      }
      const exaResults = parseExaText(text);
      if (exaResults.length > 0) {
        return { provider: this.providerName, query, results: exaResults };
      }
      return { provider: this.providerName, query, results: [], rawText: text };
    }
    return raw;
  }
}

export class FirecrawlProvider extends McpSearchProvider {
  constructor(client: RemoteMcpClient) {
    super(client, 'firecrawl_search', 'query', 'firecrawl');
  }
}

export class ExaProvider extends McpSearchProvider {
  constructor(client: RemoteMcpClient) {
    super(client, 'web_search_exa', 'query', 'exa');
  }
}

export class WebSearchRouter implements WebSearchProvider {
  constructor(private providers: WebSearchProvider[]) {}
  async search(query: string) {
    let error: unknown;
    for (const provider of this.providers) {
      try {
        return await provider.search(query);
      } catch (e) {
        error = e;
      }
    }
    throw error ?? new Error('No search provider configured');
  }
}

/** SearXNG search provider. */
export {
  SearXNGProvider as SearxngProvider,
  FirecrawlProvider as FirecrawlMcpProvider,
  ExaProvider as ExaMcpProvider,
};
