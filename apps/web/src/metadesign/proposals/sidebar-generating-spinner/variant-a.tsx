import { MonochromeStatusIndicator, SidebarSessionsFrame } from './shared';

function ArcRingSpinner() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      className="size-3.5 animate-spin"
      style={{ animationDuration: '800ms' }}
      aria-hidden="true"
    >
      <circle
        cx="8"
        cy="8"
        r="5.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeOpacity="0.2"
      />
      <path
        d="M13.5 8a5.5 5.5 0 1 1-5.5-5.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function SidebarSpinnerVariantA() {
  return (
    <SidebarSessionsFrame
      renderIndicator={(status) => (
        <MonochromeStatusIndicator status={status} spinner={<ArcRingSpinner />} />
      )}
    />
  );
}
