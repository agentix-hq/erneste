import { MonochromeStatusIndicator, SidebarSessionsFrame } from './shared';

function OrbitingDotsSpinner() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      className="size-3.5 animate-spin"
      style={{ animationDuration: '1100ms' }}
      aria-hidden="true"
    >
      <circle cx="8" cy="2.6" r="1.65" fill="currentColor" opacity="1" />
      <circle cx="12.7" cy="10.7" r="1.4" fill="currentColor" opacity="0.65" />
      <circle cx="3.3" cy="10.7" r="1.15" fill="currentColor" opacity="0.35" />
    </svg>
  );
}

export function SidebarSpinnerVariantC() {
  return (
    <SidebarSessionsFrame
      renderIndicator={(status) => (
        <MonochromeStatusIndicator status={status} spinner={<OrbitingDotsSpinner />} />
      )}
    />
  );
}
