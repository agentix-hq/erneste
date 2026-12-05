export interface ToolDefinition { name: string; description?: string; inputSchema: Record<string, unknown> }
export interface PluginManifest { id: string; name: string; config?: string[]; secrets?: string[]; tools: ToolDefinition[] }
export interface Plugin { manifest: PluginManifest; execute(name: string, args: Record<string, unknown>): Promise<unknown> }
export class PluginHost {
  private plugins = new Map<string, Plugin>();
  register(plugin: Plugin) { if (this.plugins.has(plugin.manifest.id)) throw new Error('Duplicate plugin'); this.plugins.set(plugin.manifest.id, plugin); }
  async load(path: string) { const module = await import(path); this.register(module.default); }
  tools(): ToolDefinition[] { return [...this.plugins.values()].flatMap(p => p.manifest.tools.map(t => ({ ...t, name: `${p.manifest.id}.${t.name}` }))); }
  async execute(name: string, args: Record<string, unknown>) { const dot = name.indexOf('.'); const plugin = this.plugins.get(name.slice(0, dot)); if (!plugin || !plugin.manifest.tools.some(t => t.name === name.slice(dot + 1))) throw new Error('Unknown plugin tool'); return plugin.execute(name.slice(dot + 1), args); }
}
