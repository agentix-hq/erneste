#!/usr/bin/env bun
import { hostname } from "node:os";
import { ConnectorDaemon } from "./daemon";
import { connectStdioServer, type StdioConfig } from "./stdio";
const args = process.argv.slice(2);
const options: Record<string, string> = {};
for (let i = 0; i < args.length; i += 2) {
  if (
    !["--url", "--token", "--name", "--config"].includes(args[i]!) ||
    !args[i + 1]
  )
    throw new Error(
      "Usage: erneste-connector --url <ws-url> --token <token> [--name <machine-name>] [--config <mcp-config.json>]",
    );
  options[args[i]!] = args[i + 1]!;
}
if (!options["--url"] || !options["--token"])
  throw new Error("Both --url and --token are required");
const daemon = new ConnectorDaemon({
  url: options["--url"],
  token: options["--token"],
  name: options["--name"] ?? hostname(),
});
const processes: Awaited<ReturnType<typeof connectStdioServer>>[] = [];
if (options["--config"]) {
  const config = (await Bun.file(options["--config"]).json()) as {
    mcpServers: Record<string, StdioConfig>;
  };
  for (const [name, server] of Object.entries(config.mcpServers))
    processes.push(await connectStdioServer(daemon, name, server));
}
daemon.start();
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    daemon.stop();
    for (const p of processes) p.close();
    process.exit(0);
  });
