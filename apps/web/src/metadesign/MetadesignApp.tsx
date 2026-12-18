import { useEffect, useState } from 'react';
import { Moon, Sun, ArrowLeft } from 'lucide-react';
import { applyTheme, builtInThemes, selectedTheme } from '../lib/themes';
import { activeProposals, archivedProposals, componentShowcases } from './registry';
import { HomePage } from './pages/HomePage';
import { DesignSystemPage } from './pages/DesignSystemPage';

function getPath(): string {
  return window.location.pathname.replace(/\/+$/, '') || '/metadesign';
}

export default function MetadesignApp() {
  const [path, setPath] = useState<string>(getPath);
  const [scheme, setScheme] = useState<'dark' | 'light'>(() => {
    const saved = (localStorage.getItem('theme') || 'dark').toLowerCase();
    return saved === 'light' ? 'light' : 'dark';
  });
  const [themeId, setThemeId] = useState<string>(() => selectedTheme());

  useEffect(() => {
    applyTheme(scheme, themeId);
  }, [scheme, themeId]);

  useEffect(() => {
    const onPopState = () => setPath(getPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function navigate(nextPath: string) {
    if (nextPath === path) return;
    window.history.pushState({}, '', nextPath);
    setPath(nextPath);
    window.scrollTo({ top: 0 });
  }

  const isHome = path === '/metadesign';
  const isDesignSystem = path === '/metadesign/design-system';
  const componentMatch = path.startsWith('/metadesign/components/')
    ? componentShowcases.find((c) => `/metadesign/components/${c.slug}` === path)
    : undefined;
  const proposalMatch = path.startsWith('/metadesign/proposals/')
    ? [...activeProposals, ...archivedProposals].find((p) => `/metadesign/proposals/${p.slug}` === path)
    : undefined;

  return (
    <div className="flex min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--side)]">
        <div className="flex h-14 items-center justify-between border-b border-[var(--border)] px-4">
          <button
            type="button"
            onClick={() => navigate('/metadesign')}
            className="flex items-center gap-2 text-left"
          >
            <span className="font-mono text-xs font-semibold tracking-tight text-[var(--text)]">
              /metadesign
            </span>
          </button>
          <a
            href="/"
            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
            title="Back to Erneste"
          >
            <ArrowLeft size={12} />
            App
          </a>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 text-xs">
          <div className="mb-5">
            <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Overview
            </div>
            <button
              type="button"
              onClick={() => navigate('/metadesign')}
              className={`flex w-full items-center rounded-md px-2 py-1.5 text-left transition-colors ${
                isHome
                  ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              Index
            </button>
            <button
              type="button"
              onClick={() => navigate('/metadesign/design-system')}
              className={`flex w-full items-center rounded-md px-2 py-1.5 text-left transition-colors ${
                isDesignSystem
                  ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              Design System
            </button>
          </div>

          <div className="mb-5">
            <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Components ({componentShowcases.length})
            </div>
            <div className="space-y-0.5">
              {componentShowcases.map((item) => {
                const active = componentMatch?.slug === item.slug;
                return (
                  <button
                    key={item.slug}
                    type="button"
                    onClick={() => navigate(`/metadesign/components/${item.slug}`)}
                    className={`flex w-full items-center rounded-md px-2 py-1.5 text-left transition-colors ${
                      active
                        ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {item.title}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mb-5">
            <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Proposals ({activeProposals.length})
            </div>
            <div className="space-y-0.5">
              {activeProposals.map((item) => {
                const active = proposalMatch?.slug === item.slug;
                return (
                  <button
                    key={item.slug}
                    type="button"
                    onClick={() => navigate(`/metadesign/proposals/${item.slug}`)}
                    className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors ${
                      active
                        ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span>{item.title}</span>
                    <span className="font-mono text-[10px] text-[var(--muted)]">
                      {item.variantCount}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {archivedProposals.length > 0 && (
            <div>
              <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                Archived Proposals ({archivedProposals.length})
              </div>
              <div className="space-y-0.5">
                {archivedProposals.map((item) => {
                  const active = proposalMatch?.slug === item.slug;
                  return (
                    <button
                      key={item.slug}
                      type="button"
                      onClick={() => navigate(`/metadesign/proposals/${item.slug}`)}
                      className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors ${
                        active
                          ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                          : 'text-[var(--muted)]/80 hover:text-[var(--text)]'
                      }`}
                    >
                      <span>{item.title}</span>
                      <span className="font-mono text-[10px] text-[var(--muted)]">
                        {item.variantCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </nav>

        <div className="border-t border-[var(--border)] p-3">
          <div className="flex items-center gap-2">
            <select
              aria-label="Theme preset"
              value={themeId}
              onChange={(e) => setThemeId(e.target.value)}
              className="h-7 flex-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 text-[11px] text-[var(--text)] outline-none"
            >
              <option value="erneste">Erneste Default</option>
              {builtInThemes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setScheme((s) => (s === 'dark' ? 'light' : 'dark'))}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]"
              title={`Switch to ${scheme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {scheme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
            </button>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1 overflow-x-hidden">
        <div className="mx-auto max-w-6xl px-8 py-8">
          {isHome && <HomePage onNavigate={navigate} />}
          {isDesignSystem && <DesignSystemPage />}
          {componentMatch && <componentMatch.component />}
          {proposalMatch && <proposalMatch.component />}
          {!isHome && !isDesignSystem && !componentMatch && !proposalMatch && (
            <div className="py-16 text-center">
              <p className="font-mono text-xs text-[var(--muted)]">404</p>
              <p className="mt-2 text-sm text-[var(--text)]">
                Unknown metadesign route: <code>{path}</code>
              </p>
              <button
                type="button"
                onClick={() => navigate('/metadesign')}
                className="mt-4 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs text-[var(--text)]"
              >
                Return to Index
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
