import { useState, type ReactNode } from 'react';

export interface ProposalVariant {
  id: string;
  label: string;
  note: string;
  preferred?: boolean;
  render: () => ReactNode;
}

export function ProposalShell({
  title,
  sourcePath,
  whereUsed,
  summary,
  issues,
  before,
  variants,
}: {
  title: string;
  sourcePath: string;
  whereUsed?: string;
  summary: string;
  issues: string[];
  before: ReactNode;
  variants: ProposalVariant[];
}) {
  const [activeId, setActiveId] = useState(variants[0]?.id ?? '');
  const current = variants.find((v) => v.id === activeId) ?? variants[0];

  return (
    <div className="space-y-6">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">{title}</h1>
          <span className="rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
            {sourcePath}
          </span>
        </div>
        <p className="w-full text-center text-xs leading-relaxed text-[var(--muted)]">
          {whereUsed && (
            <>
              <span className="font-medium text-[var(--text)]/80">Where it’s used:</span> {whereUsed}
              <br />
            </>
          )}
          <span className="font-medium text-[var(--text)]/80">Revamp goals:</span> {summary}
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="flex flex-col gap-3">
          <div className="flex h-8 items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
              Before (Production)
            </span>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4">
            {before}
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3.5">
            <div className="mb-1.5 text-[11px] font-medium text-[var(--text)]">
              Unslop issues to address
            </div>
            <ul className="list-disc space-y-1 pl-4 text-xs text-[var(--muted)]">
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
              After (Proposals)
            </span>
            <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--side)] p-0.5">
              {variants.map((variant) => {
                const active = variant.id === current?.id;
                return (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => setActiveId(variant.id)}
                    className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] transition-colors ${
                      active
                        ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                    title={variant.preferred ? 'Preferred option (selected for implementation)' : undefined}
                  >
                    {variant.preferred && (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                    )}
                    <span>{variant.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4">
            {current?.render()}
          </div>

          {current && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3.5 text-xs text-[var(--muted)]">
              <span className="font-medium text-[var(--text)]">{current.label}: </span>
              {current.note}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
