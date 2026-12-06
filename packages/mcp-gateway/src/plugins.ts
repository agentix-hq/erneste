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
  name: string;
  description?: string;
  version?: string;
  entrypoint?: string;
  config?: string[];
  secrets?: string[];
  configFields?: PluginFieldSpec[];
  secretFields?: PluginFieldSpec[];
  tools: ToolDefinition[];
}
export interface SubpolarRegistryDocument {
  version?: string | number;
  plugins: PluginManifest[];
}
export interface Plugin {
  manifest: PluginManifest;
  execute(name: string, args: Record<string, unknown>): Promise<unknown>;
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
    catalogPath = new URL('./starter-plugins/catalog.json', import.meta.url),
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
        throw new Error(`Unknown configuration field: ${name}`);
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

    let plugin: Plugin;
    if (id === 'obsidian') plugin = obsidianPlugin(config.vaultPath!);
    else if (id === 'smart-home') {
      const endpoint = new URL(config.endpoint!);
      if (!['http:', 'https:'].includes(endpoint.protocol))
        throw new Error('Invalid endpoint');
      const request = async (path: string, init?: RequestInit) => {
        const response = await fetch(new URL(path, endpoint), {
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
    } else if (manifest.entrypoint) {
      const resolved = isAbsolute(manifest.entrypoint)
        ? manifest.entrypoint
        : baseDir
          ? resolve(baseDir, manifest.entrypoint)
          : manifest.entrypoint;
      const mod = await import(pathToFileURL(resolved).href);
      const factory = mod.createPlugin ?? mod.default;
      if (typeof factory === 'function') {
        plugin = await factory(config, decryptedSecrets);
      } else if (factory && typeof factory.execute === 'function') {
        plugin = factory as Plugin;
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
      p.manifest.tools.map((t) => ({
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
      !plugin.manifest.tools.some((t) => t.name === name.slice(dot + 1))
    )
      throw new Error('Unknown plugin tool');
    return plugin.execute(name.slice(dot + 1), args);
  }
}
