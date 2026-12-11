import { useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, Code, Eye } from 'lucide-react';

function CodeBlock({
  language,
  code,
  depth,
}: {
  language: string;
  code: string;
  depth: number;
}) {
  const isMarkdown = (language === 'markdown' || language === 'md') && depth < 2;
  const [view, setView] = useState<'rendered' | 'source'>(isMarkdown ? 'rendered' : 'source');
  const [copied, setCopied] = useState(false);

  function copy() {
    void navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div
      data-code-block
      className="my-3 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--code-bg)]"
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--side)] px-3.5 py-1.5 text-[11.5px] text-[var(--muted)]">
        <span className="font-mono font-medium">{language || 'text'}</span>
        <div className="flex items-center gap-1">
          {isMarkdown && (
            <button
              type="button"
              onClick={() => setView((v) => (v === 'rendered' ? 'source' : 'rendered'))}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
              title={view === 'rendered' ? 'View raw markdown' : 'View rendered markdown'}
            >
              {view === 'rendered' ? <Code size={12} /> : <Eye size={12} />}
              <span>{view === 'rendered' ? 'Source' : 'Preview'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
            title="Copy code"
          >
            {copied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>
      {isMarkdown && view === 'rendered' ? (
        <div className="bg-[var(--bg)] p-3.5">
          <MarkdownRenderer text={code} depth={depth + 1} />
        </div>
      ) : (
        <pre className="overflow-x-auto p-3.5 font-mono text-[12.5px] leading-relaxed text-[var(--text)]">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

export function MarkdownRenderer({ text, depth = 0 }: { text: string; depth?: number }) {
  return (
    <div className="markdown-body space-y-2.5 text-[14px] leading-[1.7] text-[var(--text)]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => <h1 className="mt-5 text-xl font-semibold tracking-tight">{children}</h1>,
          h2: ({ children }) => <h2 className="mt-4 text-lg font-semibold tracking-tight">{children}</h2>,
          h3: ({ children }) => <h3 className="mt-3.5 text-base font-semibold">{children}</h3>,
          h4: ({ children }) => <h4 className="mt-3 text-sm font-semibold">{children}</h4>,
          p: ({ children }) => <p className="leading-[1.7]">{children}</p>,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-[var(--accent-text)] underline decoration-[var(--accent)]/45 underline-offset-2 transition-colors hover:decoration-[var(--accent)]"
            >
              {children}
            </a>
          ),
          ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal space-y-1 pl-5">{children}</ol>,
          li: ({ children }) => <li className="leading-[1.65]">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-[var(--accent-border)] pl-3.5 italic text-[var(--muted)]">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="my-4 border-[var(--border)]" />,
          table: ({ children }) => (
            <div className="my-3 overflow-x-auto rounded-lg border border-[var(--border)]">
              <table className="w-full border-collapse text-left text-[13px]">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-[var(--side)] text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="border-b border-[var(--border)] px-3 py-2 font-medium">{children}</th>
          ),
          td: ({ children }) => (
            <td className="border-b border-[var(--border)]/60 px-3 py-2 align-top">{children}</td>
          ),
          pre: ({ children }) => <div data-code-block>{children}</div>,
          code: ({ className, children, ...props }) => {
            const match = /language-([^\s]+)/.exec(className || '');
            const content = String(children ?? '').replace(/\n$/, '');
            const isBlock = Boolean(match) || content.includes('\n');
            if (isBlock) {
              return <CodeBlock language={(match?.[1] ?? '').toLowerCase()} code={content} depth={depth} />;
            }
            return (
              <code
                className="rounded-md border border-[var(--border)] bg-[var(--code-bg)] px-1.5 py-0.5 font-mono text-[0.86em] text-[var(--text)]"
                {...props}
              >
                {children as ReactNode}
              </code>
            );
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
