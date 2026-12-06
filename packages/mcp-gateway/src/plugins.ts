import { readFile } from 'node:fs/promises';
import { encryptSecret, decryptSecret } from './secrets';
import { obsidianPlugin } from './starter-plugins/obsidian';
import { smartHomePlugin } from './starter-plugins/smart-home';
import type { ConnectorToolTransport } from './remote-mcp';

export interface ToolDefinition {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}
export interface PluginManifest {
  id: string;
  name: string;
  config?: string[];
  secrets?: string[];
  tools: ToolDefinition[];
}
export interface Plugin {
  manifest: PluginManifest;
  execute(name: string, args: Record<string, unknown>): Promise<unknown>;
}
/** Registry and configuration store for local connector plugins. */
export class PluginHost implements ConnectorToolTransport {
  readonly configurations = new Map<
    string,
    { config: Record<string, string>; secrets: Record<string, string> }
  >();
  /** Load catalog metadata and encrypt declared secret values. */
  async configure(
    id: string,
    values: Record<string, string>,
    key: Uint8Array,
    catalogPath = new URL('./starter-plugins/catalog.json', import.meta.url),
  ): Promise<void> {
    const catalog: PluginManifest[] = JSON.parse(
      await readFile(catalogPath, 'utf8'),
    );
    const manifest = catalog.find((item) => item.id === id);
    if (!manifest) throw new Error('Unknown plugin');
    const config: Record<string, string> = {};
    const secrets: Record<string, string> = {};
    for (const [name, value] of Object.entries(values)) {
      if (manifest.secrets?.includes(name))
        secrets[name] = encryptSecret(value, key);
      else if (manifest.config?.includes(name)) config[name] = value;
      else throw new Error(`Unknown configuration field: ${name}`);
    }
    for (const field of [
      ...(manifest.config ?? []),
      ...(manifest.secrets ?? []),
    ]) {
      if (typeof values[field] !== 'string' || !values[field]!.trim())
        throw new Error(`Missing configuration field: ${field}`);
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
