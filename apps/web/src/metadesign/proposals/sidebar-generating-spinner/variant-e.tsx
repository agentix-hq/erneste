import { useEffect, useState } from 'react';
import { MonochromeStatusIndicator, SidebarSessionsFrame } from './shared';

const BRAILLE_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] as const;

function BrailleSpinner() {
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setFrame((prev) => (prev + 1) % BRAILLE_FRAMES.length);
    }, 85);
    return () => window.clearInterval(id);
  }, []);

  return (
    <span
      aria-hidden="true"
      className="font-mono text-[13px] font-semibold leading-none"
    >
      {BRAILLE_FRAMES[frame]}
    </span>
  );
}

export function SidebarSpinnerVariantE() {
  return (
    <SidebarSessionsFrame
      renderIndicator={(status) => (
        <MonochromeStatusIndicator status={status} spinner={<BrailleSpinner />} />
      )}
    />
  );
}
