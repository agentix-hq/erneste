import { test, expect } from 'bun:test';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { EgressProxy, generateIdentityLayer, DockerManager } from '../src';

test('proxy allows gateway and rejects other hosts', async () => {
 const upstream = Bun.serve({port: 0, fetch: () => new Response('ok')});
 const proxy = new EgressProxy({allowedDomains: [], gateway: {host:'127.0.0.1', port:upstream.port!}}); const port = await proxy.start();
 try { const allowed = await fetch(`http://127.0.0.1:${upstream.port}/`, {proxy:`http://127.0.0.1:${port}`}); expect(await allowed.text()).toBe('ok'); const blocked = await fetch('http://example.com/', {proxy:`http://127.0.0.1:${port}`}); expect(blocked.status).toBe(403); } finally { await proxy.stop(); upstream.stop(); }
});
test('identity tiers filter hints and skills', async () => {
 const root = await mkdtemp(join(process.cwd(), 'packages/sandbox/test/identity-'));
 try { for (const tier of ['compact','standard','full'] as const) { const path = await generateIdentityLayer({root, agentId:tier, tier, instructions:'base', conciseHints:'concise', detailedHints:'detail', skills:[{name:'core',content:'core'}, {name:'extra',content:'extra',tier:'full'}]}); const text = await readFile(join(path,'AGENTS.md'),'utf8'); expect(text.includes('concise')).toBe(tier !== 'compact'); expect(text.includes('detail')).toBe(tier === 'full'); expect((await readdir(join(path,'.skills'))).length).toBe(tier === 'compact' ? 0 : tier === 'standard' ? 1 : 2); } } finally { await rm(root,{recursive:true,force:true}); }
});
test('docker command includes isolation and mounts', async () => {
 const calls: string[][] = []; const runner = { async run(args: string[]) { calls.push(args); return {exitCode: args[1] === 'network' && args[2] === 'inspect' ? 1 : 0, stdout:'', stderr:''}; } }; const manager = new DockerManager({runner,proxyUrl:'http://proxy:8080',mcpUrl:'http://gateway:3000',images:{opencode:'image',codex:'image',antigravity:'image',fx:'image'}}); await manager.startInstance('opencode','agent','/workspace'); expect(calls[1]).toContain('--internal'); expect(calls[2]).toContain('erneste-auth-opencode:/home/agent'); expect(calls[2]).toContain('/workspace:/agents/agent'); expect(calls[2]).toContain('HTTP_PROXY=http://proxy:8080');
});
