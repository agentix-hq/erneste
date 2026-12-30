import type { Plugin, PluginConnectionTestResult } from '../plugins';
export interface SmartHomeAdapter {
  listDevices(): Promise<unknown>;
  setDeviceState(id: string, state: unknown): Promise<unknown>;
  testConnection?: () => Promise<PluginConnectionTestResult>;
}
export function smartHomePlugin(adapter: SmartHomeAdapter): Plugin {
  return {
    manifest: {
      id: 'smart-home',
      name: 'Home Assistant',
      config: ['endpoint'],
      secrets: ['token'],
      tools: ['list_devices', 'set_device_state'].map((name) => ({
        name,
        inputSchema: { type: 'object' },
      })),
    },
    testConnection: adapter.testConnection,
    execute(name, args) {
      if (name === 'list_devices') return adapter.listDevices();
      if (name === 'set_device_state')
        return adapter.setDeviceState(String(args.id), args.state);
      throw new Error('Unknown tool');
    },
  };
}
