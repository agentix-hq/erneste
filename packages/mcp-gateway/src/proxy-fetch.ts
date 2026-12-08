import * as dns from 'node:dns/promises';
import * as net from 'node:net';
import * as tls from 'node:tls';

export const ALLOWED_PROXY_PROTOCOLS = new Set(['http:', 'https:', 'socks5:', 'socks5h:']);

export type ProxyStrategy = 'failover' | 'round-robin';

export interface ResolvedProxy {
  id: string;
  name: string;
  url: string;
  username?: string;
  password?: string;
  enabled: boolean;
}

export interface ResolvedProxyGroup {
  id: string;
  name: string;
  strategy: ProxyStrategy;
  enabled: boolean;
  proxies: ResolvedProxy[];
}

export type ProxyTarget =
  | { kind: 'direct' }
  | { kind: 'proxy'; proxy: ResolvedProxy }
  | { kind: 'group'; group: ResolvedProxyGroup };

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export function validateProxyUrl(raw: string): URL {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid proxy URL');
  }
  if (!ALLOWED_PROXY_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(`Unsupported proxy protocol "${parsed.protocol}". Use http://, https://, socks5://, or socks5h://`);
  }
  if (!parsed.hostname) {
    throw new Error('Proxy URL must include a hostname');
  }
  return parsed;
}

export function buildProxyUrlWithAuth(proxy: Pick<ResolvedProxy, 'url' | 'username' | 'password'>): string {
  const parsed = validateProxyUrl(proxy.url);
  if (proxy.username) parsed.username = proxy.username;
  if (proxy.password) parsed.password = proxy.password;
  return parsed.toString();
}

function writeAll(socket: net.Socket, buf: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.write(buf, (err) => (err ? reject(err) : resolve()));
  });
}

function readExact(socket: net.Socket, length: number, existing: Buffer): Promise<{ data: Buffer; rest: Buffer }> {
  if (existing.length >= length) {
    return Promise.resolve({ data: existing.subarray(0, length), rest: existing.subarray(length) });
  }
  return new Promise((resolve, reject) => {
    let acc = existing;
    const onData = (chunk: Buffer) => {
      acc = Buffer.concat([acc, chunk]);
      if (acc.length >= length) {
        cleanup();
        resolve({ data: acc.subarray(0, length), rest: acc.subarray(length) });
      }
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const onClose = () => {
      cleanup();
      reject(new Error('SOCKS5 proxy closed connection unexpectedly'));
    };
    const cleanup = () => {
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
    };
    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('close', onClose);
  });
}

async function openSocks5Tunnel(proxy: ResolvedProxy, targetHost: string, targetPort: number): Promise<net.Socket> {
  const parsed = validateProxyUrl(proxy.url);
  const proxyPort = Number(parsed.port || 1080);
  const useRemoteDns = parsed.protocol === 'socks5h:';
  const username = proxy.username ?? (parsed.username ? decodeURIComponent(parsed.username) : '');
  const password = proxy.password ?? (parsed.password ? decodeURIComponent(parsed.password) : '');

  const socket = await new Promise<net.Socket>((resolve, reject) => {
    const s = net.connect({ host: parsed.hostname, port: proxyPort });
    s.once('connect', () => resolve(s));
    s.once('error', reject);
  });

  try {
    const methods = username ? [0x00, 0x02] : [0x00];
    await writeAll(socket, Buffer.from([0x05, methods.length, ...methods]));
    let { data: greeting, rest } = await readExact(socket, 2, Buffer.alloc(0));
    if (greeting[0] !== 0x05) throw new Error('Invalid SOCKS5 greeting response');
    const chosenMethod = greeting[1];
    if (chosenMethod === 0xff) throw new Error('SOCKS5 proxy rejected authentication methods');
    if (chosenMethod === 0x02) {
      const uBuf = Buffer.from(username, 'utf8');
      const pBuf = Buffer.from(password, 'utf8');
      await writeAll(socket, Buffer.concat([Buffer.from([0x01, uBuf.length]), uBuf, Buffer.from([pBuf.length]), pBuf]));
      const authRes = await readExact(socket, 2, rest);
      rest = authRes.rest;
      if (authRes.data[1] !== 0x00) throw new Error('SOCKS5 authentication failed');
    }

    let addrBuf: Buffer;
    let atyp: number;
    if (useRemoteDns || (!net.isIP(targetHost) && useRemoteDns)) {
      const hostBytes = Buffer.from(targetHost, 'utf8');
      atyp = 0x03;
      addrBuf = Buffer.concat([Buffer.from([hostBytes.length]), hostBytes]);
    } else {
      let resolvedIp = targetHost;
      if (!net.isIP(targetHost)) {
        const lookup = await dns.lookup(targetHost);
        resolvedIp = lookup.address;
      }
      if (net.isIPv4(resolvedIp)) {
        atyp = 0x01;
        addrBuf = Buffer.from(resolvedIp.split('.').map((n) => Number(n)));
      } else {
        atyp = 0x04;
        const hostBytes = Buffer.from(targetHost, 'utf8');
        atyp = 0x03;
        addrBuf = Buffer.concat([Buffer.from([hostBytes.length]), hostBytes]);
      }
    }

    const portBuf = Buffer.alloc(2);
    portBuf.writeUInt16BE(targetPort, 0);
    await writeAll(socket, Buffer.concat([Buffer.from([0x05, 0x01, 0x00, atyp]), addrBuf, portBuf]));

    const head = await readExact(socket, 4, rest);
    rest = head.rest;
    if (head.data[1] !== 0x00) {
      throw new Error(`SOCKS5 connect failed with reply code 0x${head.data[1].toString(16)}`);
    }
    const repAtyp = head.data[3];
    if (repAtyp === 0x01) {
      ({ rest } = await readExact(socket, 6, rest));
    } else if (repAtyp === 0x03) {
      const lenRes = await readExact(socket, 1, rest);
      ({ rest } = await readExact(socket, lenRes.data[0] + 2, lenRes.rest));
    } else if (repAtyp === 0x04) {
      ({ rest } = await readExact(socket, 18, rest));
    }
    return socket;
  } catch (err) {
    socket.destroy();
    throw err;
  }
}

async function socks5Fetch(proxy: ResolvedProxy, input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const reqUrl = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
  const isHttps = reqUrl.protocol === 'https:';
  const port = Number(reqUrl.port || (isHttps ? 443 : 80));
  const rawSocket = await openSocks5Tunnel(proxy, reqUrl.hostname, port);
  const stream: net.Socket = isHttps
    ? await new Promise<tls.TLSSocket>((resolve, reject) => {
        const ts = tls.connect({ socket: rawSocket, servername: reqUrl.hostname });
        ts.once('secureConnect', () => resolve(ts));
        ts.once('error', reject);
      })
    : rawSocket;

  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  if (init?.headers) {
    new Headers(init.headers).forEach((v, k) => headers.set(k, v));
  }
  headers.set('host', reqUrl.host);
  headers.set('connection', 'close');

  let bodyBuf: Buffer | undefined;
  if (init?.body !== undefined && init.body !== null) {
    if (typeof init.body === 'string') bodyBuf = Buffer.from(init.body, 'utf8');
    else if (init.body instanceof Uint8Array) bodyBuf = Buffer.from(init.body);
    else if (init.body instanceof ArrayBuffer) bodyBuf = Buffer.from(init.body);
    else bodyBuf = Buffer.from(String(init.body), 'utf8');
    if (!headers.has('content-length')) headers.set('content-length', String(bodyBuf.length));
  }

  let rawReq = `${method} ${reqUrl.pathname}${reqUrl.search} HTTP/1.1\r\n`;
  headers.forEach((v, k) => {
    rawReq += `${k}: ${v}\r\n`;
  });
  rawReq += '\r\n';

  const responseBuf = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const onAbort = () => {
      stream.destroy();
      reject(new Error('Request aborted'));
    };
    init?.signal?.addEventListener('abort', onAbort, { once: true });
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.once('end', () => {
      init?.signal?.removeEventListener('abort', onAbort);
      resolve(Buffer.concat(chunks));
    });
    stream.once('error', (err) => {
      init?.signal?.removeEventListener('abort', onAbort);
      reject(err);
    });
    stream.write(rawReq);
    if (bodyBuf) stream.write(bodyBuf);
    stream.end();
  });

  const sep = responseBuf.indexOf('\r\n\r\n');
  if (sep < 0) throw new Error('Malformed HTTP response from SOCKS5 proxy');
  const headerLines = responseBuf.subarray(0, sep).toString('latin1').split('\r\n');
  const statusMatch = headerLines[0]?.match(/^HTTP\/\d\.\d\s+(\d+)\s*(.*)$/);
  const status = statusMatch ? Number(statusMatch[1]) : 502;
  const statusText = statusMatch ? statusMatch[2] : '';
  const resHeaders = new Headers();
  for (const line of headerLines.slice(1)) {
    const idx = line.indexOf(':');
    if (idx > 0) resHeaders.append(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
  }
  const body = new Uint8Array(responseBuf.subarray(sep + 4));
  return new Response(body, { status, statusText, headers: resHeaders });
}

export async function fetchViaSingleProxy(
  proxy: ResolvedProxy,
  input: string | URL | Request,
  init?: RequestInit,
  baseFetch: FetchLike = fetch,
): Promise<Response> {
  const parsed = validateProxyUrl(proxy.url);
  if (parsed.protocol === 'socks5:' || parsed.protocol === 'socks5h:') {
    return socks5Fetch(proxy, input, init);
  }
  const proxyUrl = buildProxyUrlWithAuth(proxy);
  const proxiedInit = { ...(init ?? {}), proxy: proxyUrl } as RequestInit & { proxy: string };
  return baseFetch(input, proxiedInit);
}

export class ProxyRouter {
  private rrCursors = new Map<string, number>();

  createFetch(
    resolveTarget: () => ProxyTarget,
    options: { baseFetch?: FetchLike; singleProxyFetch?: (proxy: ResolvedProxy, input: string | URL | Request, init?: RequestInit) => Promise<Response> } = {},
  ): FetchLike {
    const baseFetch = options.baseFetch ?? fetch;
    const execSingle =
      options.singleProxyFetch ??
      ((proxy, input, init) => fetchViaSingleProxy(proxy, input, init, baseFetch));

    return async (input, init) => {
      const target = resolveTarget();
      if (target.kind === 'direct') {
        return baseFetch(input, init);
      }
      if (target.kind === 'proxy') {
        if (!target.proxy.enabled) {
          throw new Error(`Tool proxy "${target.proxy.name}" is disabled`);
        }
        return execSingle(target.proxy, input, init);
      }
      const { group } = target;
      if (!group.enabled) {
        throw new Error(`Proxy group "${group.name}" is disabled`);
      }
      const enabledMembers = group.proxies.filter((p) => p.enabled);
      if (enabledMembers.length === 0) {
        throw new Error(`Proxy group "${group.name}" has no enabled proxies`);
      }

      if (group.strategy === 'failover') {
        let lastErr: unknown;
        for (const member of enabledMembers) {
          try {
            return await execSingle(member, input, init);
          } catch (err) {
            lastErr = err;
          }
        }
        throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
      }

      // round-robin: rotate across enabled members; on failure, retry the next enabled proxy once
      const cursor = this.rrCursors.get(group.id) ?? 0;
      this.rrCursors.set(group.id, (cursor + 1) % enabledMembers.length);
      const firstIndex = cursor % enabledMembers.length;
      try {
        return await execSingle(enabledMembers[firstIndex], input, init);
      } catch (firstErr) {
        if (enabledMembers.length < 2) throw firstErr;
        const nextIndex = (firstIndex + 1) % enabledMembers.length;
        return await execSingle(enabledMembers[nextIndex], input, init);
      }
    };
  }
}
