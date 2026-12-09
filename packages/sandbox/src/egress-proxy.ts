import http from "node:http";
import net from "node:net";

export class AllowlistEgressProxy {
  private server?: http.Server;
  constructor(
    private options: {
      allowedDomains: string[];
      gateway: { host: string; port: number };
      host?: string;
      port?: number;
      onBlocked?: (message: string) => void;
      log?: (message: string) => void;
    },
  ) {}
  setAllowedDomains(domains: string[]) {
    this.options.allowedDomains = [...new Set(domains)];
  }
  private allowed(host: string, port: number) {
    host = host.toLowerCase();
    return (
      (this.options.allowedDomains.some(
        (domain) => domain.toLowerCase() === host,
      ) &&
        (port === 80 || port === 443)) ||
      (host === this.options.gateway.host.toLowerCase() &&
        port === this.options.gateway.port)
    );
  }
  async start(): Promise<number> {
    if (this.server) throw new Error("Proxy already started");
    const server = http.createServer((req, res) => {
      let url: URL;
      try {
        url = new URL(req.url!);
      } catch {
        res.writeHead(400).end();
        return;
      }
      const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
      if (url.protocol !== "http:" || !this.allowed(url.hostname, port)) {
        (this.options.onBlocked ?? this.options.log ?? console.warn)(
          `Blocked egress: ${url.hostname}:${port}`,
        );
        res.writeHead(403).end("Forbidden");
        return;
      }
      const upstream = http.request(
        url,
        { method: req.method, headers: req.headers },
        (response) => {
          res.writeHead(response.statusCode || 502, response.headers);
          response.pipe(res);
        },
      );
      upstream.on("error", () => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      req.pipe(upstream);
    });
    server.on("connect", (req, socket, head) => {
      let url: URL;
      try {
        url = new URL(`http://${req.url}`);
      } catch {
        socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
        return;
      }
      const port = Number(url.port || 443);
      if (!this.allowed(url.hostname, port)) {
        (this.options.onBlocked ?? this.options.log ?? console.warn)(
          `Blocked egress: ${url.hostname}:${port}`,
        );
        socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
        return;
      }
      const upstream = net.connect(port, url.hostname, () => {
        socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) upstream.write(head);
        upstream.pipe(socket);
        socket.pipe(upstream);
      });
      upstream.on("error", () => socket.destroy());
      socket.on("error", () => upstream.destroy());
    });
    this.server = server;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(
        this.options.port ?? 0,
        this.options.host ?? "127.0.0.1",
        resolve,
      );
    });
    return (server.address() as net.AddressInfo).port;
  }
  async stop() {
    const server = this.server;
    this.server = undefined;
    if (server)
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
  }
}

export { AllowlistEgressProxy as EgressProxy };
