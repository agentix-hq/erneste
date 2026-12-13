import { activeProposals, componentShowcases } from '../registry';

export function HomePage({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <div className="space-y-10">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-6">
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
          Erneste Metadesign
        </h1>
        <p className="text-xs text-[var(--muted)]">
          Live design system, production component showcases, and Before/After UI proposals.
        </p>
      </header>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            Foundations
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <button
            type="button"
            onClick={() => onNavigate('/metadesign/design-system')}
            className="flex flex-col items-start gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4 text-left transition-colors hover:border-[var(--accent)]"
          >
            <span className="text-sm font-medium text-[var(--text)]">Design System</span>
            <span className="text-xs text-[var(--muted)]">
              Color tokens, theme presets, typography scales, radii, and base primitives.
            </span>
          </button>
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            Components ({componentShowcases.length})
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {componentShowcases.map((item) => (
            <button
              key={item.slug}
              type="button"
              onClick={() => onNavigate(`/metadesign/components/${item.slug}`)}
              className="flex flex-col items-start gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4 text-left transition-colors hover:border-[var(--accent)]"
            >
              <span className="text-sm font-medium text-[var(--text)]">{item.title}</span>
              <span className="text-xs text-[var(--muted)]">{item.description}</span>
              <span className="mt-1 font-mono text-[10px] text-[var(--muted)]">
                {item.sourcePath}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            Active Proposals ({activeProposals.length})
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {activeProposals.map((item) => (
            <button
              key={item.slug}
              type="button"
              onClick={() => onNavigate(`/metadesign/proposals/${item.slug}`)}
              className="flex flex-col items-start gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4 text-left transition-colors hover:border-[var(--accent)]"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-sm font-medium text-[var(--text)]">{item.title}</span>
                <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                  {item.variantCount} options
                </span>
              </div>
              <span className="text-xs text-[var(--muted)]">{item.description}</span>
              <span className="mt-1 font-mono text-[10px] text-[var(--muted)]">
                {item.targetComponent}
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
