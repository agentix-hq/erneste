import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, ChevronDown } from 'lucide-react';
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from './ui/accordion';
import { ScrollArea } from './ui/scroll-area';
import { ApprovalCard } from './ApprovalCard';
import { ComposerPicker } from './ComposerPicker';
import type { Agent, Approval, Message, Sandbox, Session } from '../lib/api';

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={i}>{part.slice(2, -2)}</strong>
    ) : part.startsWith('`') && part.endsWith('`') ? (
      <code
        key={i}
        className="rounded bg-[var(--card)] px-1 py-0.5 font-mono text-sm"
      >
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    ),
  );
}
function Markdown({ text }: { text: string }) {
  const lines = text.split('\n');
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('```')) {
      const code: string[] = [];
      while (++i < lines.length && !lines[i].startsWith('```'))
        code.push(lines[i]);
      blocks.push(
        <pre
          key={i}
          className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[#141413] p-3 font-mono text-xs"
        >
          <code>{code.join('\n')}</code>
        </pre>,
      );
    } else if (/^\s*(?:[-*+] |\d+\. )/.test(line)) {
      const ordered = /^\s*\d+\. /.test(line);
      const marker = ordered ? /^\s*\d+\. / : /^\s*[-*+] /;
      const List = ordered ? 'ol' : 'ul';
      const items = [line.replace(marker, '')];
      while (i + 1 < lines.length && marker.test(lines[i + 1])) {
        items.push(lines[++i].replace(marker, ''));
      }
      blocks.push(
        <List
          key={i}
          className={
            ordered ? 'list-decimal space-y-1 pl-5' : 'list-disc space-y-1 pl-5'
          }
        >
          {items.map((item, index) => (
            <li key={index}>{inline(item)}</li>
          ))}
        </List>,
      );
    } else if (/^#{1,6} /.test(line)) {
      const level = line.match(/^#+/)![0].length;
      const content = inline(line.slice(level + 1));
      blocks.push(
        <div
          key={i}
          role="heading"
          aria-level={level}
          className="mt-3 font-semibold text-[var(--text)]"
        >
          {content}
        </div>,
      );
    } else if (line.trim()) blocks.push(<p key={i}>{inline(line)}</p>);
  }
  return <div className="space-y-2 leading-7 text-[var(--text)]">{blocks}</div>;
}
function ToolCalls({ json }: { json: string }) {
  let calls: unknown[];
  try {
    const parsed: unknown = JSON.parse(json);
    calls = Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    calls = [json];
  }
  return (
    <Accordion type="multiple" className="mb-4 space-y-2">
      {calls.map((call, i) => {
        const data =
          typeof call === 'object' && call !== null
            ? (call as Record<string, unknown>)
            : {};
        return (
          <AccordionItem
            key={i}
            value={String(i)}
            className="rounded-xl border border-[var(--border)] bg-[var(--side)] px-3"
          >
            <AccordionTrigger className="flex w-full items-center gap-2 py-3 text-left text-sm">
              <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-400">
                {String(data.permission || 'allow')}
              </span>
              <span className="font-mono text-[var(--text)]">
                {String(data.toolName || data.title || 'Tool call')}
              </span>
              <span className="text-xs text-[#96938a]">
                {[data.provider, data.summary].filter(Boolean).join(' · ')}
              </span>
              <ChevronDown
                size={16}
                className="ml-auto shrink-0 text-[#96938a]"
              />
            </AccordionTrigger>
            <AccordionContent>
              <pre className="mb-3 overflow-x-auto rounded-lg bg-[#141413] p-3 font-mono text-xs text-[#c8c4ba]">
                {JSON.stringify(call, null, 2)}
              </pre>
            </AccordionContent>
          </AccordionItem>
        );
      })}
    </Accordion>
  );
}
export function ChatWorkspace({
  agent,
  session,
  messages,
  approvals,
  sandboxes,
  busy,
  onChange,
  onSend,
  onRefresh,
  onError,
}: {
  agent?: Agent;
  session?: Session;
  messages: Message[];
  approvals: Approval[];
  sandboxes: Sandbox[];
  busy: boolean;
  onChange: (c: Partial<Session>) => void;
  onSend: (s: string) => Promise<void>;
  onRefresh: () => void;
  onError: (s: string) => void;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = bottom.current?.closest(
      '[data-radix-scroll-area-viewport]',
    );
    if (
      viewport &&
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 120
    ) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }, [messages, approvals]);
  async function send() {
    if (!text.trim() || sending || busy) return;
    const value = text;
    setText('');
    if (textarea.current) textarea.current.style.height = 'auto';
    setSending(true);
    try {
      await onSend(value);
    } finally {
      setSending(false);
    }
  }
  const status =
    sandboxes.find((s) => s.harness === session?.harness)?.status || 'unknown';
  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-2 border-b border-[var(--border)] px-6 py-4 text-sm">
        <span>{agent?.name || 'Erneste'}</span>
        <span className="text-[#77746d]">/</span>
        <strong>{session?.title || 'Select a session'}</strong>
        {session && (
          <span className="ml-auto rounded-full bg-emerald-500/10 px-3 py-1 text-xs text-emerald-400">
            ● Sandbox {status} · internal net
          </span>
        )}
      </header>
      <ScrollArea className="min-h-0 flex-1 overflow-hidden">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-6 py-6">
          {messages.map((m) =>
            m.role === 'user' ? (
              <div
                key={m.id}
                className="ml-auto max-w-[70%] whitespace-pre-wrap break-words rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 py-3"
              >
                {m.content}
              </div>
            ) : m.role === 'system' ? (
              <div
                key={m.id}
                className="whitespace-pre-wrap rounded-lg border border-[var(--border)] px-4 py-3 text-sm text-[#aaa69c]"
              >
                {m.content}
              </div>
            ) : (
              <div key={m.id}>
                {m.toolCallsJson && <ToolCalls json={m.toolCallsJson} />}
                <Markdown text={m.content} />
              </div>
            ),
          )}
          {approvals.map((a) => (
            <ApprovalCard
              key={a.id}
              approval={a}
              onChange={onRefresh}
              onError={onError}
            />
          ))}
          <div ref={bottom} />
        </div>
      </ScrollArea>
      {session && (
        <div className="mx-auto w-full max-w-[760px] px-6 pb-4">
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--side)] p-3">
            <textarea
              aria-label="Message"
              ref={textarea}
              rows={1}
              className="max-h-48 w-full resize-none bg-transparent p-1 text-sm outline-none"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                e.currentTarget.style.height = 'auto';
                e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
              }}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder={`Message ${agent?.name || 'agent'} agent...`}
            />
            <div className="flex items-center justify-end gap-2">
              <ComposerPicker
                session={session}
                sandboxes={sandboxes}
                onChange={onChange}
              />
              <button
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#d9622b] text-white disabled:opacity-50"
                aria-label="Send message"
                disabled={busy || sending || !text.trim()}
                onClick={() => void send()}
              >
                <ArrowUp size={17} />
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
