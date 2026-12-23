import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyVoicePermissionScope,
  evaluatePolicy,
  type ProfilePolicy,
  type ToolAccessKind,
} from '../../../packages/mcp-gateway/src/index';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import { compileCommandPattern, loadStaticCommandSets, matchStaticCommand } from '../src/voice-pipelines';

const tempDirs: string[] = [];
const prevDataDir = process.env.ERNESTE_DATA_DIR;

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
  if (prevDataDir === undefined) delete process.env.ERNESTE_DATA_DIR;
  else process.env.ERNESTE_DATA_DIR = prevDataDir;
});

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'erneste-vp-'));
  tempDirs.push(dir);
  process.env.ERNESTE_DATA_DIR = dir;

  const db = createDb(':memory:');
  const app = createApp(db, { requireAuth: false });
  const signUp = await app.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'operator@example.com', name: 'Operator', password: 'test-password-123' }),
  });
  expect(signUp.status).toBe(200);
  const cookie = signUp.headers.getSetCookie()[0]!.split(';')[0]!;

  return {
    app,
    db,
    req: (path: string, method = 'GET', body?: BodyInit, extra?: Record<string, string>) =>
      app.request('/api/voice/' + path, {
        method,
        body,
        headers: { cookie, 'X-Erneste-Voice': '1', ...extra },
      }),
  };
}

test('applyVoicePermissionScope enforces fail-closed overlays', () => {
  const base: ProfilePolicy = {
    rules: [
      { pattern: 'weather.get_forecast', decision: 'allow' },
      { pattern: 'email.read_inbox', decision: 'allow' },
      { pattern: 'smart_home.set_light', decision: 'allow' },
      { pattern: 'unknown.tool', decision: 'allow' },
      { pattern: 'shell.exec', decision: 'deny' },
    ],
    defaultDecision: 'deny',
  };
  const accessMap = new Map<string, ToolAccessKind>([
    ['weather.get_forecast', 'read'],
    ['email.read_inbox', 'read'],
    ['smart_home.set_light', 'write'],
  ]);

  const askPolicy = applyVoicePermissionScope(base, {
    scope: 'read_only_ask',
    sensitiveTools: ['email.read_*'],
    toolAccessMap: accessMap,
  });
  expect(evaluatePolicy(askPolicy, 'weather.get_forecast')).toBe('allow');
  expect(evaluatePolicy(askPolicy, 'email.read_inbox')).toBe('ask');
  expect(evaluatePolicy(askPolicy, 'smart_home.set_light')).toBe('ask');
  expect(evaluatePolicy(askPolicy, 'unknown.tool')).toBe('ask'); // untagged fails closed to ask
  expect(evaluatePolicy(askPolicy, 'shell.exec')).toBe('deny'); // deny never downgraded

  const denyPolicy = applyVoicePermissionScope(base, {
    scope: 'read_only_deny',
    sensitiveTools: ['email.read_*'],
    toolAccessMap: accessMap,
  });
  expect(evaluatePolicy(denyPolicy, 'weather.get_forecast')).toBe('allow');
  expect(evaluatePolicy(denyPolicy, 'email.read_inbox')).toBe('deny');
  expect(evaluatePolicy(denyPolicy, 'smart_home.set_light')).toBe('deny');
  expect(evaluatePolicy(denyPolicy, 'unknown.tool')).toBe('deny');

  const inheritPolicy = applyVoicePermissionScope(base, {
    scope: 'inherit',
    sensitiveTools: ['email.read_*'],
    toolAccessMap: accessMap,
  });
  expect(inheritPolicy).toBe(base);
});

test('compileCommandPattern and matchStaticCommand extract slots from $CITY and built-in rules', () => {
  const compiled = compileCommandPattern("What's the weather in $CITY [{day}]?");
  const m = compiled.regex.exec("What's the weather in Berlin tomorrow");
  expect(m?.groups?.city).toBe('Berlin');
  expect(m?.groups?.day).toBe('tomorrow');

  const { sets } = loadStaticCommandSets();
  const hit = matchStaticCommand("What's the weather in Berlin tomorrow?", sets, ['weather']);
  expect(hit?.rule.id).toBe('weather-current');
  expect(hit?.slots).toEqual({ city: 'berlin', day: 'tomorrow' });
  expect(hit?.renderedArgs).toEqual({ location: 'berlin', when: 'tomorrow' });

  const miss = matchStaticCommand('Summarize my last three pull requests', sets, ['weather']);
  expect(miss).toBeNull();
});

test('voice pipelines CRUD enforces single isDefault invariant and dry-run test trace', async () => {
  const { req } = await setup();

  const create1 = await req(
    'pipelines',
    'POST',
    JSON.stringify({
      name: 'Home Assistant',
      isDefault: true,
      staticCommandSetIds: ['weather', 'plugin:home-assistant'],
      target: { kind: 'agent', agentProfileId: 'agent-research' },
      permissionScope: 'read_only_ask',
    }),
    { 'Content-Type': 'application/json' },
  );
  expect(create1.status).toBe(201);
  const p1 = (await create1.json()).pipeline;
  expect(p1.isDefault).toBe(true);

  const create2 = await req(
    'pipelines',
    'POST',
    JSON.stringify({
      name: 'Coding Desk',
      isDefault: true,
      staticCommandSetIds: [],
      target: { kind: 'agent', agentProfileId: 'agent-research' },
      permissionScope: 'read_only_deny',
    }),
    { 'Content-Type': 'application/json' },
  );
  expect(create2.status).toBe(201);
  const p2 = (await create2.json()).pipeline;
  expect(p2.isDefault).toBe(true);

  const list = await (await req('pipelines')).json();
  expect(list.pipelines.find((p: { id: string }) => p.id === p1.id).isDefault).toBe(false);
  expect(list.pipelines.find((p: { id: string }) => p.id === p2.id).isDefault).toBe(true);

  const dryHit = await (
    await req(
      `pipelines/${p1.id}/test`,
      'POST',
      JSON.stringify({ transcript: "What's the weather in Berlin tomorrow?" }),
      { 'Content-Type': 'application/json' },
    )
  ).json();
  expect(dryHit.stage).toBe('static_command');
  expect(dryHit.matchedCommand.slots.city).toBe('berlin');

  const del = await req(`pipelines/${p2.id}`, 'DELETE');
  expect(del.status).toBe(200);
});

test('wake word upload + satellite pairing token download auth and revocation', async () => {
  const { app, req } = await setup();

  const form = new FormData();
  form.append('name', 'Hey Mini');
  form.append('defaultThreshold', '0.55');
  form.append('file', new File([new Uint8Array([0x08, 0x01, 0x12, 0x02, 0xaa, 0xbb])], 'hey_mini.onnx'));

  const up = await req('wake-words', 'POST', form);
  expect(up.status).toBe(201);
  const model = (await up.json()).model;
  expect(model.slug).toBe('hey_mini');
  expect(model.sha256).toHaveLength(64);

  // Pair a satellite
  const pairing = await (
    await req('satellites/pairing', 'POST', JSON.stringify({ name: 'Kitchen Mini' }), {
      'Content-Type': 'application/json',
    })
  ).json();
  expect(pairing.pairingCode).toMatch(/^\d{6}$/);

  const pairRes = await app.request('/api/voice/satellites/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: pairing.pairingCode, name: 'Kitchen Mini' }),
  });
  expect(pairRes.status).toBe(200);
  const { satellite, token } = await pairRes.json();
  expect(satellite.status).toBe('paired');
  expect(token).toMatch(/^vsat_/);

  // Paired satellite can download wake-word model
  const dlOk = await app.request(`/api/voice/wake-words/${model.id}/download`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(dlOk.status).toBe(200);
  expect(dlOk.headers.get('X-Sha256')).toBe(model.sha256);

  // Revoke satellite -> download rejected
  const rev = await req(`satellites/${satellite.id}/revoke`, 'POST');
  expect(rev.status).toBe(200);
  const dlRevoked = await app.request(`/api/voice/wake-words/${model.id}/download`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(dlRevoked.status).toBe(401);
});

test('default openWakeWord models and Okay Nabu are seeded automatically', async () => {
  const { req } = await setup();
  const res = await req('wake-words');
  expect(res.status).toBe(200);
  const { models, baseModels } = await res.json();
  const slugs = models.map((m: { slug: string }) => m.slug);
  expect(slugs).toContain('ok_nabu');
  expect(slugs).toContain('alexa');
  expect(slugs).toContain('hey_jarvis');
  expect(slugs).toContain('hey_mycroft');
  expect(slugs).toContain('hey_rhasspy');
  expect(slugs).toContain('timer');
  expect(slugs).toContain('weather');
  expect(models.every((m: { isDefault: boolean }) => m.isDefault === true)).toBe(true);
  expect(baseModels.map((b: { kind: string }) => b.kind)).toEqual(['melspectrogram', 'embedding_model']);
});
