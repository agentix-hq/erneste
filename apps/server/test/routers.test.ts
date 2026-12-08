import { describe, expect, test } from 'bun:test';
import {
  buildRouterPrompt,
  discoverOpenAiModels,
  filterEligibleAgents,
  parseRoutedAgentId,
  runJevChoice,
  type RoutableAgent,
} from '../src/direct-api';

const agents: RoutableAgent[] = [
  { id: 'agent-research', name: 'Research', description: 'Web research' },
  { id: 'agent-smarthome', name: 'Smart Home', description: 'Home Assistant control' },
  { id: 'agent-kleinanzeigen', name: 'Kleinanzeigen', description: 'Classifieds search' },
];

describe('routers & direct-api', () => {
  test('filters eligible agents with whitelist and blacklist', () => {
    expect(filterEligibleAgents(agents, [], ['agent-smarthome']).map((a) => a.id)).toEqual([
      'agent-research',
      'agent-kleinanzeigen',
    ]);
    expect(
      filterEligibleAgents(agents, ['agent-research', 'agent-smarthome'], ['agent-smarthome']).map((a) => a.id),
    ).toEqual(['agent-research']);
  });

  test('builds router prompt and parses routed agent ID', () => {
    const prompt = buildRouterPrompt('Find Munich PCs', agents, 'Prefer specialized agents.');
    expect(prompt).toContain('Prefer specialized agents.');
    expect(prompt).toContain('agent-kleinanzeigen: Kleinanzeigen');
    expect(parseRoutedAgentId('agent-kleinanzeigen', agents)).toBe('agent-kleinanzeigen');
    expect(parseRoutedAgentId('I recommend `agent-smarthome` for this.', agents)).toBe('agent-smarthome');
    expect(parseRoutedAgentId('unknown-agent', agents)).toBeNull();
  });

  test('discovers OpenAI-compatible models', async () => {
    const models = await discoverOpenAiModels({
      baseUrl: 'http://localhost:11434',
      fetcher: (async () =>
        new Response(JSON.stringify({ data: [{ id: 'llama3.2' }, { id: 'qwen2.5' }] }), { status: 200 })) as unknown as typeof fetch,
    });
    expect(models).toEqual(['llama3.2', 'qwen2.5']);
  });

  test('calls Jev choice primitive and reads selected option', async () => {
    let capturedBody: any;
    const result = await runJevChoice({
      baseUrl: 'https://jev.example.com/v1/decide',
      model: 'jev-latest',
      state: 'Turn off living room lights',
      instructions: 'Pick the best agent',
      options: ['agent-research', 'agent-smarthome'],
      fetcher: (async (_url: unknown, init?: RequestInit) => {
        capturedBody = JSON.parse(String(init?.body ?? '{}'));
        return new Response(
          JSON.stringify({ choices: { route: { selected: 'agent-smarthome', confidence: 0.96 } } }),
          { status: 200 },
        );
      }) as unknown as typeof fetch,
    });
    expect(capturedBody.questions.route.type).toBe('choice');
    expect(capturedBody.questions.route.options).toEqual(['agent-research', 'agent-smarthome']);
    expect(result).toEqual({ selected: 'agent-smarthome', confidence: 0.96 });
  });
});
