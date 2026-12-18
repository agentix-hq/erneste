import { ProposalShell } from '../../components/ProposalShell';
import { MOCK_OUTPUTS } from './fixtures';
import { VoicePipelinesVariantA } from './variant-a';
import { VoicePipelinesVariantB } from './variant-b';

export function VoicePipelinesTtsCleanupProposalPage() {
  return (
    <ProposalShell
      title="Voice Pipelines & TTS Text Cleanup"
      sourcePath="src/components/VoiceSettings.tsx"
      whereUsed="Settings → Voice (alongside Voice Input, Voice Output, and Voice Playground)"
      summary="Introduce Voice Pipelines so users can chain an optional LLM text-cleanup pass—using either a Direct API provider or an ACP Harness with no tools—before handing text to a TTS output provider for natural spoken numbers, dates, currencies, and punctuation."
      issues={[
        'VoiceSettings currently sends raw extracted markdown text straight to TTS models, causing numbers, timestamps, currencies, and file paths to sound robotic.',
        'There is no place in Settings → Voice to configure an LLM preprocessing pass (Direct API or tool-free ACP) with an editable cleanup prompt.',
        'Users cannot preview how cleanup transforms a message before enabling it for Read Aloud.',
      ]}
      before={
        <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text)]">Voice output</h3>
            <span className="text-[11px] text-[var(--muted)]">Direct to TTS only</span>
          </div>
          <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--bg)]">
            {MOCK_OUTPUTS.map((o, idx) => (
              <div key={o.id} className="flex items-center justify-between px-3 py-2 text-xs">
                <span className="font-medium text-[var(--text)]">{o.name}</span>
                <span className="text-[11px] text-[var(--muted)]">
                  {idx === 0 ? 'Active · No text cleanup' : o.provider}
                </span>
              </div>
            ))}
          </div>
        </div>
      }
      variants={[
        {
          id: 'a',
          label: 'Option A: Voice Pipelines Section + Inline Editor',
          preferred: true,
          note: 'Matches VoiceSettings list/Switch conventions with an inline pipeline configurator supporting Direct API or ACP (no tools), editable system prompt, fail-open timeout, and live cleanup preview.',
          render: () => <VoicePipelinesVariantA />,
        },
        {
          id: 'b',
          label: 'Option B: Sub-Tabbed 2-Stage Pipeline Builder',
          note: 'Separates Voice Output and Voice Pipelines into sub-tabs with a 2-stage flow pill header (Cleanup → TTS Output).',
          render: () => <VoicePipelinesVariantB />,
        },
      ]}
    />
  );
}
