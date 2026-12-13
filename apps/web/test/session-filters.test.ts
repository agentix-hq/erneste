import { describe, expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  hasActiveSessionFilter,
  resolveInitialSessionFilter,
  selectSessionFilterPreset,
// @ts-expect-error -- root tsconfig does not enable --jsx for .tsx imports
} from '../src/components/Sidebar';
// @ts-expect-error -- root tsconfig does not enable --jsx for .tsx imports
import { SessionFiltersBar } from '../src/components/SessionFiltersBar';
import type { AgentProfile, Project, SessionFilterPreset } from '../src/lib/api';

const makePreset = (overrides: Partial<SessionFilterPreset> = {}): SessionFilterPreset => ({
  id: 'preset-1',
  userId: 'user-1',
  name: 'Active Work',
  criteria: { statuses: ['active'] },
  isDefault: false,
  sortOrder: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const sampleProjects: Project[] = [
  {
    id: 'proj-1',
    name: 'Alpha Project',
    description: 'Alpha workspace',
    color: '#d9622b',
    pinned: true,
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const sampleAgents: AgentProfile[] = [
  {
    id: 'agent-1',
    name: 'Researcher',
    description: 'Research agent',
    hatColor: '#d9622b',
    hatGlyph: 'R',
    defaultHarness: 'antigravity',
    defaultModel: 'default',
    contextTier: 'standard',
    instructions: '',
    pinned: true,
  },
];

describe('Session filter reload & state helpers', () => {
  test('applies default preset on reload when one has isDefault: true', () => {
    const presets = [
      makePreset({ id: 'p-1', name: 'Archived', criteria: { statuses: ['archived'] }, isDefault: false }),
      makePreset({
        id: 'p-2',
        name: 'Default Active',
        criteria: { projectIds: ['proj-1'], statuses: ['active'] },
        isDefault: true,
      }),
    ];

    const resolved = resolveInitialSessionFilter(presets);
    expect(resolved.activePresetId).toBe('p-2');
    expect(resolved.activeCriteria).toEqual({ projectIds: ['proj-1'], statuses: ['active'] });
  });

  test('starts unfiltered on reload when no preset is marked default', () => {
    const presets = [
      makePreset({ id: 'p-1', isDefault: false }),
      makePreset({ id: 'p-2', isDefault: false }),
    ];

    expect(resolveInitialSessionFilter(presets)).toEqual({
      activePresetId: null,
      activeCriteria: {},
    });
    expect(resolveInitialSessionFilter([])).toEqual({
      activePresetId: null,
      activeCriteria: {},
    });
  });

  test('detects active filters across preset and custom criteria', () => {
    expect(hasActiveSessionFilter(null, {})).toBe(false);
    expect(hasActiveSessionFilter(null, { projectIds: [], agentProfileIds: [], statuses: [] })).toBe(false);
    expect(hasActiveSessionFilter('p-1', {})).toBe(true);
    expect(hasActiveSessionFilter(null, { projectIds: ['proj-1'] })).toBe(true);
    expect(hasActiveSessionFilter(null, { agentProfileIds: ['agent-1'] })).toBe(true);
    expect(hasActiveSessionFilter(null, { statuses: ['waiting_approval'] })).toBe(true);
  });

  test('toggles off active preset when clicked again', () => {
    const preset = makePreset({ id: 'p-1', criteria: { statuses: ['active'] } });

    const activated = selectSessionFilterPreset(null, preset);
    expect(activated).toEqual({
      activePresetId: 'p-1',
      activeCriteria: { statuses: ['active'] },
    });

    const toggledOff = selectSessionFilterPreset('p-1', preset);
    expect(toggledOff).toEqual({
      activePresetId: null,
      activeCriteria: {},
    });

    const cleared = selectSessionFilterPreset('p-1', null);
    expect(cleared).toEqual({
      activePresetId: null,
      activeCriteria: {},
    });
  });
});

describe('SessionFiltersBar rendering', () => {
  const noop = () => {};

  test('renders nothing when closed', () => {
    const html = renderToStaticMarkup(
      React.createElement(SessionFiltersBar, {
        open: false,
        presets: [makePreset()],
        activePresetId: null,
        activeCriteria: {},
        projects: sampleProjects,
        agents: sampleAgents,
        hideProjectPicker: false,
        onSelectPreset: noop,
        onApplyCustom: noop,
        onSavePreset: noop,
        onDeletePreset: noop,
        onToggleDefaultPreset: noop,
        onClear: noop,
      }),
    );
    expect(html).toBe('');
  });

  test('renders presets, Custom button, and Clear button when open with active filter', () => {
    const preset = makePreset({ id: 'p-1', name: 'My Focus', isDefault: true });
    const html = renderToStaticMarkup(
      React.createElement(SessionFiltersBar, {
        open: true,
        presets: [preset],
        activePresetId: 'p-1',
        activeCriteria: preset.criteria,
        projects: sampleProjects,
        agents: sampleAgents,
        hideProjectPicker: true,
        onSelectPreset: noop,
        onApplyCustom: noop,
        onSavePreset: noop,
        onDeletePreset: noop,
        onToggleDefaultPreset: noop,
        onClear: noop,
      }),
    );

    expect(html).toContain('My Focus');
    expect(html).toContain('All');
    expect(html).toContain('Edit or add filter');
    expect(html).toContain('Default preset');
    expect(html).not.toContain('Alpha Project');
  });
});
