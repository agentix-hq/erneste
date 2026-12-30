import { createApp } from './app';
import { createAuth } from './auth';
import { createDb } from './db';
import { createRuntime } from './runtime';
import { startVoicePluginSyncLoop } from './voice';

const port = Number(process.env.PORT ?? 3001);
const db = createDb();
const auth = createAuth(db);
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
  kind: 'connector' | 'voice_satellite' | 'browser';
  token?: string | null;
  satelliteId?: string | null;
  sessionId?: string;
};

export default {
  port,
  idleTimeout: 255,
  async fetch(request: Request, server: { upgrade(request: Request, options?: { data?: SocketData }): boolean }) {
    const url = new URL(request.url);
    const pathname = url.pathname;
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
    if (pathname === '/api/browser/ws') {
      const session = await auth.api.getSession({ headers: request.headers }).catch(() => null);
      if (!session) {
        return new Response('Unauthorized', { status: 401 });
      }
      const sessionId = url.searchParams.get('sessionId') ?? '';
      if (!sessionId) {
        return new Response('sessionId query parameter is required', { status: 400 });
      }
      if (server.upgrade(request, { data: { kind: 'browser', sessionId } })) return undefined;
      return new Response('WebSocket upgrade required', { status: 426 });
    }
    return app.fetch(request);
  },
  websocket: {
    open(socket: { data?: SocketData } & Parameters<typeof runtime.voiceSatelliteHub.open>[0] & Parameters<typeof runtime.browserManager.subscribeWs>[0]) {
      const data = socket.data as SocketData | undefined;
      if (data?.kind === 'voice_satellite') {
        runtime.voiceSatelliteHub.open(socket);
      } else if (data?.kind === 'browser' && data.sessionId) {
        runtime.browserManager.subscribeWs(socket, data.sessionId);
      }
    },
    message(
      socket: { data?: SocketData } & Parameters<typeof runtime.connectorHub.message>[0] & Parameters<typeof runtime.voiceSatelliteHub.message>[0] & Parameters<typeof runtime.browserManager.handleWsMessage>[0],
      message: string | Buffer,
    ) {
      const data = socket.data as SocketData | undefined;
      if (data?.kind === 'voice_satellite') {
        void runtime.voiceSatelliteHub.message(socket, message);
        return;
      }
      if (data?.kind === 'browser') {
        void runtime.browserManager.handleWsMessage(socket, message);
        return;
      }
      void runtime.connectorHub.message(socket, message);
    },
    close(socket: { data?: SocketData } & Parameters<typeof runtime.connectorHub.close>[0] & Parameters<typeof runtime.voiceSatelliteHub.close>[0] & Parameters<typeof runtime.browserManager.unsubscribeWs>[0]) {
      const data = socket.data as SocketData | undefined;
      if (data?.kind === 'voice_satellite') {
        runtime.voiceSatelliteHub.close(socket);
        return;
      }
      if (data?.kind === 'browser') {
        runtime.browserManager.unsubscribeWs(socket, data.sessionId);
        return;
      }
      runtime.connectorHub.close(socket);
    },
  },
};
