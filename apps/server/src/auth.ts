import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import type { ErnesteDb } from './db';
import * as schema from './db/schema';

export function createAuth(db: ErnesteDb) {
  return betterAuth({
    database: drizzleAdapter(db, {
      provider: 'sqlite',
      schema,
    }),
    emailAndPassword: {
      enabled: true,
    },
    user: { deleteUser: { enabled: true } },
    trustedOrigins: [
      ...new Set([
        ...(process.env.ERNESTE_WEB_ORIGIN ?? '')
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:5174',
        'http://127.0.0.1:5174',
        'http://192.168.179.39:5174',
      ]),
    ],
    secret: process.env.BETTER_AUTH_SECRET ?? 'erneste-dev-secret-change-in-production-32chars',
    baseURL: process.env.ERNESTE_BASE_URL ?? 'http://localhost:3001',
  });
}

export function createAuthHandler(db: ErnesteDb, auth: ReturnType<typeof createAuth>) {
  let signups = Promise.resolve();
  return (request: Request): Promise<Response> => {
    const pathname = new URL(request.url).pathname;
    if (!/^\/api\/auth\/sign-up(?:\/|$)/.test(pathname) || process.env.ERNESTE_ALLOW_MULTI_USER === '1') {
      return auth.handler(request);
    }

    const response = signups.then(() => {
      if (db.select({ id: schema.user.id }).from(schema.user).limit(1).get()) {
        return Response.json({
          error: 'Single-operator deployment: sign-up is closed once an operator account exists',
        }, { status: 403 });
      }
      return auth.handler(request);
    });
    signups = response.then(() => {}, () => {});
    return response;
  };
}
