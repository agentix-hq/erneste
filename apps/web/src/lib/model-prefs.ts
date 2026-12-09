import { useEffect, useState } from 'react';

export interface ModelOption {
  id: string;
  name?: string;
}

export interface ModelPrefs {
  /** Ordered model IDs per harness */
  order: Record<string, string[]>;
  /** Favorited keys in `${harness}::${modelId}` format */
  favorites: string[];
  /** Hidden keys in `${harness}::${modelId}` format */
  hidden: string[];
}

const STORAGE_KEY = 'erneste:model-prefs:v1';
const EVENT_NAME = 'erneste:model-prefs-changed';

export function modelFavKey(harness: string, modelId: string): string {
  return `${harness}::${modelId}`;
}

export function loadModelPrefs(): ModelPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { order: {}, favorites: [], hidden: [] };
    const parsed = JSON.parse(raw) as Partial<ModelPrefs>;
    return {
      order: parsed.order && typeof parsed.order === 'object' ? parsed.order : {},
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites.filter((x): x is string => typeof x === 'string') : [],
      hidden: Array.isArray(parsed.hidden) ? parsed.hidden.filter((x): x is string => typeof x === 'string') : [],
    };
  } catch {
    return { order: {}, favorites: [], hidden: [] };
  }
}

export function saveModelPrefs(prefs: ModelPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    window.dispatchEvent(new Event(EVENT_NAME));
  } catch {
    // ignore storage errors
  }
}

export function isModelFavorite(prefs: ModelPrefs, harness: string, modelId: string): boolean {
  return prefs.favorites.includes(modelFavKey(harness, modelId));
}

export function toggleModelFavorite(harness: string, modelId: string): ModelPrefs {
  const prefs = loadModelPrefs();
  const key = modelFavKey(harness, modelId);
  const exists = prefs.favorites.includes(key);
  const next: ModelPrefs = {
    ...prefs,
    favorites: exists ? prefs.favorites.filter((k) => k !== key) : [...prefs.favorites, key],
  };
  saveModelPrefs(next);
  return next;
}

export function isModelHidden(prefs: ModelPrefs, harness: string, modelId: string): boolean {
  return prefs.hidden.includes(modelFavKey(harness, modelId));
}

export function toggleModelHidden(harness: string, modelId: string): ModelPrefs {
  const prefs = loadModelPrefs();
  const key = modelFavKey(harness, modelId);
  const exists = prefs.hidden.includes(key);
  const next: ModelPrefs = {
    ...prefs,
    hidden: exists ? prefs.hidden.filter((k) => k !== key) : [...prefs.hidden, key],
  };
  saveModelPrefs(next);
  return next;
}

export function setHarnessModelOrder(harness: string, orderedIds: string[]): ModelPrefs {
  const prefs = loadModelPrefs();
  const next: ModelPrefs = {
    ...prefs,
    order: { ...prefs.order, [harness]: orderedIds },
  };
  saveModelPrefs(next);
  return next;
}

export function normalizeModelOption(m: string | ModelOption): ModelOption {
  return typeof m === 'string' ? { id: m, name: m } : { id: m.id, name: m.name || m.id };
}

export function sortModelsForHarness(
  harness: string,
  models: Array<string | ModelOption>,
  prefs: ModelPrefs,
): ModelOption[] {
  const normalized = models.map(normalizeModelOption);
  const customOrder = prefs.order[harness] ?? [];
  const orderIndex = new Map<string, number>();
  customOrder.forEach((id, idx) => orderIndex.set(id, idx));

  return [...normalized].sort((a, b) => {
    const aFav = isModelFavorite(prefs, harness, a.id);
    const bFav = isModelFavorite(prefs, harness, b.id);
    if (aFav !== bFav) return aFav ? -1 : 1;
    const aIdx = orderIndex.has(a.id) ? orderIndex.get(a.id)! : Number.MAX_SAFE_INTEGER;
    const bIdx = orderIndex.has(b.id) ? orderIndex.get(b.id)! : Number.MAX_SAFE_INTEGER;
    if (aIdx !== bIdx) return aIdx - bIdx;
    return 0;
  });
}

export function useModelPrefs(): {
  prefs: ModelPrefs;
  toggleFavorite: (harness: string, modelId: string) => void;
  toggleHidden: (harness: string, modelId: string) => void;
  setOrder: (harness: string, orderedIds: string[]) => void;
} {
  const [prefs, setPrefs] = useState<ModelPrefs>(() => loadModelPrefs());

  useEffect(() => {
    const sync = () => setPrefs(loadModelPrefs());
    window.addEventListener(EVENT_NAME, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT_NAME, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return {
    prefs,
    toggleFavorite: (harness, modelId) => setPrefs(toggleModelFavorite(harness, modelId)),
    toggleHidden: (harness, modelId) => setPrefs(toggleModelHidden(harness, modelId)),
    setOrder: (harness, orderedIds) => setPrefs(setHarnessModelOrder(harness, orderedIds)),
  };
}
