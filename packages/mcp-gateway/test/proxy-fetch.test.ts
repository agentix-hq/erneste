import { describe, expect, test } from 'bun:test';
import {
  buildProxyUrlWithAuth,
  ProxyRouter,
  validateProxyUrl,
  type ResolvedProxy,
} from '../src/proxy-fetch';

describe('proxy-fetch', () => {
  test('validates supported proxy protocols and rejects invalid ones', () => {
    expect(validateProxyUrl('http://127.0.0.1:8080').protocol).toBe('http:');
    expect(validateProxyUrl('https://proxy.example.com:8443').protocol).toBe('https:');
    expect(validateProxyUrl('socks5://127.0.0.1:1080').protocol).toBe('socks5:');
    expect(validateProxyUrl('socks5h://127.0.0.1:1080').protocol).toBe('socks5h:');
    expect(() => validateProxyUrl('ftp://proxy.example.com')).toThrow(/Unsupported proxy protocol/);
    expect(() => validateProxyUrl('not-a-url')).toThrow(/Invalid proxy URL/);
  });

  test('injects credentials into proxy URL', () => {
    const url = buildProxyUrlWithAuth({
      url: 'http://proxy.local:3128',
      username: 'alice',
      password: 'secret',
    });
    expect(url).toBe('http://alice:secret@proxy.local:3128/');
  });

  test('failover skips disabled proxies and falls back to next enabled member', async () => {
    const router = new ProxyRouter();
    const tried: string[] = [];
    const proxies: ResolvedProxy[] = [
      { id: 'p0', name: 'Disabled', url: 'http://p0:8080', enabled: false },
      { id: 'p1', name: 'Down', url: 'http://p1:8080', enabled: true },
      { id: 'p2', name: 'Healthy', url: 'http://p2:8080', enabled: true },
    ];
    const fn = router.createFetch(
      () => ({
        kind: 'group',
        group: { id: 'g1', name: 'Failover', strategy: 'failover', enabled: true, proxies },
      }),
      {
        singleProxyFetch: async (proxy) => {
          tried.push(proxy.id);
          if (proxy.id === 'p1') throw new Error('ECONNREFUSED');
          return new Response('ok');
        },
      },
    );

    const res = await fn('https://example.com');
    expect(await res.text()).toBe('ok');
    expect(tried).toEqual(['p1', 'p2']);
  });

  test('round-robin rotates across enabled proxies and retries next proxy once on failure', async () => {
    const router = new ProxyRouter();
    const tried: string[] = [];
    const proxies: ResolvedProxy[] = [
      { id: 'p1', name: 'One', url: 'http://p1:8080', enabled: true },
      { id: 'p2', name: 'Two', url: 'http://p2:8080', enabled: true },
    ];
    let failFirst = false;
    const fn = router.createFetch(
      () => ({
        kind: 'group',
        group: { id: 'g2', name: 'RR', strategy: 'round-robin', enabled: true, proxies },
      }),
      {
        singleProxyFetch: async (proxy) => {
          tried.push(proxy.id);
          if (failFirst && proxy.id === 'p1') {
            failFirst = false;
            throw new Error('temporary error');
          }
          return new Response(proxy.id);
        },
      },
    );

    expect(await (await fn('https://example.com')).text()).toBe('p1');
    expect(await (await fn('https://example.com')).text()).toBe('p2');
    failFirst = true;
    expect(await (await fn('https://example.com')).text()).toBe('p2');
    expect(tried).toEqual(['p1', 'p2', 'p1', 'p2']);
  });

  test('fails closed when proxy group has no enabled proxies', async () => {
    const router = new ProxyRouter();
    const fn = router.createFetch(() => ({
      kind: 'group',
      group: {
        id: 'g3',
        name: 'Empty',
        strategy: 'failover',
        enabled: true,
        proxies: [{ id: 'p1', name: 'Off', url: 'http://p1:8080', enabled: false }],
      },
    }));
    await expect(fn('https://example.com')).rejects.toThrow(/has no enabled proxies/);
  });
});
