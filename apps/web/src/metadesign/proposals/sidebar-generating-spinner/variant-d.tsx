import { MonochromeStatusIndicator, SidebarSessionsFrame } from './shared';

const SPOKES = Array.from({ length: 8 }, (_, i) => ({
  angle: i * 45,
  opacity: Number((0.18 + ((i + 1) / 8) * 0.82).toFixed(2)),
}));

function TickWheelSpinner() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      className="size-3.5 animate-spin"
      style={{
        animationDuration: '800ms',
        animationTimingFunction: 'steps(8, end)',
      }}
      aria-hidden="true"
    >
      {SPOKES.map((spoke) => (
        <line
          key={spoke.angle}
          x1="8"
          y1="2.2"
          x2="8"
          y2="4.9"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity={spoke.opacity}
          transform={`rotate(${spoke.angle} 8 8)`}
        />
      ))}
    </svg>
  );
}

export function SidebarSpinnerVariantD() {
  return (
    <SidebarSessionsFrame
      renderIndicator={(status) => (
        <MonochromeStatusIndicator status={status} spinner={<TickWheelSpinner />} />
      )}
    />
  );
}
