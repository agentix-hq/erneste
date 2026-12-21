import { describe, expect, test } from 'bun:test';
import { createDb } from '../db';
import { createSessionFilterRoutes } from './session-filters';
import { createLabelRoutes } from './labels';

const mockAuth = {
  api: {
    getSession: async () => null,
  },
} as any;

describe('scoped session-filters and labels routes', () => {
  test('isolates isDefault presets per (userId, scope)', async () => {
    const db = createDb(':memory:');
    const app = createSessionFilterRoutes(db, mockAuth);

    const post = (body: unknown) =>
      app.request('/api/session-filters', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-user-id': 'u1' },
        body: JSON.stringify(body),
      });

    const s1 = await (await post({ scope: 'sessions', name: 'Active', isDefault: true, criteria: { statuses: ['active'] } })).json() as any;
    const b1 = await (await post({ scope: 'bots', name: 'Triage', isDefault: true, criteria: { keyword: 'triage' } })).json() as any;
    const s2 = await (await post({ scope: 'sessions', name: 'Waiting', isDefault: true, criteria: { statuses: ['waiting_approval'] } })).json() as any;

    expect(s1.preset.scope).toBe('sessions');
    expect(b1.preset.scope).toBe('bots');
    expect(s2.preset.scope).toBe('sessions');

    const all = await (await app.request('/api/session-filters', { headers: { 'x-user-id': 'u1' } })).json() as any;
    const byId = Object.fromEntries(all.presets.map((p: any) => [p.id, p]));
    expect(byId[s1.preset.id].isDefault).toBe(false);
    expect(byId[s2.preset.id].isDefault).toBe(true);
    expect(byId[b1.preset.id].isDefault).toBe(true);

    const botsOnly = await (await app.request('/api/session-filters?scope=bots', { headers: { 'x-user-id': 'u1' } })).json() as any;
    expect(botsOnly.presets.length).toBe(1);
    expect(botsOnly.presets[0].id).toBe(b1.preset.id);
  });

  test('supports creating, updating, toggling, and deleting unified labels', async () => {
    const db = createDb(':memory:');
    const app = createLabelRoutes(db, mockAuth);

    const createdRes = await app.request('/api/labels', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-user-id': 'u1' },
      body: JSON.stringify({ name: 'Bug', color: '#ef4444' }),
    });
    expect(createdRes.status).toBe(201);
    const { label } = (await createdRes.json()) as any;

    const updatedRes = await app.request(`/api/labels/${label.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-user-id': 'u1' },
      body: JSON.stringify({ name: 'Urgent Bug' }),
    });
    expect(updatedRes.status).toBe(200);
    const updated = (await updatedRes.json()) as any;
    expect(updated.label.name).toBe('Urgent Bug');

    const toggleOn = await (
      await app.request('/api/labels/toggle', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-user-id': 'u1' },
        body: JSON.stringify({ labelId: label.id, entityType: 'project', entityId: 'proj-1' }),
      })
    ).json() as any;
    expect(toggleOn.assigned).toBe(true);
    expect(toggleOn.labelIds).toEqual([label.id]);

    const delRes = await app.request(`/api/labels/${label.id}`, {
      method: 'DELETE',
      headers: { 'x-user-id': 'u1' },
    });
    expect(delRes.status).toBe(200);

    const listed = (await (
      await app.request('/api/labels', { headers: { 'x-user-id': 'u1' } })
    ).json()) as any;
    expect(listed.labels).toEqual([]);
    expect(listed.assignments).toEqual([]);
  });
});
