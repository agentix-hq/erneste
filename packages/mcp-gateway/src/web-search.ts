 import { RemoteMcpClient } from './remote-mcp';
export interface WebSearchProvider {
  search(query: string): Promise<unknown>;
}
export class SearXNGProvider implements WebSearchProvider {
  constructor(
    private url: string,
    private fetcher: (input: string | URL | Request, init?: RequestInit) => Promise<Response> = fetch,
  ) {}
  async search(query: string) {
    const url = new URL('/search', this.url);
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'json');
    const response = await this.fetcher(url);
    if (!response.ok) throw new Error(`Search HTTP ${response.status}`);
    return response.json();
  }
}
export class McpSearchProvider implements WebSearchProvider {
  constructor(
    private client: RemoteMcpClient,
    private tool: string,
    private argument = 'query',
  ) {}
  search(query: string) {
    return this.client.execute(this.tool, { [this.argument]: query });
  }
}
export class FirecrawlProvider extends McpSearchProvider {
  constructor(client: RemoteMcpClient) {
    super(client, 'firecrawl_search');
  }
}
export class ExaProvider extends McpSearchProvider {
  constructor(client: RemoteMcpClient) {
    super(client, 'web_search_exa');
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
