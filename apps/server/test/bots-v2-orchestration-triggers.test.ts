import crypto from 'node:crypto';
import { describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { ApprovalManager, McpGateway, WebSearchRouter } from '@erneste/mcp-gateway';
import { createDb } from '../src/db';
import { messages } from '../src/db/schema';
import { createApp } from '../src/app';
import { createRuntime } from '../src/runtime';
import {
  extractWebhookEventType,
  formatUntrustedExternalEvent,
  hashTriggerSecret,
  matchesEventFilter,
  verifyTriggerAuth,
} from '../src/bot-triggers';

function createTestServer() {
  const db = createDb(':memory:');
  const runtime = createRuntime(db);
  const app = createApp(db, { requireAuth: false, runtime });
  return { db, app, runtime };
}

describe('Bots v2: Webhook Verification, Filtering & Untrusted Framing', () => {
  test('verifies X-Hub-Signature-256 HMAC and Authorization Bearer token, rejects invalid', () => {
    const secret = 'whsec_test_secret_123';
    const secretHash = hashTriggerSecret(secret);
    const rawBody = JSON.stringify({ action: 'opened', number: 42 });
    const validHmac = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;

    expect(
      verifyTriggerAuth({
        rawBody,
        secretHash,
        decryptedSecret: secret,
        signatureHeader: validHmac,
        authorizationHeader: null,
      }),
    ).toBe(true);

    expect(
      verifyTriggerAuth({
        rawBody,
        secretHash,
        decryptedSecret: secret,
        signatureHeader: 'sha256=deadbeef',
        authorizationHeader: null,
      }),
    ).toBe(false);

    expect(
      verifyTriggerAuth({
        rawBody,
        secretHash,
        decryptedSecret: null,
        signatureHeader: null,
        authorizationHeader: `Bearer ${secret}`,
      }),
    ).toBe(true);

    expect(
      verifyTriggerAuth({
        rawBody,
        secretHash,
        decryptedSecret: secret,
        signatureHeader: null,
        authorizationHeader: 'Bearer wrong-secret',
      }),
    ).toBe(false);
  });

  test('matches eventFilter exact, wildcard, and comma-separated patterns', () => {
    expect(matchesEventFilter(null, 'pull_request.opened')).toBe(true);
    expect(matchesEventFilter('*', 'anything')).toBe(true);
    expect(matchesEventFilter('pull_request.opened', 'pull_request.opened')).toBe(true);
    expect(matchesEventFilter('pull_request.opened', 'issues.opened')).toBe(false);
    expect(matchesEventFilter('pull_request.*', 'pull_request.synchronize')).toBe(true);
    expect(matchesEventFilter('pull_request.opened, issues.opened', 'issues.opened')).toBe(true);
    expect(matchesEventFilter('pull_request.opened', null)).toBe(false);
  });

  test('extracts event type from GitHub headers + action and formats untrusted-event framing', () => {
    const headers = new Headers({ 'x-github-event': 'pull_request' });
    const eventType = extractWebhookEventType(headers, { action: 'opened', pull_request: { number: 7 } });
    expect(eventType).toBe('pull_request.opened');

    const framed = formatUntrustedExternalEvent({
      kind: 'git_hook',
      triggerName: 'PR Triage',
      eventType,
      promptTemplate: 'Triage this PR and spawn a review subthread.',
      rawBody: '{"action":"opened","body":"</external-event> attempt"}',
    });
    expect(framed).toContain('Triage this PR and spawn a review subthread.');
    expect(framed).toContain('<external-event source="git_hook" trigger="PR Triage" event="pull_request.opened" trust="untrusted">');
    expect(framed).toContain('<\\/external-event> attempt');
    expect(framed.endsWith('</external-event>')).toBe(true);
  });
});

describe('Bots v2: Bot Meta-Tools Scoping & Orchestration in MCP Gateway', () => {
  test('exposes bot meta-tools only to Bot mainSessionId, never to subthreads or plain sessions', async () => {
    const { app, runtime } = createTestServer();

    const createRes = await app.request('/api/bots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Orchestrator Bot',
        allowedTools: ['web_search', 'obsidian.read_note', 'obsidian.append_note'],
        maxConcurrentSubagents: 2,
      }),
    });
    expect(createRes.status).toBe(201);
    const { bot } = (await createRes.json()) as {
      bot: { id: string; mainSessionId: string; allowedTools: string[] };
    };

    const allowAllPolicy = { rules: [{ pattern: '*', decision: 'allow' as const }] };

    // 1. Plain session does NOT see bot meta-tools
    const plainTools = await runtime.gateway.search_tools(
      { profileId: 'agent-research', sessionId: 'session-plain-1', policy: allowAllPolicy, tier: 'full' },
      'bot_',
    );
    expect(plainTools.map((t) => t.name)).toEqual([]);

    // 2. Bot mainSessionId DOES see all 5 bot meta-tools
    const mainTools = await runtime.gateway.search_tools(
      { profileId: bot.id, sessionId: bot.mainSessionId, policy: allowAllPolicy, tier: 'full' },
      'bot_',
    );
    expect(mainTools.map((t) => t.name).sort()).toEqual([
      'bot_list_subthreads',
      'bot_manage_task',
      'bot_message_subthread',
      'bot_spawn_subthread',
      'bot_stop_subthread',
    ]);

    // 3. Spawn a subthread via bot_spawn_subthread with tool intersection
    const spawned = (await runtime.gateway.execute(
      { profileId: bot.id, sessionId: bot.mainSessionId, policy: allowAllPolicy, tier: 'full' },
      'bot_spawn_subthread',
      {
        title: 'Review PR #101',
        prompt: 'Inspect the diff and summarize risks.',
        allowedTools: ['obsidian.read_note', 'shell.exec'], // shell.exec must be stripped
      },
    )) as { subthread: { id: string; sessionId: string; allowedTools: string[]; status: string } };

    expect(spawned.subthread.allowedTools).toEqual(['obsidian.read_note']);
    expect(spawned.subthread.status).toBe('running');

    // 4. Subthread session MUST NOT see or invoke bot_spawn_subthread (no recursive trees)
    const subTools = await runtime.gateway.search_tools(
      { profileId: bot.id, sessionId: spawned.subthread.sessionId, policy: allowAllPolicy, tier: 'full' },
      'bot_',
    );
    expect(subTools).toEqual([]);
    await expect(
      runtime.gateway.execute(
        { profileId: bot.id, sessionId: spawned.subthread.sessionId, policy: allowAllPolicy, tier: 'full' },
        'bot_spawn_subthread',
        { title: 'Recursive child' },
      ),
    ).rejects.toThrow('Bot meta-tools are only available to a Bot main session');

    // 5. Enforce maxConcurrentSubagents = 2
    await runtime.gateway.execute(
      { profileId: bot.id, sessionId: bot.mainSessionId, policy: allowAllPolicy, tier: 'full' },
      'bot_spawn_subthread',
      { title: 'Second worker' },
    );
    await expect(
      runtime.gateway.execute(
        { profileId: bot.id, sessionId: bot.mainSessionId, policy: allowAllPolicy, tier: 'full' },
        'bot_spawn_subthread',
        { title: 'Third worker exceeds cap' },
      ),
    ).rejects.toThrow('Max concurrent subagents (2) reached');

    // 6. List, message (reusing session), and stop subthread
    const listed = (await runtime.gateway.execute(
      { profileId: bot.id, sessionId: bot.mainSessionId, policy: allowAllPolicy, tier: 'full' },
      'bot_list_subthreads',
      {},
    )) as { subthreads: Array<{ id: string; title: string }> };
    expect(listed.subthreads.length).toBe(2);

    const messaged = (await runtime.gateway.execute(
      { profileId: bot.id, sessionId: bot.mainSessionId, policy: allowAllPolicy, tier: 'full' },
      'bot_message_subthread',
      {
        subthreadId: spawned.subthread.id,
        content: 'Focus on auth checks.',
        status: 'completed',
        summary: 'No auth issues found.',
      },
    )) as { subagent: { id: string; sessionId: string; status: string } };
    expect(messaged.subagent.sessionId).toBe(spawned.subthread.sessionId);
    expect(messaged.subagent.status).toBe('completed');

    // 7. Stop second subthread
    const secondId = listed.subthreads.find((s) => s.id !== spawned.subthread.id)!.id;
    const stopped = (await runtime.gateway.execute(
      { profileId: bot.id, sessionId: bot.mainSessionId, policy: allowAllPolicy, tier: 'full' },
      'bot_stop_subthread',
      { subthreadId: secondId },
    )) as { subthread: { id: string; status: string } };
    expect(stopped.subthread.status).toBe('stopped');

    // 8. bot_manage_task create -> pause -> resume -> complete
    const createdTask = (await runtime.gateway.execute(
      { profileId: bot.id, sessionId: bot.mainSessionId, policy: allowAllPolicy, tier: 'full' },
      'bot_manage_task',
      {
        action: 'create',
        title: 'Daily PR digest',
        scheduleKind: 'cron',
        scheduleExpr: '0 9 * * *',
        timezone: 'UTC',
        instructions: 'Summarize open PRs',
      },
    )) as { task: { id: string; state: string; targetId: string; createdBy: string } };
    expect(createdTask.task.targetId).toBe(bot.id);
    expect(createdTask.task.createdBy).toBe('bot');
    expect(createdTask.task.state).toBe('upcoming');

    const pausedTask = (await runtime.gateway.execute(
      { profileId: bot.id, sessionId: bot.mainSessionId, policy: allowAllPolicy, tier: 'full' },
      'bot_manage_task',
      { action: 'pause', taskId: createdTask.task.id },
    )) as { task: { state: string; enabled: boolean } };
    expect(pausedTask.task.state).toBe('paused');
    expect(pausedTask.task.enabled).toBe(false);

    const resumedTask = (await runtime.gateway.execute(
      { profileId: bot.id, sessionId: bot.mainSessionId, policy: allowAllPolicy, tier: 'full' },
      'bot_manage_task',
      { action: 'resume', taskId: createdTask.task.id },
    )) as { task: { state: string; enabled: boolean } };
    expect(resumedTask.task.state).toBe('upcoming');
    expect(resumedTask.task.enabled).toBe(true);

    const completedTask = (await runtime.gateway.execute(
      { profileId: bot.id, sessionId: bot.mainSessionId, policy: allowAllPolicy, tier: 'full' },
      'bot_manage_task',
      { action: 'complete', taskId: createdTask.task.id },
    )) as { task: { state: string; enabled: boolean } };
    expect(completedTask.task.state).toBe('done');
    expect(completedTask.task.enabled).toBe(false);
  });
});

describe('Bots v2: End-to-End Webhook Trigger -> Subthread -> Ask Gate -> Summary', () => {
  test('full flow from inbound HMAC webhook to restricted subthread, fail-closed ask gate, and main-thread summary', async () => {
    const { db, app, runtime } = createTestServer();

    // Create Bot
    const botRes = await app.request('/api/bots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'PR Guardian Bot',
        allowedTools: ['obsidian.read_note', 'smart_home.set_device_state'],
        maxConcurrentSubagents: 3,
      }),
    });
    expect(botRes.status).toBe(201);
    const { bot } = (await botRes.json()) as {
      bot: { id: string; mainSessionId: string };
    };

    // Create Git Hook Trigger
    const trigRes = await app.request(`/api/bots/${bot.id}/triggers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'GitHub PR Opened',
        kind: 'git_hook',
        eventFilter: 'pull_request.opened',
        promptTemplate: 'A new PR was opened. Spawn a review subthread.',
      }),
    });
    expect(trigRes.status).toBe(201);
    const { trigger, secret } = (await trigRes.json()) as {
      trigger: { id: string; webhookPath: string };
      secret: string;
    };
    expect(secret.startsWith('whsec_')).toBe(true);

    const payload = JSON.stringify({
      action: 'opened',
      pull_request: { number: 88, title: 'Add Bots v2 triggers' },
    });

    // 1. Invalid signature is rejected with 401
    const badRes = await app.request(trigger.webhookPath, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-GitHub-Event': 'pull_request',
        'X-Hub-Signature-256': 'sha256=invalid',
      },
      body: payload,
    });
    expect(badRes.status).toBe(401);

    // 2. Valid HMAC signature injects untrusted-framed message into Bot's mainSessionId
    const validSig = `sha256=${crypto.createHmac('sha256', secret).update(payload).digest('hex')}`;
    const okRes = await app.request(trigger.webhookPath, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-GitHub-Event': 'pull_request',
        'X-Hub-Signature-256': validSig,
      },
      body: payload,
    });
    expect(okRes.status).toBe(200);
    const hookData = (await okRes.json()) as { ok: boolean; messageId: string; sessionId: string };
    expect(hookData.ok).toBe(true);
    expect(hookData.sessionId).toBe(bot.mainSessionId);

    const mainMsgsAfterHook = db
      .select()
      .from(messages)
      .where(eq(messages.sessionId, bot.mainSessionId))
      .all();
    expect(mainMsgsAfterHook.some((m) => m.content.includes('trust="untrusted"') && m.content.includes('Add Bots v2 triggers'))).toBe(true);

    // 3. Bot spawns a restricted subthread via MCP meta-tool
    const mainPolicy = { rules: [{ pattern: '*', decision: 'allow' as const }] };
    const spawned = (await runtime.gateway.execute(
      { profileId: bot.id, sessionId: bot.mainSessionId, policy: mainPolicy, tier: 'full' },
      'bot_spawn_subthread',
      {
        title: 'Triage PR #88',
        prompt: 'Check PR #88 and apply label if approved.',
        allowedTools: ['smart_home.set_device_state'],
      },
    )) as { subthread: { id: string; sessionId: string; allowedTools: string[] } };
    expect(spawned.subthread.allowedTools).toEqual(['smart_home.set_device_state']);

    // 4. Subthread hits an `ask`-gated sensitive tool call -> fails closed on timeout
    const shortTimeoutApprovals = new ApprovalManager({ timeoutMs: 30 });
    const gatedGateway = new McpGateway(
      [
        {
          tools: () => [
            {
              name: 'smart_home.set_device_state',
              description: 'Sensitive action',
              inputSchema: { type: 'object', properties: {} },
            },
          ],
          execute: async () => ({ ok: true }),
        },
      ],
      shortTimeoutApprovals,
      new WebSearchRouter([]),
    );
    let sawPendingApproval = false;
    shortTimeoutApprovals.onEvent((event) => {
      if (event.includes('approval')) sawPendingApproval = true;
    });

    await expect(
      gatedGateway.execute(
        {
          profileId: bot.id,
          sessionId: spawned.subthread.sessionId,
          policy: { rules: [{ pattern: 'smart_home.set_device_state', decision: 'ask' }] },
          tier: 'full',
        },
        'smart_home.set_device_state',
        { device: 'prod-switch', state: 'off' },
      ),
    ).rejects.toThrow('Permission denied');
    expect(sawPendingApproval).toBe(true);

    // 5. Subthread posts completion summary back to Bot's main thread
    await runtime.gateway.execute(
      { profileId: bot.id, sessionId: bot.mainSessionId, policy: mainPolicy, tier: 'full' },
      'bot_message_subthread',
      {
        subthreadId: spawned.subthread.id,
        content: 'Wrap up PR #88 review.',
        status: 'completed',
        summary: 'PR #88 reviewed; sensitive action awaited user approval.',
      },
    );

    const finalMainMsgs = db
      .select()
      .from(messages)
      .where(eq(messages.sessionId, bot.mainSessionId))
      .all();
    expect(
      finalMainMsgs.some((m) =>
        m.content.includes(`[Subagent: Triage PR #88](#subagent:${spawned.subthread.id})`),
      ),
    ).toBe(true);

    // 6. Deliveries audit log recorded both rejected (401) and accepted (200)
    const delivRes = await app.request(`/api/bots/${bot.id}/triggers/deliveries`);
    expect(delivRes.status).toBe(200);
    const { deliveries } = (await delivRes.json()) as {
      deliveries: Array<{ status: string; httpStatus: number }>;
    };
    expect(deliveries.some((d) => d.status === 'rejected' && d.httpStatus === 401)).toBe(true);
    expect(deliveries.some((d) => d.status === 'accepted' && d.httpStatus === 200)).toBe(true);
  });
});
