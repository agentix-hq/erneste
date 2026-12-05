import { readFile } from 'node:fs/promises';
import { encryptSecret } from './secrets';
import type { ConnectorToolTransport } from './remote-mcp';

export interface ToolDefinition { name: string; description?: string; inputSchema: Record<string, unknown> }
export interface PluginManifest { id: string; name: string; config?: string[]; secrets?: string[]; tools: ToolDefinition[] }
export interface Plugin { manifest: PluginManifest; execute(name: string, args: Record<string, unknown>): Promise<unknown> }
/** Registry and configuration store for local connector plugins. */
export class PluginHost implements ConnectorToolTransport {
  readonly configurations = new Map<string, { config: Record<string, string>; secrets: Record<string, string> }>();
  /** Load catalog metadata and encrypt declared secret values. */
  async configure(id: string, values: Record<string, string>, key: Uint8Array, catalogPath = new URL('./starter-plugins/catalog.json', import.meta.url)): Promise<void> {
    const catalog: PluginManifest[] = JSON.parse(await readFile(catalogPath, 'utf8'));
    const manifest = catalog.find(item => item.id === id);
    if (!manifest) throw new Error('Unknown plugin');
    const config: Record<string, string> = {};
    const secrets: Record<string, string> = {};
    for (const [name, value] of Object.entries(values)) {
      if (manifest.secrets?.includes(name)) secrets[name] = encryptSecret(value, key);
      else if (manifest.config?.includes(name)) config[name] = value;
      else throw new Error(`Unknown configuration field: ${name}`);
    }
    this.configurations.set(id, { config, secrets });
  }
  private plugins = new Map<string, Plugin>();
  register(plugin: Plugin) { if (this.plugins.has(plugin.manifest.id)) throw new Error('Duplicate plugin'); this.plugins.set(plugin.manifest.id, plugin); }
  async load(path: string) { const module = await import(path); this.register(module.default); }
  tools(): ToolDefinition[] { return [...this.plugins.values()].flatMap(p => p.manifest.tools.map(t => ({ ...t, name: `${p.manifest.id}.${t.name}` }))); }
  async execute(name: string, args: Record<string, unknown>) { const dot = name.indexOf('.'); const plugin = this.plugins.get(name.slice(0, dot)); if (!plugin || !plugin.manifest.tools.some(t => t.name === name.slice(dot + 1))) throw new Error('Unknown plugin tool'); return plugin.execute(name.slice(dot + 1), args); }
}
