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
    secret: process.env.BETTER_AUTH_SECRET ?? 'erneste-dev-secret-change-in-production-32chars',
    baseURL: process.env.ERNESTE_BASE_URL ?? 'http://localhost:3001',
  });
}
