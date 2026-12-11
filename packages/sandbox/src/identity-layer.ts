import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
export type ContextTier = "compact" | "standard" | "full";
export interface IdentityOptions {
  agentId: string;
  root: string;
  tier: ContextTier;
  instructions: string;
  skills?: { name: string; content: string; tier?: ContextTier }[];
  conciseHints?: string;
  detailedHints?: string;
  schemaDescriptions?: string;
}
function content(o: IdentityOptions) {
  return [
    o.instructions,
    o.tier !== "compact" && o.conciseHints,
    o.tier === "full" && o.detailedHints,
    o.tier === "full" && o.schemaDescriptions,
  ]
    .filter(Boolean)
    .join("\n\n");
}
export function buildTurnOnePreamble(o: IdentityOptions) {
  return `<agent-instructions>\n${content(o)}\n</agent-instructions>`;
}
export async function generateIdentityLayer(o: IdentityOptions) {
  if (!/^[a-zA-Z0-9_-]+$/.test(o.agentId)) throw new Error("Invalid agent ID");
  const workspace = join(o.root, o.agentId),
    skills = join(workspace, ".skills");
  await mkdir(workspace, { recursive: true });
  await mkdir(skills, { recursive: true });
  await writeFile(join(workspace, "AGENTS.md"), content(o));
  for (const skill of o.skills ?? []) {
    if (!/^[a-zA-Z0-9_-]+$/.test(skill.name))
      throw new Error("Invalid skill name");
    const skillTier: ContextTier = skill.tier ?? "standard";
    const include =
      o.tier === "full" ||
      (o.tier === "standard" && (skillTier === "compact" || skillTier === "standard")) ||
      (o.tier === "compact" && skillTier === "compact");
    if (!include) continue;
    await writeFile(join(skills, `${skill.name}.md`), skill.content);
  }
  return workspace;
}
