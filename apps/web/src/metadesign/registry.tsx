import type { ComponentType } from 'react';
import { ApprovalCardShowcase } from './components/ApprovalCardShowcase';
import { AssistantMessageShowcase } from './components/AssistantMessageShowcase';
import { ChatInputBarShowcase } from './components/ChatInputBarShowcase';
import { ComposerPickerShowcase } from './components/ComposerPickerShowcase';
import { HatIconPickerShowcase } from './components/HatIconPickerShowcase';
import { SessionFiltersBarShowcase } from './components/SessionFiltersBarShowcase';
import { NotificationsViewShowcase } from './components/NotificationsViewShowcase';
import { TaskCardShowcase } from './components/TaskCardShowcase';
import { VoiceComposerStripShowcase } from './components/VoiceComposerStripShowcase';
import { HarnessCardShowcase } from './components/HarnessCardShowcase';
import { SidebarShowcase } from './components/SidebarShowcase';
import { EditedFilesGridProposalPage } from './proposals/edited-files-grid/page';
import { EditedFilesCardsProposalPage } from './proposals/edited-files-cards/page';
import { ModelContextTierProposalPage } from './proposals/model-context-tier/page';
import { WorkspaceFileTabProposalPage } from './proposals/workspace-file-tab/page';
import { AgentToolUxMakeoverProposalPage } from './proposals/agent-tool-ux-makeover/page';
import { ToolPolicyContextTierProposalPage } from './proposals/tool-policy-context-tier/page';
import { HarnessLifecycleHooksProposalPage } from './proposals/harness-lifecycle-hooks/page';
import { NewSessionPreviousSessionsGridProposalPage } from './proposals/new-session-previous-sessions-grid/page';
import { SidebarGeneratingSpinnerProposalPage } from './proposals/sidebar-generating-spinner/page';
import { ErnesteMetaToolProviderProposalPage } from './proposals/erneste-meta-tool-provider/page';
import { SidebarRevampProposalPage } from './proposals/sidebar-revamp/page';
import { VoicePipelinesProposalPage } from './proposals/voice-pipelines/page';
import VoiceResourcesUnslopProposalPage from './proposals/voice-resources-unslop/page';
import DispatchPipelinesUnslopProposalPage from './proposals/dispatch-pipelines-unslop/page';
import { BuiltinServerBrowserProposalPage } from './proposals/builtin-server-browser/page';
import { DirectIntegrationsProposalPage } from './proposals/direct-integrations-and-draft-proposals/page';
import { GenerativeUiAndViewsProposalPage } from './proposals/generative-ui-and-views/page';
import { EmbeddedOfficeSuiteProposalPage } from './proposals/embedded-office-suite/page';
import { IntegratedTerminalsProposalPage } from './proposals/integrated-terminals-and-sandboxes/page';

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
    slug: 'assistant-message',
    title: 'AssistantMessage',
    description: 'Agent message block used in session view with HatIcon header, WorkProcessBlock, AssistantSpeech, and message actions.',
    sourcePath: 'src/components/AssistantMessage.tsx',
    component: AssistantMessageShowcase,
  },
  {
    slug: 'approval-card',
    title: 'ApprovalCard',
    description: 'Fail-closed permission gate for ask-level MCP tool calls with split Allow button and countdown timer.',
    sourcePath: 'src/components/ApprovalCard.tsx',
    component: ApprovalCardShowcase,
  },
  {
    slug: 'chat-input-bar',
    title: 'ChatInputBar (Composer)',
    description: 'Full session message composer with textarea, attachments, model picker, voice input, and send action.',
    sourcePath: 'src/components/ChatWorkspace.tsx',
    component: ChatInputBarShowcase,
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
    slug: 'icon-picker-popover',
    title: 'IconPickerPopover',
    description: 'Color and searchable Lucide icon picker popover used for agent Hat icons in AgentProfileModal.',
    sourcePath: 'src/components/AgentProfileModal.tsx',
    component: HatIconPickerShowcase,
  },
  {
    slug: 'harness-detail-card',
    title: 'HarnessDetailCard',
    description: 'Settings → Harnesses detail panel with sandbox controls and draggable Models list.',
    sourcePath: 'src/components/SettingsModal.tsx',
    component: HarnessCardShowcase,
  },
  {
    slug: 'sidebar',
    title: 'Sidebar',
    description: 'Workspace navigation sidebar with pinned agents, projects, recent sessions with status markers, and utility controls.',
    sourcePath: 'src/components/Sidebar.tsx',
    component: SidebarShowcase,
  },
];

export const activeProposals: MetadesignProposalEntry[] = [
  {
    slug: 'builtin-server-browser',
    title: 'Built-in Server Browser',
    description:
      'Right-panel live Chromium streaming (CDP/noVNC) with persistent named profiles, tab ownership, and explicit Take Over / Hand Back human handoff.',
    targetComponent: 'src/components/BrowserPanel.tsx',
    variantCount: 2,
    component: BuiltinServerBrowserProposalPage,
  },
  {
    slug: 'direct-integrations-and-draft-proposals',
    title: 'Direct Integrations, Draft Proposals & View Templates',
    description:
      'Hybrid T3-style @ mention picker, Related Files tab beside Edited Files, right-sidebar structured Draft Proposals, and reusable GenUI View Templates.',
    targetComponent: 'DraftProposalPanel.tsx · RelatedFilesBar.tsx',
    variantCount: 2,
    component: DirectIntegrationsProposalPage,
  },
  {
    slug: 'generative-ui-and-views',
    title: 'Generative UI, Personal Views & Snapshot Publishing',
    description:
      'Declarative in-chat visualizations (OpenUI Lang pilot), server-side Code Mode personal Views with per-View permissions, and frozen-snapshot publishing.',
    targetComponent: 'VisualRenderer.tsx · ViewsPanel.tsx',
    variantCount: 2,
    component: GenerativeUiAndViewsProposalPage,
  },
  {
    slug: 'embedded-office-suite',
    title: 'Embedded Office Suite (Docs, Sheets, Slides)',
    description:
      'Modular web-native Docs (.edoc.json), Sheets (.esheet.json), and Slides (.eslides.json) in the right panel with live in-place agent editing and version revert.',
    targetComponent: 'src/components/OfficePanel.tsx',
    variantCount: 2,
    component: EmbeddedOfficeSuiteProposalPage,
  },
  {
    slug: 'integrated-terminals-and-sandboxes',
    title: 'Integrated Terminals & Execution Sandboxes',
    description:
      'Right-panel Open Terminal UX with ApprovalManager gating and Settings → Terminal Sandboxes for Docker, Bare-Metal, and scoped remote VM/SSH targets.',
    targetComponent: 'TerminalPanel.tsx · TerminalSandboxesSettings.tsx',
    variantCount: 2,
    component: IntegratedTerminalsProposalPage,
  },
  {
    slug: 'dispatch-pipelines-unslop',
    title: 'Dispatch → Pipelines Unslop',
    description:
      'Replace the heavy 2-column card and zoomable node graph in Settings → Dispatch → Pipelines with a flat, native Settings layout.',
    targetComponent: 'VoicePipelinesTab · SettingsModal',
    variantCount: 3,
    component: DispatchPipelinesUnslopProposalPage,
  },
  {
    slug: 'voice-resources-unslop',
    title: 'Voice Resources Unslop (Wake Words & Satellites)',
    description:
      'Before/After unslop of Wake words and Satellites sections inside Settings → Sessions → Voice: removes duplicate headings, stacked pills, and nested cards.',
    targetComponent: 'VoiceSettings · VoicePipelinesTab',
    variantCount: 3,
    component: VoiceResourcesUnslopProposalPage,
  },
  {
    slug: 'voice-pipelines',
    title: 'Voice Pipelines & Settings Tabs',
    description:
      'Two-column 1fr/2fr master-detail layout under Settings → Voice Pipelines tab: pipeline list on the left, interactive dot-grid graph with curved edges and clean nodes on top right, and selected step form directly below.',
    targetComponent: 'VoiceSettings.tsx · VoicePipelinesTab.tsx',
    variantCount: 1,
    component: VoicePipelinesProposalPage,
  },
  {
    slug: 'sidebar-revamp',
    title: 'Sidebar Revamp & Preset Badges',
    description:
      'Moves Projects to the top with persistent scoping across Bots, Agents, and Sessions, plus always-visible user filter preset badges below each section.',
    targetComponent: 'Sidebar · SessionFiltersBar',
    variantCount: 1,
    component: SidebarRevampProposalPage,
  },
  {
    slug: 'erneste-meta-tool-provider',
    title: 'Erneste-Meta inside Tool Provider Display',
    description:
      'Moves standalone Erneste-Meta capabilities into the unified Tool Provider list inside ToolPolicyEditor and migrates legacy agent tools/rules into a Default Tool Policy.',
    targetComponent: 'src/components/ToolPolicyEditor.tsx',
    variantCount: 1,
    component: ErnesteMetaToolProviderProposalPage,
  },
];

export const archivedProposals: MetadesignProposalEntry[] = [
  {
    slug: 'edited-files-cards',
    title: 'Edited Files Cards (Codex-style)',
    description:
      'Codex-style small card variants for EditedFilesGrid below assistant messages. Finalized as Option C (Compact Expandable) with View diff / View diffs button.',
    targetComponent: 'src/components/EditedFilesGrid.tsx',
    variantCount: 3,
    component: EditedFilesCardsProposalPage,
  },
  {
    slug: 'sidebar-generating-spinner',
    title: 'Sidebar Generating Spinner',
    description:
      'Replace the blinking/pulsing status dot on generating sidebar threads with a spinner animation (5 selectable spinner styles).',
    targetComponent: 'Sidebar · Marker',
    variantCount: 5,
    component: SidebarGeneratingSpinnerProposalPage,
  },
  {
    slug: 'new-session-previous-sessions-grid',
    title: 'New Session: Previous Sessions Grid',
    description:
      'Show previous sessions for the currently selected agent in a grid directly under the chat input bar on the New Session tab.',
    targetComponent: 'ChatWorkspace · New Session',
    variantCount: 4,
    component: NewSessionPreviousSessionsGridProposalPage,
  },
  {
    slug: 'harness-lifecycle-hooks',
    title: 'Harness Lifecycle Hooks & Model Preloading',
    description:
      'Per-harness lifecycle hooks (on_connect, on_stop, on_model_select) for non-blocking model preload/unload and templated HTTP webhooks.',
    targetComponent: 'SettingsModal · HarnessHooksPanel',
    variantCount: 2,
    component: HarnessLifecycleHooksProposalPage,
  },
  {
    slug: 'tool-policy-context-tier',
    title: 'Tool Policy Default Context Tier',
    description:
      'Move default Context Tier into Tool Policy above Default Permission, remove session override from ComposerPicker, and add per-agent Model & Tool Policy overrides in RouterModal.',
    targetComponent: 'ToolPolicyEditor · RouterModal',
    variantCount: 3,
    component: ToolPolicyContextTierProposalPage,
  },
  {
    slug: 'agent-tool-ux-makeover',
    title: 'Agent Tool UX Makeover',
    description:
      'Named, forkable per-agent Tool Policies with collapsible provider sections, fallback + per-tool overrides, Composer switcher, and provider icons.',
    targetComponent: 'AgentProfileModal · ChatInputBar · SettingsModal · IconPickerPopover',
    variantCount: 7,
    component: AgentToolUxMakeoverProposalPage,
  },
  {
    slug: 'edited-files-grid',
    title: 'EditedFilesGrid',
    description:
      'Edited files grid rendered below assistant responses showing created/edited/deleted badges and +N/-M line deltas.',
    targetComponent: 'src/components/EditedFilesGrid.tsx',
    variantCount: 3,
    component: EditedFilesGridProposalPage,
  },
  {
    slug: 'workspace-file-tab',
    title: 'WorkspaceFilePanel',
    description:
      'Right-sidebar tabbed file viewer with top Version select for Current file and compact thread-wide diff history.',
    targetComponent: 'src/components/WorkspaceFilePanel.tsx',
    variantCount: 3,
    component: WorkspaceFileTabProposalPage,
  },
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
