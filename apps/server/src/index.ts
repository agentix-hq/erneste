import { createApp } from './app';
import { createDb } from './db';
import { createRuntime } from './runtime';
import { startVoicePluginSyncLoop } from './voice';

const port = Number(process.env.PORT ?? 3001);
const db = createDb();
const runtime = createRuntime(db);
const app = createApp(db, { runtime });
await runtime.start();
const voiceSyncLoop = startVoicePluginSyncLoop(db);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    voiceSyncLoop.stop();
    void runtime.stop().then(
      () => process.exit(0),
      (error) => {
        console.error(error);
        process.exit(1);
      },
    );
  });
}

export default {
  port,
  idleTimeout: 255,
  fetch(request: Request, server: { upgrade(request: Request): boolean }) {
    if (new URL(request.url).pathname === '/api/connector/ws') {
      if (server.upgrade(request)) return undefined;
      return new Response('WebSocket upgrade required', { status: 426 });
    }
    return app.fetch(request);
  },
  websocket: {
    open() {},
    message(socket: Parameters<typeof runtime.connectorHub.message>[0], message: string | Buffer) { void runtime.connectorHub.message(socket, message); },
    close(socket: Parameters<typeof runtime.connectorHub.close>[0]) { runtime.connectorHub.close(socket); },
  },
};
