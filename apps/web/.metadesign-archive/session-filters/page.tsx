import { useState } from 'react';
import { SessionFiltersBar } from '../../../components/SessionFiltersBar';
import { ProposalShell } from '../../components/ProposalShell';
import {
  FILTER_AGENTS,
  FILTER_PRESETS,
  FILTER_PROJECTS,
  INITIAL_CRITERIA,
} from './fixtures';
import { SessionFiltersVariantA } from './variant-a';
import { SessionFiltersVariantB } from './variant-b';
import { SessionFiltersVariantC } from './variant-c';
import { SessionFiltersVariantD } from './variant-d';

export function SessionFiltersProposalPage() {
  const [activePresetId, setActivePresetId] = useState<string | null>('pre_1');
  const [criteria, setCriteria] = useState(INITIAL_CRITERIA);

  return (
    <ProposalShell
      title="SessionFiltersBar"
      sourcePath="src/components/SessionFiltersBar.tsx"
      whereUsed="Inside the left Sidebar (and ProjectView) directly above the Sessions list when filtering is toggled on."
      summary="Reduce vertical bloat and wrapping pill clutter inside the 240px sidebar."
      issues={[
        'Wrapping rounded pills + star/trash icons crowd the narrow 240px sidebar.',
        'Custom filter popover duplicates preset selection and adds multi-step save flows.',
        'Active filter state is hard to scan at a glance when multiple criteria are combined.',
      ]}
      before={
        <div className="w-60 rounded border border-[var(--border)] bg-[var(--side)] p-2">
          <SessionFiltersBar
            open
            presets={FILTER_PRESETS}
            activePresetId={activePresetId}
            activeCriteria={criteria}
            projects={FILTER_PROJECTS}
            agents={FILTER_AGENTS}
            onSelectPreset={(p) => {
              setActivePresetId(p?.id ?? null);
              setCriteria(p?.criteria ?? {});
            }}
            onApplyCustom={(next) => {
              setActivePresetId(null);
              setCriteria(next);
            }}
            onSavePreset={() => {}}
            onDeletePreset={() => {}}
            onToggleDefaultPreset={() => {}}
            onClear={() => {
              setActivePresetId(null);
              setCriteria({});
            }}
          />
        </div>
      }
      variants={[
        {
          id: 'd',
          label: 'Option D: Pill Rail + Add',
          preferred: true,
          note: 'Builds on Option A with a clearer bordered pill on the active preset and a right-pinned "+" button (presets scroll behind it) that opens the Edit Filter popover.',
          render: () => (
            <SessionFiltersVariantD
              presets={FILTER_PRESETS}
              projects={FILTER_PROJECTS}
              agents={FILTER_AGENTS}
            />
          ),
        },
        {
          id: 'a',
          label: 'Option A: Preset Rail',
          note: 'Replaces wrapped pill soup with a single-line horizontal tab rail that keeps vertical sidebar space intact.',
          render: () => <SessionFiltersVariantA presets={FILTER_PRESETS} />,
        },
        {
          id: 'b',
          label: 'Option B: Native Select',
          note: 'Uses a grouped native <select> for presets + projects with one quick checkbox for urgent approvals.',
          render: () => (
            <SessionFiltersVariantB presets={FILTER_PRESETS} projects={FILTER_PROJECTS} />
          ),
        },
        {
          id: 'c',
          label: 'Option C: Filter Tokens',
          note: 'Shows active criteria as removable monospace tokens (GitHub/Linear style) with zero popover chrome.',
          render: () => <SessionFiltersVariantC presets={FILTER_PRESETS} />,
        },
      ]}
    />
  );
}
