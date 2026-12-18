import { Marker, type MarkerStatus } from '../../../components/ui/marker';
import { ProposalShell } from '../../components/ProposalShell';
import { statusTitle } from './fixtures';
import { SidebarSessionsFrame } from './shared';
import { SidebarSpinnerVariantA } from './variant-a';
import { SidebarSpinnerVariantB } from './variant-b';
import { SidebarSpinnerVariantC } from './variant-c';
import { SidebarSpinnerVariantD } from './variant-d';
import { SidebarSpinnerVariantE } from './variant-e';

export function SidebarGeneratingSpinnerProposalPage() {
  return (
    <ProposalShell
      title="Sidebar Generating Spinner"
      sourcePath="src/components/Sidebar.tsx · src/components/ui/marker.tsx"
      whereUsed="Recent sessions rows in the left sidebar (and the collapsed Recent sessions popover) whenever a thread is streaming or waiting."
      summary="Replace the color-coded blinking/static status dots with monochrome, shape-distinct status icons: a spinner while generating, a notification bell when waiting on tool approval, an alert icon on failure, and a checkmark when done. Compare five spinner styles below."
      issues={[
        'Color-only dots (green, amber, red) create visual noise in the sidebar and are harder to scan or distinguish for color-vision accessibility.',
        'Slow opacity pulsing (animate-pulse) feels ambiguous—it can be mistaken for a static dot until you stare at it.',
        'Waiting on tool approval, failed runs, and completed threads deserve unmistakable semantic icons (bell, alert, check) in a unified monochrome tone.',
      ]}
      before={
        <SidebarSessionsFrame
          renderIndicator={(status: MarkerStatus) => (
            <Marker compact status={status} title={statusTitle(status)} />
          )}
        />
      }
      variants={[
        {
          id: 'a',
          label: 'Option A: Arc Ring',
          preferred: true,
          note: 'Minimal 270° SVG arc on a subtle 20% opacity track. Clean, geometric, and instantly readable at 14px without visual noise.',
          render: () => <SidebarSpinnerVariantA />,
        },
        {
          id: 'b',
          label: 'Option B: Comet Tail',
          note: 'Gradient-tapered ring with a crisp leading dot. Smooth, fluid motion that feels modern and polished next to thread titles.',
          render: () => <SidebarSpinnerVariantB />,
        },
        {
          id: 'c',
          label: 'Option C: Orbiting Dots',
          note: 'Three-dot orbital cluster with stepped opacity and size. Bridges the existing dot language into active motion with a softer silhouette.',
          render: () => <SidebarSpinnerVariantC />,
        },
        {
          id: 'd',
          label: 'Option D: Tick Wheel',
          note: '8-spoke stepped radial activity wheel (macOS/iOS style). High contrast and unmistakable even in peripheral vision.',
          render: () => <SidebarSpinnerVariantD />,
        },
        {
          id: 'e',
          label: 'Option E: Braille Pulse',
          note: 'Monospace CLI Braille spinner (⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏). Lean, low-chrome, and fits Erneste’s coding-agent / terminal heritage.',
          render: () => <SidebarSpinnerVariantE />,
        },
      ]}
    />
  );
}
