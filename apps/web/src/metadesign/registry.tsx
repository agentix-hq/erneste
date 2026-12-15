import type { ComponentType } from 'react';
import { ApprovalCardShowcase } from './components/ApprovalCardShowcase';
import { ComposerPickerShowcase } from './components/ComposerPickerShowcase';
import { SessionFiltersBarShowcase } from './components/SessionFiltersBarShowcase';
import { NotificationsViewShowcase } from './components/NotificationsViewShowcase';
import { TaskCardShowcase } from './components/TaskCardShowcase';
import { VoiceComposerStripShowcase } from './components/VoiceComposerStripShowcase';
import { HarnessCardShowcase } from './components/HarnessCardShowcase';
import { ModelContextTierProposalPage } from './proposals/model-context-tier/page';

export interface MetadesignComponentEntry {
  slug: string;
  title: string;
  description: string;
  sourcePath: string;
  component: ComponentType;
}

export interface MetadesignProposalEntry {
  slug: string;
  title: string;
  description: string;
  targetComponent: string;
  variantCount: number;
  component: ComponentType;
}

export const componentShowcases: MetadesignComponentEntry[] = [
  {
    slug: 'approval-card',
    title: 'ApprovalCard',
    description: 'Fail-closed permission gate for ask-level MCP tool calls with split Allow button and countdown timer.',
    sourcePath: 'src/components/ApprovalCard.tsx',
    component: ApprovalCardShowcase,
  },
  {
    slug: 'composer-picker',
    title: 'ComposerPicker',
    description: 'Harness, model, thinking level, context tier, and router selector inside the chat composer.',
    sourcePath: 'src/components/ComposerPicker.tsx',
    component: ComposerPickerShowcase,
  },
  {
    slug: 'session-filters-bar',
    title: 'SessionFiltersBar',
    description: 'Centered scrollable preset pill rail with right-pinned + button opening the Edit Filter popover.',
    sourcePath: 'src/components/SessionFiltersBar.tsx',
    component: SessionFiltersBarShowcase,
  },
  {
    slug: 'notifications-view',
    title: 'NotificationsView',
    description: 'Triage-split inbox separating Requires action blockers from ambient Activity updates.',
    sourcePath: 'src/components/NotificationsView.tsx',
    component: NotificationsViewShowcase,
  },
  {
    slug: 'task-card',
    title: 'TaskCard',
    description: 'Single-column scheduled task overview with top-right icon actions, inline cadence/next run, and scrollable run history.',
    sourcePath: 'src/components/ScheduledTasksView.tsx',
    component: TaskCardShowcase,
  },
  {
    slug: 'voice-composer-strip',
    title: 'VoiceComposerStrip',
    description: 'Transparent inline voice-to-text waveform strip replacing the chat composer textarea during recording and transcription.',
    sourcePath: 'src/components/VoiceComposerStrip.tsx',
    component: VoiceComposerStripShowcase,
  },
  {
    slug: 'harness-detail-card',
    title: 'HarnessDetailCard',
    description: 'Settings → Harnesses detail panel with sandbox controls and draggable Models list.',
    sourcePath: 'src/components/SettingsModal.tsx',
    component: HarnessCardShowcase,
  },
];

export const activeProposals: MetadesignProposalEntry[] = [
  {
    slug: 'model-context-tier',
    title: 'Model & Harness Context Tier',
    description:
      'Per-harness default and per-model preferred Context Tier in Settings → Harnesses → Models, removing Context Tier from Agent Profiles.',
    targetComponent: 'SettingsModal · AgentProfileModal',
    variantCount: 2,
    component: ModelContextTierProposalPage,
  },
];
