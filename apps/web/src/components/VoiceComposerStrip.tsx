import { useEffect, useRef, useState } from 'react';
import { Loader2, Pause, Trash2 } from 'lucide-react';

export type VoiceStripState = 'permission' | 'recording' | 'loading';

export interface VoiceComposerStripProps {
  state: VoiceStripState;
  onDiscard: () => void;
  onPauseAndTranscribe: () => void;
  /** Optional live microphone amplitude sampler (0..1). Falls back to a gentle simulated wave when null. */
  getAmplitude?: () => number | null;
}

const LIVE_SLOT_PX = 7;
const LIVE_BUFFER_COUNT = 80;

function fallbackSpeechHeight(step: number): number {
  const envelope = Math.sin(step * 0.45) * 0.5 + 0.5;
  const syllable = Math.abs(Math.sin(step * 1.35 + 0.4));
  return envelope < 0.18
    ? 0.08
    : Number((0.2 + syllable * envelope * 0.72).toFixed(2));
}

function formatDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function LiveWaveformCanvas({
  getAmplitude,
}: {
  getAmplitude?: () => number | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const amplitudeRef = useRef(getAmplitude);
  amplitudeRef.current = getAmplitude;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = 0;
    let lastTime = performance.now();
    let offsetPx = 0;
    let stepIndex = 0;
    const samples = Array.from({ length: LIVE_BUFFER_COUNT }, () => 0.08);
    const speedPxPerMs = 0.036;
    const barWidth = 2.5;
    const maxH = 22;

    const frame = (now: number) => {
      const dt = Math.min(50, now - lastTime);
      lastTime = now;
      offsetPx += dt * speedPxPerMs;

      if (offsetPx >= LIVE_SLOT_PX) {
        const shifts = Math.floor(offsetPx / LIVE_SLOT_PX);
        offsetPx -= shifts * LIVE_SLOT_PX;
        for (let i = 0; i < shifts; i++) {
          samples.shift();
          const live = amplitudeRef.current?.();
          const next =
            live !== null && live !== undefined
              ? live < 0.03
                ? 0.08
                : Math.min(1, 0.14 + Math.pow(live, 0.62) * 1.25)
              : fallbackSpeechHeight(stepIndex++);
          samples.push(next);
        }
      }

      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const muted =
        getComputedStyle(canvas).getPropertyValue('--muted').trim() || '#89867f';
      const centerY = height / 2;

      for (let i = 0; i < samples.length; i++) {
        const x = i * LIVE_SLOT_PX - offsetPx + LIVE_SLOT_PX / 2;
        if (x < -barWidth || x > width + barWidth) continue;

        const raw = samples[i];
        const isDot = raw <= 0.1;
        const barH = isDot ? 3 : Math.max(4, raw * maxH);

        const leftFade = Math.min(1, Math.max(0, x / 18));
        const rightFade = Math.min(1, Math.max(0, (width - x) / 14));
        const alpha = (isDot ? 0.35 : 0.58) * Math.min(leftFade, rightFade);

        ctx.globalAlpha = alpha;
        ctx.fillStyle = muted;
        ctx.beginPath();
        ctx.roundRect(
          x - barWidth / 2,
          centerY - barH / 2,
          barWidth,
          barH,
          barWidth / 2,
        );
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <div
      className="relative flex h-6 min-w-0 flex-1 items-center overflow-hidden"
      aria-label="Live audio waveform"
    >
      <canvas ref={canvasRef} className="block h-6 w-full" />
    </div>
  );
}

export function VoiceComposerStrip({
  state,
  onDiscard,
  onPauseAndTranscribe,
  getAmplitude,
}: VoiceComposerStripProps) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (state !== 'recording') return undefined;
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [state]);

  if (state === 'permission' || state === 'loading') {
    const label =
      state === 'permission' ? 'Requesting microphone…' : 'Transcribing…';
    return (
      <div
        className="mb-1 flex min-h-[44px] items-center gap-3 px-0.5 py-0.5"
        role="status"
        aria-live="polite"
      >
        <div className="flex shrink-0 items-center gap-2 pl-1.5 text-[var(--muted)]">
          <Loader2 size={15} className="animate-spin text-[var(--accent)]" />
          <span className="text-xs font-medium text-[var(--text)]">{label}</span>
          {state === 'loading' && (
            <span className="font-mono text-xs tabular-nums text-[var(--muted)]">
              {formatDuration(elapsedSec)}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mb-1 flex min-h-[44px] items-center gap-2.5 px-0.5 py-0.5">
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onDiscard}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--card)] hover:text-red-400"
          aria-label="Discard recording"
          title="Discard recording"
        >
          <Trash2 size={15} />
        </button>

        <div className="inline-flex items-center pl-1">
          <span className="font-mono text-xs tabular-nums text-[var(--text)]">
            {formatDuration(elapsedSec)}
          </span>
        </div>
      </div>

      <LiveWaveformCanvas getAmplitude={getAmplitude} />

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onPauseAndTranscribe}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-transparent text-[var(--text)] transition-colors hover:border-[var(--muted)] hover:bg-[var(--card)]"
          aria-label="Pause and transcribe to draft"
          title="Pause and transcribe to draft"
        >
          <Pause size={14} />
        </button>
      </div>
    </div>
  );
}
