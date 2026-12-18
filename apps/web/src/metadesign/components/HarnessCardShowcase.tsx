import { useState, type ReactNode } from 'react';
import { Eye, EyeOff, GripVertical, Star } from 'lucide-react';
import { Button } from '../../components/ui/button';

interface HarnessModelItem {
  id: string;
  name: string;
}

const FIXTURE_MODELS: HarnessModelItem[] = [
  { id: 'gemini-3-pro', name: 'Gemini 3 Pro' },
  { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5' },
  { id: 'qwen2.5-14b-instruct', name: 'Qwen 2.5 14B Instruct' },
];

export function HarnessDetailCard({
  hooksSection,
  tabbedHooks,
}: {
  hooksSection?: ReactNode;
  tabbedHooks?: { count: number; content: ReactNode };
} = {}) {
  const [running, setRunning] = useState(true);
  const [activeTab, setActiveTab] = useState<'overview' | 'hooks'>(
    tabbedHooks ? 'hooks' : 'overview',
  );
  const [models, setModels] = useState<HarnessModelItem[]>(FIXTURE_MODELS);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [favIds, setFavIds] = useState<Set<string>>(new Set(['gemini-3-pro']));
  const [draggedModelId, setDraggedModelId] = useState<string | null>(null);

  const toggleHidden = (id: string) =>
    setHiddenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleFav = (id: string) =>
    setFavIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="max-w-2xl rounded-lg border border-[var(--border)] bg-[var(--side)] p-5 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="!m-0 text-base font-semibold text-[var(--text)]">Antigravity</h3>
        <Button variant="secondary" type="button">
          Remove connection
        </Button>
      </div>

      {tabbedHooks && (
        <div className="flex gap-1 border-b border-[var(--border)] pb-2 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              activeTab === 'overview'
                ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Overview &amp; Models
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('hooks')}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              activeTab === 'hooks'
                ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Hooks ({tabbedHooks.count})
          </button>
        </div>
      )}

      {(!tabbedHooks || activeTab === 'overview') && (
        <>
          <div className="harness-detail-section space-y-2 border-t border-[var(--border)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="!m-0 text-sm font-medium text-[var(--text)]">
                Sandbox {running ? 'Running' : 'Stopped'}
              </h4>
              <div className="harness-actions flex gap-2">
                <Button
                  variant="secondary"
                  type="button"
                  disabled={running}
                  onClick={() => setRunning(true)}
                >
                  Start
                </Button>
                <Button
                  variant="secondary"
                  type="button"
                  disabled={!running}
                  onClick={() => setRunning(false)}
                >
                  Stop
                </Button>
              </div>
            </div>
          </div>

          <div className="harness-detail-section border-t border-[var(--border)] pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h4 className="!m-0 text-sm font-medium text-[var(--text)]">Models</h4>
              <button type="button" className="harness-refresh !m-0 text-xs">
                Rerun discovery
              </button>
            </div>
            <div className="mt-2 divide-y divide-[var(--border)] overflow-hidden rounded-md border border-[var(--border)] bg-[var(--card)]">
              {models.map((model) => {
                const fav = favIds.has(model.id);
                const hidden = hiddenIds.has(model.id);
                return (
                  <div
                    key={model.id}
                    draggable
                    onDragStart={(e) => {
                      setDraggedModelId(model.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (!draggedModelId || draggedModelId === model.id) return;
                      setModels((cur) => {
                        const next = [...cur];
                        const fromIdx = next.findIndex((m) => m.id === draggedModelId);
                        const toIdx = next.findIndex((m) => m.id === model.id);
                        if (fromIdx === -1 || toIdx === -1) return cur;
                        const [moved] = next.splice(fromIdx, 1);
                        next.splice(toIdx, 0, moved);
                        return next;
                      });
                      setDraggedModelId(null);
                  }}
                  onDragEnd={() => setDraggedModelId(null)}
                  className={
                    'flex items-center gap-2.5 px-2.5 py-2 text-xs transition-colors hover:bg-[var(--side)] ' +
                    (draggedModelId === model.id ? 'opacity-50' : '')
                  }
                >
                  <GripVertical
                    size={14}
                    className="shrink-0 cursor-grab text-[var(--muted-foreground)] active:cursor-grabbing"
                  />
                  <div className={`min-w-0 flex-1 ${hidden ? 'opacity-45' : ''}`}>
                    <div
                      className={`truncate font-medium text-[var(--text)] ${hidden ? 'line-through' : ''}`}
                    >
                      {model.name}
                    </div>
                    {model.name !== model.id && (
                      <div className="truncate text-[11px] text-[var(--muted-foreground)]">
                        {model.id}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label={hidden ? 'Show model in picker' : 'Hide model from picker'}
                    title={hidden ? 'Show in model picker' : 'Hide from model picker'}
                    onClick={() => toggleHidden(model.id)}
                    className={
                      '!m-0 !border-0 !bg-transparent !p-1 inline-flex shrink-0 cursor-pointer items-center justify-center transition-colors ' +
                      (hidden
                        ? 'text-[var(--text)]'
                        : 'text-[var(--muted-foreground)] hover:text-[var(--text)]')
                    }
                  >
                    {hidden ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                  <button
                    type="button"
                    aria-label={fav ? 'Unfavorite model' : 'Favorite model'}
                    title={fav ? 'Remove from favorites' : 'Add to favorites'}
                    onClick={() => toggleFav(model.id)}
                    className={
                      '!m-0 !border-0 !bg-transparent !p-1 inline-flex shrink-0 cursor-pointer items-center justify-center transition-colors ' +
                      (fav
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--muted-foreground)] hover:text-[var(--text)]')
                    }
                  >
                    <Star size={14} fill={fav ? 'currentColor' : 'none'} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        </>
      )}

      {!tabbedHooks && hooksSection && (
        <div className="harness-detail-section border-t border-[var(--border)] pt-4">
          {hooksSection}
        </div>
      )}

      {tabbedHooks && activeTab === 'hooks' && <div>{tabbedHooks.content}</div>}
    </div>
  );
}

export function HarnessCardShowcase() {
  return (
    <div className="space-y-6">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-5">
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
          HarnessDetailCard
        </h1>
        <p className="text-xs text-[var(--muted)]">
          Harness settings detail panel from Settings → Harnesses (sandbox controls + draggable
          Models list with hide/favorite actions).
        </p>
      </header>
      <HarnessDetailCard />
    </div>
  );
}
