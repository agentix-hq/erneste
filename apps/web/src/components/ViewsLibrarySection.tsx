import { useEffect, useState } from 'react';
import { Clock, RefreshCw, Share2, Sparkles } from 'lucide-react';
import { ViewPanel, type ViewSummary } from './ViewPanel';

export function ViewsLibrarySection({ projectId }: { projectId?: string }) {
  const [views, setViews] = useState<ViewSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedViewId, setSelectedViewId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = projectId && projectId !== 'all' && projectId !== 'standalone'
      ? `?projectId=${encodeURIComponent(projectId)}`
      : '';
    fetch(`/api/views${params}`)
      .then((r) => (r.ok ? r.json() : { views: [] }))
      .then((data: { views?: ViewSummary[] }) => {
        if (active) setViews(data.views ?? []);
      })
      .catch(() => {
        if (active) setViews([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId]);

  if (selectedViewId) {
    return (
      <div className="h-[680px] rounded-xl border border-[var(--border)] overflow-hidden">
        <ViewPanel viewId={selectedViewId} onClose={() => setSelectedViewId(null)} />
      </div>
    );
  }

  if (loading) {
    return <div className="py-10 text-center text-xs text-[var(--muted)]">Loading Views...</div>;
  }

  if (views.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--border)] py-12 text-center text-xs text-[var(--muted)]">
        No saved Views yet. Ask an agent to create one using <code className="font-mono">$views</code>.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {views.map((view) => (
        <button
          key={view.id}
          type="button"
          onClick={() => setSelectedViewId(view.id)}
          className="group flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-colors hover:border-[var(--accent)]/60"
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium text-sm text-[var(--text)] truncate">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span className="truncate">{view.title}</span>
              </div>
              {view.hasQuery && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[10px] text-[var(--muted)]">
                  <RefreshCw className="h-2.5 w-2.5" /> Live
                </span>
              )}
            </div>
            {view.description && (
              <p className="line-clamp-2 text-xs text-[var(--muted)]">{view.description}</p>
            )}
          </div>
          <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--muted)]">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" />
              {new Date(view.updatedAt).toLocaleDateString()}
            </span>
            {(view.shareLatest || view.shareSpecificVersions) && (
              <span className="inline-flex items-center gap-1 text-[var(--accent)]">
                <Share2 className="h-3 w-3" /> Shared
              </span>
            )}
          </div>
        </button>
      ))}
    </div>
  );
}
