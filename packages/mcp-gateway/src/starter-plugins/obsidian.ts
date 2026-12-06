import { readdir, readFile, appendFile, realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import type { Plugin } from '../plugins';
export function obsidianPlugin(root: string): Plugin {
  return {
    manifest: {
      id: 'obsidian',
      name: 'Obsidian',
      config: ['vaultPath'],
      tools: ['append_note', 'read_note', 'search_notes'].map((name) => ({
        name,
        inputSchema: { type: 'object' },
      })),
    },
    async execute(name, args) {
      const base = await realpath(root);
      if (name === 'search_notes') {
        const files = await readdir(base, { recursive: true });
        return files.filter((f) =>
          String(f)
            .toLowerCase()
            .includes(String(args.query ?? '').toLowerCase()),
        );
      }
      const path = await realpath(resolve(base, String(args.path)));
      if (!path.startsWith(base + sep)) throw new Error('Path outside vault');
      if (name === 'read_note') return readFile(path, 'utf8');
      if (name === 'append_note') {
        await appendFile(path, String(args.content));
        return { ok: true };
      }
      throw new Error('Unknown tool');
    },
  };
}
