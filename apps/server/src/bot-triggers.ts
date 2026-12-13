import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { decryptSecret, encryptSecret } from '@erneste/mcp-gateway';
import type { ErnesteDb } from './db';
import { bots, botTriggerDeliveries, botTriggers, messages } from './db/schema';
import { getOAuthSecretKey } from './oauth-store';

export function hashTriggerSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

export function generateTriggerSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString('hex')}`;
}

export function encryptTriggerSecret(secret: string): string {
  return encryptSecret(secret, getOAuthSecretKey());
}

export function decryptTriggerSecret(secretEnc: string | null | undefined): string | null {
  if (!secretEnc) return null;
  try {
    return decryptSecret(secretEnc, getOAuthSecretKey());
  } catch {
    return null;
  }
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies inbound webhook authentication via either:
 * - `X-Hub-Signature-256: sha256=<hmac-sha256-hex>` (GitHub / Gitea style)
 * - `Authorization: Bearer <secret>` (generic HTTP webhook style)
 */
export function verifyTriggerAuth(opts: {
  rawBody: string;
  secretHash: string;
  decryptedSecret: string | null;
  signatureHeader: string | null;
  authorizationHeader: string | null;
}): boolean {
  const sig = opts.signatureHeader?.trim();
  if (sig && sig.startsWith('sha256=') && opts.decryptedSecret) {
    const providedHex = sig.slice('sha256='.length).toLowerCase();
    const expectedHex = crypto
      .createHmac('sha256', opts.decryptedSecret)
      .update(opts.rawBody)
      .digest('hex')
      .toLowerCase();
    if (timingSafeHexEqual(providedHex, expectedHex)) {
      return true;
    }
  }

  const auth = opts.authorizationHeader?.trim();
  if (auth && /^Bearer\s+/i.test(auth)) {
    const token = auth.replace(/^Bearer\s+/i, '').trim();
    if (token) {
      const providedHash = hashTriggerSecret(token);
      if (timingSafeHexEqual(providedHash, opts.secretHash)) {
        return true;
      }
    }
  }

  return false;
}

export function extractWebhookEventType(headers: Headers, parsedBody: unknown): string | null {
  const headerEvent =
    headers.get('x-github-event')?.trim() ||
    headers.get('x-gitea-event')?.trim() ||
    headers.get('x-event-type')?.trim() ||
    null;

  const bodyObj =
    parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)
      ? (parsedBody as Record<string, unknown>)
      : null;

  const action = typeof bodyObj?.action === 'string' && bodyObj.action.trim() ? bodyObj.action.trim() : null;
  if (headerEvent) {
    return action ? `${headerEvent}.${action}` : headerEvent;
  }

  if (typeof bodyObj?.event === 'string' && bodyObj.event.trim()) {
    return bodyObj.event.trim();
  }
  if (typeof bodyObj?.type === 'string' && bodyObj.type.trim()) {
    return bodyObj.type.trim();
  }
  return null;
}

export function matchesEventFilter(
  eventFilter: string | null | undefined,
  eventType: string | null,
): boolean {
  const filter = eventFilter?.trim();
  if (!filter || filter === '*') return true;
  if (!eventType) return false;

  const patterns = filter
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (patterns.length === 0) return true;

  for (const pattern of patterns) {
    if (pattern === '*' || pattern === eventType) return true;
    if (pattern.endsWith('.*')) {
      const prefix = pattern.slice(0, -1); // keeps trailing dot
      if (eventType.startsWith(prefix)) return true;
    }
  }
  return false;
}

function escapeXmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function formatUntrustedExternalEvent(opts: {
  kind: string;
  triggerName: string;
  eventType: string | null;
  promptTemplate: string;
  rawBody: string;
}): string {
  const sourceAttr = escapeXmlAttr(opts.kind || 'webhook');
  const triggerAttr = escapeXmlAttr(opts.triggerName);
  const eventAttr = opts.eventType ? ` event="${escapeXmlAttr(opts.eventType)}"` : '';
  const safeBody = opts.rawBody.replace(/<\/external-event>/gi, '<\\/external-event>');
  const framed = [
    `<external-event source="${sourceAttr}" trigger="${triggerAttr}"${eventAttr} trust="untrusted">`,
    safeBody,
    '</external-event>',
  ].join('\n');

  const template = opts.promptTemplate.trim();
  if (!template) return framed;
  return `${template}\n\n${framed}`;
}

export function serializeTrigger(row: typeof botTriggers.$inferSelect) {
  return {
    id: row.id,
    botId: row.botId,
    name: row.name,
    kind: row.kind as 'webhook' | 'git_hook',
    eventFilter: row.eventFilter,
    promptTemplate: row.promptTemplate,
    enabled: row.enabled,
    lastTriggeredAt: row.lastTriggeredAt,
    webhookPath: `/api/hooks/bots/${row.id}`,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createBotHooksRoutes(deps: {
  db: ErnesteDb;
  broadcast: (event: string, data: unknown) => void;
}): Hono {
  const { db, broadcast } = deps;
  const app = new Hono();

  app.post('/:triggerId', async (c) => {
    const triggerId = c.req.param('triggerId');
    const trigger = db.select().from(botTriggers).where(eq(botTriggers.id, triggerId)).get();
    if (!trigger) {
      return c.json({ error: 'Trigger not found' }, 404);
    }

    const bot = db.select().from(bots).where(eq(bots.id, trigger.botId)).get();
    if (!bot) {
      return c.json({ error: 'Bot not found' }, 404);
    }

    const rawBody = await c.req.text();
    let parsedBody: unknown = null;
    try {
      parsedBody = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      parsedBody = null;
    }

    const eventType = extractWebhookEventType(c.req.raw.headers, parsedBody);
    const now = new Date().toISOString();
    const payloadPreview = rawBody.slice(0, 500);

    const decryptedSecret = decryptTriggerSecret(trigger.secretEnc);
    const authorized = verifyTriggerAuth({
      rawBody,
      secretHash: trigger.secretHash,
      decryptedSecret,
      signatureHeader: c.req.header('x-hub-signature-256') ?? null,
      authorizationHeader: c.req.header('authorization') ?? null,
    });

    if (!authorized) {
      const deliveryId = `deliv-${crypto.randomUUID()}`;
      db.insert(botTriggerDeliveries)
        .values({
          id: deliveryId,
          triggerId: trigger.id,
          botId: bot.id,
          eventType,
          status: 'rejected',
          httpStatus: 401,
          messageId: null,
          payloadPreview,
          errorMessage: 'Invalid or missing webhook signature/token',
          createdAt: now,
        })
        .run();
      return c.json({ error: 'Unauthorized: invalid webhook signature or bearer token' }, 401);
    }

    if (!trigger.enabled) {
      const deliveryId = `deliv-${crypto.randomUUID()}`;
      db.insert(botTriggerDeliveries)
        .values({
          id: deliveryId,
          triggerId: trigger.id,
          botId: bot.id,
          eventType,
          status: 'disabled',
          httpStatus: 202,
          messageId: null,
          payloadPreview,
          errorMessage: 'Trigger is paused',
          createdAt: now,
        })
        .run();
      return c.json({ ok: true, ignored: true, reason: 'disabled', deliveryId }, 202);
    }

    if (!matchesEventFilter(trigger.eventFilter, eventType)) {
      const deliveryId = `deliv-${crypto.randomUUID()}`;
      db.insert(botTriggerDeliveries)
        .values({
          id: deliveryId,
          triggerId: trigger.id,
          botId: bot.id,
          eventType,
          status: 'ignored',
          httpStatus: 202,
          messageId: null,
          payloadPreview,
          errorMessage: `Event "${eventType ?? 'unknown'}" did not match filter "${trigger.eventFilter}"`,
          createdAt: now,
        })
        .run();
      return c.json({ ok: true, ignored: true, reason: 'event_filtered', eventType, deliveryId }, 202);
    }

    const formattedContent = formatUntrustedExternalEvent({
      kind: trigger.kind,
      triggerName: trigger.name,
      eventType,
      promptTemplate: trigger.promptTemplate,
      rawBody,
    });

    const messageId = `msg-${crypto.randomUUID()}`;
    db.insert(messages)
      .values({
        id: messageId,
        sessionId: bot.mainSessionId,
        role: 'user',
        content: formattedContent,
        createdAt: now,
      })
      .run();

    db.update(botTriggers)
      .set({ lastTriggeredAt: now, updatedAt: now })
      .where(eq(botTriggers.id, trigger.id))
      .run();

    const deliveryId = `deliv-${crypto.randomUUID()}`;
    const delivery = {
      id: deliveryId,
      triggerId: trigger.id,
      botId: bot.id,
      eventType,
      status: 'accepted',
      httpStatus: 200,
      messageId,
      payloadPreview,
      errorMessage: null,
      createdAt: now,
    };
    db.insert(botTriggerDeliveries).values(delivery).run();

    broadcast('bot:trigger_fired', {
      botId: bot.id,
      triggerId: trigger.id,
      triggerName: trigger.name,
      eventType,
      messageId,
      delivery,
    });

    return c.json({
      ok: true,
      deliveryId,
      messageId,
      sessionId: bot.mainSessionId,
      eventType,
    });
  });

  return app;
}
