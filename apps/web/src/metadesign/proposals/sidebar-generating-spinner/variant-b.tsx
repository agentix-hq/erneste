import { useId } from 'react';
import { MonochromeStatusIndicator, SidebarSessionsFrame } from './shared';

function CometTailSpinner() {
  const gradId = useId();
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      className="size-3.5 animate-spin"
      style={{ animationDuration: '900ms' }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="8" y1="2" x2="14" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="currentColor" stopOpacity="1" />
          <stop offset="65%" stopColor="currentColor" stopOpacity="0.35" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle
        cx="8"
        cy="8"
        r="5.5"
        stroke={`url(#${gradId})`}
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="24 12"
      />
      <circle cx="8" cy="2.5" r="1.25" fill="currentColor" />
    </svg>
  );
}

export function SidebarSpinnerVariantB() {
  return (
    <SidebarSessionsFrame
      renderIndicator={(status) => (
        <MonochromeStatusIndicator status={status} spinner={<CometTailSpinner />} />
      )}
    />
  );
}
