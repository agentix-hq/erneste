import { describe, expect, it } from 'bun:test';
import { resolveEffectiveContextTier } from '../src/context-tier';
import { resolveToolPolicyContextTier } from '../../../packages/mcp-gateway/src/permissions';

describe('resolveEffectiveContextTier (Model > Harness > Tool Policy > Standard)', () => {
  it('prefers modelPreference over harnessDefault and toolPolicyDefault', () => {
    expect(
      resolveEffectiveContextTier({
        modelPreference: 'compact',
        harnessDefault: 'full',
        toolPolicyDefault: 'standard',
      }),
    ).toEqual({ tier: 'compact', source: 'model_preference' });
  });

  it('prefers harnessDefault over toolPolicyDefault', () => {
    expect(
      resolveEffectiveContextTier({
        modelPreference: null,
        harnessDefault: 'full',
        toolPolicyDefault: 'compact',
      }),
    ).toEqual({ tier: 'full', source: 'harness_default' });
  });

  it('uses toolPolicyDefault when model and harness are unset', () => {
    expect(
      resolveEffectiveContextTier({
        modelPreference: null,
        harnessDefault: null,
        toolPolicyDefault: 'compact',
      }),
    ).toEqual({ tier: 'compact', source: 'tool_policy_default' });
  });

  it('falls back to standard when all are unset', () => {
    expect(resolveEffectiveContextTier({})).toEqual({ tier: 'standard', source: 'default' });
  });
});

describe('resolveToolPolicyContextTier', () => {
  it('inherits defaultContextTier from parent policy when null', () => {
    const policies = [
      { id: 'root', parentPolicyId: null, defaultContextTier: 'full' as const },
      { id: 'child', parentPolicyId: 'root', defaultContextTier: null },
    ];
    expect(resolveToolPolicyContextTier(policies, 'child')).toBe('full');
  });

  it('allows forked child policy to override parent defaultContextTier', () => {
    const policies = [
      { id: 'root', parentPolicyId: null, defaultContextTier: 'full' as const },
      { id: 'child', parentPolicyId: 'root', defaultContextTier: 'compact' as const },
    ];
    expect(resolveToolPolicyContextTier(policies, 'child')).toBe('compact');
  });

  it('handles cycles safely without infinite recursion', () => {
    const policies = [
      { id: 'a', parentPolicyId: 'b', defaultContextTier: null },
      { id: 'b', parentPolicyId: 'a', defaultContextTier: null },
    ];
    expect(resolveToolPolicyContextTier(policies, 'a')).toBeNull();
  });
});
