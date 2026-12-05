import type { ContextTier, HandoffMessage } from "./types";

export function compactSessionForHandoff(
  messages: HandoffMessage[],
  targetContextTier: ContextTier,
): string {
  const limit = { compact: 2, standard: 6, full: 12 }[targetContextTier];
  // A user message starts a turn; retain any following assistant or tool messages with it.
  let start = messages.length;
  let turns = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user" && ++turns > limit) break;
    start = i;
  }
  const older = messages.slice(0, start);
  const recent = messages.slice(start);
  const excerpts = older
    .map(
      (m) =>
        `${m.role}: ${m.content.replace(/\s+/g, " ").trim().slice(0, 100)}`,
    )
    .filter(Boolean);
  const summary =
    excerpts
      .slice(-8)
      .map((excerpt) => `- ${excerpt}`)
      .join("\n")
      .slice(0, 600) || "- (none)";
  const conversation = recent
    .map(
      (m) =>
        `${m.role}: ${m.content}${m.toolCalls?.length ? `\nTools: ${JSON.stringify(m.toolCalls)}` : ""}`,
    )
    .join("\n");
  return `<session-handoff tier="${targetContextTier}">\nEarlier context (${older.length} messages):\n${summary}\nRecent conversation:\n${conversation}\n</session-handoff>`;
}
