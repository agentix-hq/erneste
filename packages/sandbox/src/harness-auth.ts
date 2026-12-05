import { defaultRunner, type CommandRunner, type Harness } from './docker-manager';
export async function loginHarness(harness: Harness, runner: CommandRunner = defaultRunner) {
  const commands: Record<Harness, string[]> = { antigravity: ['agy', 'auth', 'login', '--no-browser'], codex: ['codex', 'login'], opencode: ['opencode', 'auth', 'login'], fx: [] };
  if (!commands[harness].length) throw new Error('fx requires API key configuration');
  return runner.run(['docker', 'exec', '-i', `erneste-${harness}`, ...commands[harness]]);
}
