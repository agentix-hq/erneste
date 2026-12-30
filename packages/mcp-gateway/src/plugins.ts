import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { encryptSecret, decryptSecret } from './secrets';
import { computeSha256Hex } from './plugin-trust';
import { obsidianPlugin } from './starter-plugins/obsidian';
import { createHttpHomeAssistantAdapter, homeAssistantPlugin } from './starter-plugins/home-assistant';
import { imapPlugin } from './starter-plugins/imap';
import { caldavPlugin } from './starter-plugins/caldav';
import { opencodeBrowsePlugin } from './starter-plugins/opencode-browse';
import { weatherPlugin } from './starter-plugins/weather';
import type { ConnectorToolTransport } from './remote-mcp';

export interface ToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface ToolDefinition {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  annotations?: ToolAnnotations;
}

export function deriveToolAccessKind(
  annotations?: ToolAnnotations,
): 'read' | 'write' | 'destructive' {
  if (annotations?.readOnlyHint === true) return 'read';
  if (annotations?.destructiveHint === true) return 'destructive';
  return 'write';
}
export interface PluginFieldSpec {
  name: string;
  type?: 'string' | 'boolean';
  required?: boolean;
  default?: string;
  description?: string;
}
export interface PluginStaticPipelineSpec {
  id: string;
  description?: string;
  /** Human-friendly patterns (`"turn off $QUERY"`) or named-group regexes. */
  patterns: string[];
  /** Coarse access hint for UI badges and validation. */
  access?: 'read' | 'write' | 'destructive';
  /** Optional list of plugin tool names invoked by this pipeline. */
  tools?: string[];
}

export interface StaticPipelineContext {
  transcript: string;
  pipelineId?: string;
  satelliteId?: string;
  signal: AbortSignal;
  callTool(toolName: string, args: Record<string, unknown>): Promise<unknown>;
}

export interface StaticPipelineResult {
  reply: string;
  data?: unknown;
}

export interface PluginManifest {
  id: string;
  name?: string;
  description?: string;
  version?: string;
  entrypoint?: string;
  artifact?: string;
  enabled?: boolean;
  sha256?: string;
  signature?: string;
  publisherKeyId?: string;
  requestedAccess?: string[];
  configSchema?: {
    configFields?: PluginFieldSpec[];
    secretFields?: PluginFieldSpec[];
  };
  registryId?: string;
  registryName?: string;
  registrySource?: string;
  config?: string[];
  secrets?: string[];
  configFields?: PluginFieldSpec[];
  secretFields?: PluginFieldSpec[];
  tools?: ToolDefinition[];
  staticPipelines?: PluginStaticPipelineSpec[];
}
export interface PluginCatalogEntry {
  registryId: string;
  registryName: string;
  registrySource: string;
  manifest: PluginManifest;
  baseDir?: string;
}
export interface SubpolarRegistryDocument {
  version?: string | number;
  plugins: PluginManifest[];
}
export interface PluginConnectionTestResult {
  ok: boolean;
  message?: string;
  latencyMs?: number;
}
export interface Plugin {
  manifest: PluginManifest;
  execute(name: string, args: Record<string, unknown>): Promise<unknown>;
  testConnection?: () => Promise<PluginConnectionTestResult>;
  executeStaticPipeline?(
    id: string,
    slots: Record<string, string>,
    ctx: StaticPipelineContext,
  ): Promise<StaticPipelineResult>;
}

let sdkShimRegistered = false;
function ensureSubpolarSdkShim() {
  if (sdkShimRegistered || typeof Bun === 'undefined' || typeof Bun.plugin !== 'function') return;
  sdkShimRegistered = true;
  Bun.plugin({
    name: 'erneste-subpolar-plugin-sdk',
    setup(build) {
      build.module('@subpolar/plugin-sdk', () => ({
        exports: {
          definePlugin: <T,>(plugin: T): T => plugin,
          PluginError: class PluginError extends Error {
            code: string;
            constructor(code: string, message: string) {
              super(message);
              this.code = code;
            }
          },
        },
        loader: 'object',
      }));
    },
  });
}

function normalizeFields(
  names?: string[],
  specs?: PluginFieldSpec[],
): PluginFieldSpec[] {
  const byName = new Map<string, PluginFieldSpec>();
  for (const name of names ?? []) byName.set(name, { name, required: true });
  for (const spec of specs ?? [])
    byName.set(spec.name, { required: true, ...spec });
  return [...byName.values()];
}

function parseRegistryCatalog(raw: unknown): PluginManifest[] {
  if (Array.isArray(raw)) return raw as PluginManifest[];
  if (
    raw &&
    typeof raw === 'object' &&
    Array.isArray((raw as SubpolarRegistryDocument).plugins)
  ) {
    return (raw as SubpolarRegistryDocument).plugins;
  }
  throw new Error('Invalid plugin registry catalog format');
}

/** Registry and configuration store for local and subpolar-tools registry plugins. */
export class PluginHost implements ConnectorToolTransport {
  readonly configurations = new Map<
    string,
    { config: Record<string, string>; secrets: Record<string, string> }
  >();
  private registry = new Map<
    string,
    { manifest: PluginManifest; baseDir?: string }
  >();
  private catalogByRegistry = new Map<string, PluginCatalogEntry>();

  private async fetchRegistryCatalog(
    source: string | URL,
    fetcher: typeof fetch = fetch,
  ): Promise<{ manifests: PluginManifest[]; baseDir?: string; sourceStr: string }> {
    let raw: unknown;
    let baseDir: string | undefined;
    const sourceStr = source instanceof URL ? source.href : source;
    if (sourceStr.startsWith('http://') || sourceStr.startsWith('https://')) {
      const res = await fetcher(sourceStr);
      if (!res.ok) throw new Error(`Plugin registry HTTP ${res.status}`);
      raw = await res.json();
    } else {
      const filePath = sourceStr.startsWith('file://')
        ? fileURLToPath(sourceStr)
        : sourceStr;
      baseDir = dirname(filePath);
      raw = JSON.parse(await readFile(filePath, 'utf8'));
    }
    return { manifests: parseRegistryCatalog(raw), baseDir, sourceStr };
  }

  /** Load a local or remote subpolar-tools plugin registry (catalog.json). */
  async loadRegistry(
    source: string | URL,
    fetcher: typeof fetch = fetch,
  ): Promise<PluginManifest[]> {
    const { manifests, baseDir } = await this.fetchRegistryCatalog(source, fetcher);
    for (const manifest of manifests) {
      this.registry.set(manifest.id, { manifest, baseDir });
    }
    return manifests;
  }

  /** Load a registry scoped to a specific registryId so duplicate plugin IDs across registries never collide. */
  async loadRegistryForId(
    registryId: string,
    registryName: string,
    source: string | URL,
    fetcher: typeof fetch = fetch,
  ): Promise<PluginManifest[]> {
    const { manifests, baseDir, sourceStr } = await this.fetchRegistryCatalog(source, fetcher);
    this.removeRegistry(registryId);
    const enriched: PluginManifest[] = [];
    for (const rawManifest of manifests) {
      const manifest: PluginManifest = {
        ...rawManifest,
        registryId,
        registryName,
        registrySource: sourceStr,
      };
      this.catalogByRegistry.set(`${registryId}::${manifest.id}`, {
        registryId,
        registryName,
        registrySource: sourceStr,
        manifest,
        baseDir,
      });
      this.registry.set(manifest.id, { manifest, baseDir });
      enriched.push(manifest);
    }
    return enriched;
  }

  /** Remove all catalog entries associated with a given registryId. */
  removeRegistry(registryId: string): void {
    const prefix = `${registryId}::`;
    for (const key of [...this.catalogByRegistry.keys()]) {
      if (key.startsWith(prefix)) {
        this.catalogByRegistry.delete(key);
      }
    }
  }

  /** List all disambiguated catalog entries across all loaded registries. */
  listCatalogEntries(): PluginCatalogEntry[] {
    return [...this.catalogByRegistry.values()];
  }

  /** Look up a specific plugin catalog entry by (registryId, pluginId). */
  getCatalogEntry(
    registryId: string,
    pluginId: string,
  ): PluginCatalogEntry | undefined {
    return this.catalogByRegistry.get(`${registryId}::${pluginId}`);
  }

  private resolveLocalEntrypoint(
    manifest: PluginManifest,
    baseDir?: string,
  ): string | undefined {
    const candidates: string[] = [];
    if (manifest.entrypoint && !manifest.entrypoint.startsWith('http://') && !manifest.entrypoint.startsWith('https://')) {
      candidates.push(
        isAbsolute(manifest.entrypoint)
          ? manifest.entrypoint
          : baseDir
            ? resolve(baseDir, manifest.entrypoint)
            : manifest.entrypoint,
      );
    }
    if (manifest.artifact && !manifest.artifact.startsWith('http://') && !manifest.artifact.startsWith('https://') && baseDir) {
      candidates.push(resolve(baseDir, manifest.artifact, 'index.js'));
      candidates.push(resolve(baseDir, manifest.artifact));
    }
    if (baseDir) {
      candidates.push(resolve(baseDir, manifest.id, 'index.js'));
    }
    return candidates.find((c) => existsSync(c));
  }

  /** Resolve artifact bytes for integrity/signature verification (local file, remote URL, or built-in starter). */
  async resolveArtifactBytes(
    entry: { manifest: PluginManifest; baseDir?: string },
    fetcher: typeof fetch = fetch,
  ): Promise<{ bytes: Uint8Array; filePath?: string }> {
    const { manifest, baseDir } = entry;
    const localPath = this.resolveLocalEntrypoint(manifest, baseDir);
    if (localPath) {
      const buf = await readFile(localPath);
      return { bytes: new Uint8Array(buf), filePath: localPath };
    }
    const remoteUrl = [manifest.artifact, manifest.entrypoint].find(
      (u) => typeof u === 'string' && (u.startsWith('http://') || u.startsWith('https://')),
    );
    if (remoteUrl) {
      const res = await fetcher(remoteUrl);
      if (!res.ok) throw new Error(`Plugin artifact HTTP ${res.status}`);
      return { bytes: new Uint8Array(await res.arrayBuffer()) };
    }
    const canonical = `builtin:${manifest.id}@${manifest.version ?? '0.0.0'}`;
    return { bytes: new TextEncoder().encode(canonical) };
  }

  /** List all plugin manifests loaded from starter or external subpolar-tools registries. */
  listRegistry(): PluginManifest[] {
    return [...this.registry.values()].map((entry) => entry.manifest);
  }

  /** Load catalog metadata and encrypt declared secret values. */
  async configure(
    id: string,
    values: Record<string, string>,
    key: Uint8Array,
    catalogPath: string | URL = new URL('./starter-plugins/catalog.json', import.meta.url),
    fetcher: typeof fetch = fetch,
    expectedSha256?: string,
  ): Promise<void> {
    if (!this.registry.has(id)) {
      await this.loadRegistry(catalogPath);
    }
    const entry = this.registry.get(id);
    if (!entry) throw new Error('Unknown plugin');
    const { manifest, baseDir } = entry;
    const configSpecs = normalizeFields(manifest.config, manifest.configFields);
    const secretSpecs = normalizeFields(
      manifest.secrets,
      manifest.secretFields,
    );
    const configByName = new Map(configSpecs.map((f) => [f.name, f]));
    const secretByName = new Map(secretSpecs.map((f) => [f.name, f]));

    const config: Record<string, string> = {};
    const secrets: Record<string, string> = {};
    const decryptedSecrets: Record<string, string> = {};

    for (const [name, value] of Object.entries(values)) {
      if (secretByName.has(name)) {
        secrets[name] = encryptSecret(value, key);
        decryptedSecrets[name] = value;
      } else if (configByName.has(name)) {
        config[name] = value;
      } else {
        config[name] = value;
      }
    }
    for (const field of configSpecs) {
      const rawVal = values[field.name] ?? field.default;
      if (typeof rawVal === 'string' && rawVal.trim()) {
        config[field.name] = rawVal;
      } else if (field.required !== false) {
        throw new Error(`Missing configuration field: ${field.name}`);
      }
    }
    for (const field of secretSpecs) {
      const rawVal = values[field.name];
      if (typeof rawVal !== 'string' || !rawVal.trim()) {
        if (field.required !== false)
          throw new Error(`Missing configuration field: ${field.name}`);
      }
    }

    const resolvedEntrypoint = this.resolveLocalEntrypoint(manifest, baseDir);

    let plugin: Plugin;
    if (id === 'obsidian' && !resolvedEntrypoint) plugin = obsidianPlugin(config.vaultPath!);
    else if (id === 'home-assistant' && !resolvedEntrypoint) {
      const allowInsecureSsl = String(config.allowInsecureSsl ?? '').toLowerCase() === 'true';
      const haFetcher: typeof fetch = allowInsecureSsl
        ? (((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
            fetcher(input, { ...init, tls: { rejectUnauthorized: false } } as unknown as RequestInit)) as unknown as typeof fetch)
        : fetcher;
      plugin = homeAssistantPlugin(
        createHttpHomeAssistantAdapter(
          config.endpoint!,
          decryptSecret(secrets.token!, key),
          haFetcher,
        ),
      );
    } else if (id === 'imap' && !resolvedEntrypoint) {
      plugin = imapPlugin(
        {
          host: config.host!,
          port: config.port,
          username: config.username!,
          tls: config.tls,
        },
        { password: decryptSecret(secrets.password!, key) },
      );
    } else if (id === 'caldav' && !resolvedEntrypoint) {
      plugin = caldavPlugin(
        {
          url: config.url!,
          username: config.username!,
        },
        { password: decryptSecret(secrets.password!, key) },
      );
    } else if (id === 'opencode-browse' && !resolvedEntrypoint) {
      plugin = opencodeBrowsePlugin(
        {
          baseUrl: config.baseUrl,
          headless: config.headless,
        },
        { apiKey: secrets.apiKey ? decryptSecret(secrets.apiKey, key) : undefined },
      );
    } else if (id === 'weather' && !resolvedEntrypoint) {
      plugin = weatherPlugin({ defaultCity: config.defaultCity }, fetcher);
    } else if (resolvedEntrypoint) {
      if (expectedSha256) {
        const normalizedExpected = expectedSha256.trim().toLowerCase().replace(/^sha256:/, '');
        const fileBytes = await readFile(resolvedEntrypoint);
        const actualSha256 = computeSha256Hex(fileBytes);
        if (actualSha256 !== normalizedExpected) {
          throw new Error(
            `Plugin integrity check failed for ${id}: expected sha256 ${normalizedExpected}, got ${actualSha256}`,
          );
        }
      }
      ensureSubpolarSdkShim();
      const mod = await import(pathToFileURL(resolvedEntrypoint).href);
      const factory = mod.createPlugin ?? mod.default;
      if (typeof factory === 'function') {
        plugin = await factory(config, decryptedSecrets);
      } else if (factory && typeof factory.execute === 'function') {
        plugin = factory as Plugin;
      } else if (factory && Array.isArray(factory.tools)) {
        const sdkPlugin = factory as {
          id?: string;
          version?: string;
          description?: string;
          tools: Array<{
            name: string;
            description?: string;
            inputSchema: Record<string, unknown>;
            execute: (args: Record<string, unknown>, ctx: Record<string, unknown>) => Promise<unknown> | unknown;
          }>;
          staticPipelines?: Array<
            PluginStaticPipelineSpec & {
              execute?: (
                slots: Record<string, string>,
                ctx: StaticPipelineContext & Record<string, unknown>,
              ) => Promise<StaticPipelineResult> | StaticPipelineResult;
            }
          >;
          initialize?: (ctx: Record<string, unknown>) => Promise<unknown> | unknown;
          testConnection?: (ctx: Record<string, unknown>) => Promise<PluginConnectionTestResult> | PluginConnectionTestResult;
        };
        const buildContext = (timeoutMs = 30_000) => ({
          config,
          secrets: decryptedSecrets,
          signal: AbortSignal.timeout(timeoutMs),
          async http(
            url: string,
            options: {
              method?: string;
              headers?: Record<string, string>;
              body?: string;
              timeoutMs?: number;
              responseType?: 'text' | 'base64';
            } = {},
          ) {
            const res = await fetcher(url, {
              method: options.method ?? 'GET',
              headers: options.headers,
              body: options.body,
              signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
            });
            const hdrs: Record<string, string> = {};
            res.headers.forEach((v, k) => {
              hdrs[k.toLowerCase()] = v;
            });
            if (options.responseType === 'base64') {
              const buf = Buffer.from(await res.arrayBuffer());
              return { status: res.status, headers: hdrs, bodyBase64: buf.toString('base64') };
            }
            return { status: res.status, headers: hdrs, body: await res.text() };
          },
          async exec(executable: string, args: string[], options: { timeoutMs?: number; cwd?: string; env?: Record<string, string> } = {}) {
            const proc = Bun.spawn([executable, ...args], {
              cwd: options.cwd,
              env: options.env ? { ...process.env, ...options.env } : undefined,
              stdout: 'pipe',
              stderr: 'pipe',
            });
            const [stdout, stderr, code] = await Promise.all([
              new Response(proc.stdout).text(),
              new Response(proc.stderr).text(),
              proc.exited,
            ]);
            return { stdout, stderr, code };
          },
        });
        if (typeof sdkPlugin.initialize === 'function') {
          await sdkPlugin.initialize(buildContext());
        }
        const sdkStaticPipelines = Array.isArray(sdkPlugin.staticPipelines)
          ? sdkPlugin.staticPipelines
          : [];
        plugin = {
          manifest: {
            id: sdkPlugin.id || id,
            name: manifest.name || sdkPlugin.id || id,
            description: sdkPlugin.description ?? manifest.description,
            version: sdkPlugin.version ?? manifest.version,
            tools: sdkPlugin.tools.map((t) => ({
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema,
            })),
            ...(sdkStaticPipelines.length > 0
              ? {
                  staticPipelines: sdkStaticPipelines.map(({ execute: _exec, ...spec }) => spec),
                }
              : {}),
          },
          testConnection:
            typeof sdkPlugin.testConnection === 'function'
              ? async () => sdkPlugin.testConnection!(buildContext())
              : undefined,
          async execute(toolName: string, args: Record<string, unknown>) {
            const tool = sdkPlugin.tools.find((t) => t.name === toolName);
            if (!tool) throw new Error(`Unknown plugin tool: ${toolName}`);
            return tool.execute(args, buildContext());
          },
          ...(sdkStaticPipelines.some((sp) => typeof sp.execute === 'function')
            ? {
                async executeStaticPipeline(
                  pipelineId: string,
                  slots: Record<string, string>,
                  ctx: StaticPipelineContext,
                ) {
                  const sp = sdkStaticPipelines.find((p) => p.id === pipelineId);
                  if (!sp || typeof sp.execute !== 'function') {
                    throw new Error(`Unknown static pipeline: ${pipelineId}`);
                  }
                  return sp.execute(slots, { ...buildContext(), ...ctx });
                },
              }
            : {}),
        };
      } else {
        throw new Error(`Invalid plugin entrypoint for ${id}`);
      }
    } else throw new Error('Unsupported plugin');
    this.plugins.set(id, plugin);
    this.configurations.set(id, { config, secrets });
  }
  private plugins = new Map<string, Plugin>();
  register(plugin: Plugin) {
    if (this.plugins.has(plugin.manifest.id))
      throw new Error('Duplicate plugin');
    this.plugins.set(plugin.manifest.id, plugin);
  }
  async load(path: string) {
    const module = await import(path);
    this.register(module.default);
  }
  get(id: string): Plugin | undefined {
    return this.plugins.get(id);
  }
  listStaticPipelines(): Array<{
    pluginId: string;
    pluginName: string;
    pipeline: PluginStaticPipelineSpec;
  }> {
    const out: Array<{
      pluginId: string;
      pluginName: string;
      pipeline: PluginStaticPipelineSpec;
    }> = [];
    for (const p of this.plugins.values()) {
      for (const spec of p.manifest.staticPipelines ?? []) {
        out.push({
          pluginId: p.manifest.id,
          pluginName: p.manifest.name ?? p.manifest.id,
          pipeline: spec,
        });
      }
    }
    return out;
  }
  tools(): ToolDefinition[] {
    return [...this.plugins.values()].flatMap((p) =>
      (p.manifest.tools ?? []).map((t) => ({
        ...t,
        name: `${p.manifest.id}.${t.name}`,
      })),
    );
  }
  supportsConnectionTest(id: string): boolean {
    const plugin = this.plugins.get(id);
    if (typeof plugin?.testConnection === 'function') return true;
    return id === 'smart-home' || id === 'weather';
  }
  async testConnection(id: string): Promise<PluginConnectionTestResult> {
    const plugin = this.plugins.get(id);
    if (!plugin) throw new Error(`Plugin not loaded: ${id}`);
    if (typeof plugin.testConnection !== 'function') {
      throw new Error(`Plugin "${id}" does not support connection testing`);
    }
    const started = Date.now();
    try {
      const result = await plugin.testConnection();
      return {
        ...result,
        latencyMs: result.latencyMs ?? Date.now() - started,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - started,
      };
    }
  }
  async execute(name: string, args: Record<string, unknown>) {
    const dot = name.indexOf('.');
    const plugin = this.plugins.get(name.slice(0, dot));
    if (
      !plugin ||
      !(plugin.manifest.tools ?? []).some((t) => t.name === name.slice(dot + 1))
    )
      throw new Error('Unknown plugin tool');
    return plugin.execute(name.slice(dot + 1), args);
  }
}
