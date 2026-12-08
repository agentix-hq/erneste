import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { encryptSecret, decryptSecret } from './secrets';
import { obsidianPlugin } from './starter-plugins/obsidian';
import { smartHomePlugin } from './starter-plugins/smart-home';
import type { ConnectorToolTransport } from './remote-mcp';

export interface ToolDefinition {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}
export interface PluginFieldSpec {
  name: string;
  required?: boolean;
  default?: string;
  description?: string;
}
export interface PluginManifest {
  id: string;
  name?: string;
  description?: string;
  version?: string;
  entrypoint?: string;
  artifact?: string;
  enabled?: boolean;
  config?: string[];
  secrets?: string[];
  configFields?: PluginFieldSpec[];
  secretFields?: PluginFieldSpec[];
  tools?: ToolDefinition[];
}
export interface SubpolarRegistryDocument {
  version?: string | number;
  plugins: PluginManifest[];
}
export interface Plugin {
  manifest: PluginManifest;
  execute(name: string, args: Record<string, unknown>): Promise<unknown>;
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

  /** Load a local or remote subpolar-tools plugin registry (catalog.json). */
  async loadRegistry(
    source: string | URL,
    fetcher: typeof fetch = fetch,
  ): Promise<PluginManifest[]> {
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
    const manifests = parseRegistryCatalog(raw);
    for (const manifest of manifests) {
      this.registry.set(manifest.id, { manifest, baseDir });
    }
    return manifests;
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

    const resolveEntrypoint = (): string | undefined => {
      const candidates: string[] = [];
      if (manifest.entrypoint) {
        candidates.push(
          isAbsolute(manifest.entrypoint)
            ? manifest.entrypoint
            : baseDir
              ? resolve(baseDir, manifest.entrypoint)
              : manifest.entrypoint,
        );
      }
      if (manifest.artifact && baseDir) {
        candidates.push(resolve(baseDir, manifest.artifact, 'index.js'));
        candidates.push(resolve(baseDir, manifest.artifact));
      }
      if (baseDir) {
        candidates.push(resolve(baseDir, id, 'index.js'));
      }
      return candidates.find((c) => existsSync(c));
    };
    const resolvedEntrypoint = resolveEntrypoint();

    let plugin: Plugin;
    if (id === 'obsidian' && !resolvedEntrypoint) plugin = obsidianPlugin(config.vaultPath!);
    else if (id === 'smart-home' && !resolvedEntrypoint) {
      const endpoint = new URL(config.endpoint!);
      if (!['http:', 'https:'].includes(endpoint.protocol))
        throw new Error('Invalid endpoint');
      const request = async (path: string, init?: RequestInit) => {
        const response = await fetcher(new URL(path, endpoint), {
          ...init,
          headers: {
            authorization: `Bearer ${decryptSecret(secrets.token!, key)}`,
            'content-type': 'application/json',
          },
        });
        if (!response.ok) throw new Error(`Smart home HTTP ${response.status}`);
        return response.json();
      };
      plugin = smartHomePlugin({
        listDevices: () => request('/api/states'),
        setDeviceState: (deviceId, state) =>
          request(`/api/states/${encodeURIComponent(deviceId)}`, {
            method: 'POST',
            body: JSON.stringify({ state }),
          }),
      });
    } else if (resolvedEntrypoint) {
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
          initialize?: (ctx: Record<string, unknown>) => Promise<unknown> | unknown;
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
          },
          async execute(toolName: string, args: Record<string, unknown>) {
            const tool = sdkPlugin.tools.find((t) => t.name === toolName);
            if (!tool) throw new Error(`Unknown plugin tool: ${toolName}`);
            return tool.execute(args, buildContext());
          },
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
  tools(): ToolDefinition[] {
    return [...this.plugins.values()].flatMap((p) =>
      (p.manifest.tools ?? []).map((t) => ({
        ...t,
        name: `${p.manifest.id}.${t.name}`,
      })),
    );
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
