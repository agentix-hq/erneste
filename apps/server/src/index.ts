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

type SocketData = {
  kind: 'connector' | 'voice_satellite';
  token?: string | null;
  satelliteId?: string | null;
};

export default {
  port,
  idleTimeout: 255,
  fetch(request: Request, server: { upgrade(request: Request, options?: { data?: SocketData }): boolean }) {
    const pathname = new URL(request.url).pathname;
    if (pathname === '/api/connector/ws') {
      if (server.upgrade(request, { data: { kind: 'connector' } })) return undefined;
      return new Response('WebSocket upgrade required', { status: 426 });
    }
    if (pathname === '/api/voice/satellites/ws') {
      const authHeader = request.headers.get('Authorization') ?? '';
      const token = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : null;
      if (server.upgrade(request, { data: { kind: 'voice_satellite', token } })) return undefined;
      return new Response('WebSocket upgrade required', { status: 426 });
    }
    return app.fetch(request);
  },
  websocket: {
    open(socket: { data?: SocketData } & Parameters<typeof runtime.voiceSatelliteHub.open>[0]) {
      if (socket.data?.kind === 'voice_satellite') {
        runtime.voiceSatelliteHub.open(socket);
      }
    },
    message(
      socket: { data?: SocketData } & Parameters<typeof runtime.connectorHub.message>[0] & Parameters<typeof runtime.voiceSatelliteHub.message>[0],
      message: string | Buffer,
    ) {
      if (socket.data?.kind === 'voice_satellite') {
        void runtime.voiceSatelliteHub.message(socket, message);
        return;
      }
      void runtime.connectorHub.message(socket, message);
    },
    close(socket: { data?: SocketData } & Parameters<typeof runtime.connectorHub.close>[0] & Parameters<typeof runtime.voiceSatelliteHub.close>[0]) {
      if (socket.data?.kind === 'voice_satellite') {
        runtime.voiceSatelliteHub.close(socket);
        return;
      }
      runtime.connectorHub.close(socket);
    },
  },
};
