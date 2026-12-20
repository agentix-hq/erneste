import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  GEMINI_TTS_VOICES,
  speechSupported,
  useSpeech,
  voicePreference,
  voiceRequest,
  type SpeechOverride,
  type VoiceOutputProvider,
  type VoicePipeline,
  type VoiceStatus,
} from '../lib/voice';
import { MarkdownRenderer } from './MarkdownRenderer';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from './ui/dialog';
import { Input } from './ui/input';

function VoicePickerDialog({
  open,
  onOpenChange,
  outputProviders,
  pipelines,
  canConfigure,
  onSpeak,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  outputProviders: VoiceOutputProvider[];
  pipelines: VoicePipeline[];
  canConfigure: boolean;
  onSpeak: (override: SpeechOverride) => void;
}) {
  const [selectedProviderId, setSelectedProviderId] = useState('');
  const [selectedVoice, setSelectedVoice] = useState('');
  const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (speechSupported) {
      setBrowserVoices(speechSynthesis.getVoices());
    }
    const activePipeline = pipelines.find((p) => p.active);
    if (activePipeline) {
      setSelectedProviderId(`pipeline:${activePipeline.id}`);
      setSelectedVoice(activePipeline.voice ?? '');
      return;
    }
    const active = outputProviders.find((p) => p.active) ?? outputProviders[0];
    if (active) {
      setSelectedProviderId(active.id);
      if (active.provider === 'browser') {
        setSelectedVoice(active.voiceURI ?? localStorage.getItem(voicePreference) ?? '');
      } else if (active.provider === 'openai') {
        setSelectedVoice(active.voice ?? active.voices?.[0] ?? '');
      } else if (active.provider === 'gemini') {
        setSelectedVoice(active.voice ?? GEMINI_TTS_VOICES[0]);
      } else {
        setSelectedVoice(active.voice ?? '');
      }
    }
  }, [open, outputProviders, pipelines]);

  const selectedPipeline = selectedProviderId.startsWith('pipeline:')
    ? pipelines.find((p) => `pipeline:${p.id}` === selectedProviderId)
    : undefined;
  const selectedProvider = selectedPipeline
    ? outputProviders.find((p) => p.id === selectedPipeline.outputProviderId)
    : outputProviders.find((p) => p.id === selectedProviderId);

  function handleProviderChange(nextId: string) {
    setSelectedProviderId(nextId);
    if (nextId.startsWith('pipeline:')) {
      const pipe = pipelines.find((p) => `pipeline:${p.id}` === nextId);
      setSelectedVoice(pipe?.voice ?? '');
      return;
    }
    const next = outputProviders.find((p) => p.id === nextId);
    if (!next) return;
    if (next.provider === 'browser') {
      setSelectedVoice(next.voiceURI ?? localStorage.getItem(voicePreference) ?? '');
    } else if (next.provider === 'openai') {
      setSelectedVoice(next.voice ?? next.voices?.[0] ?? '');
    } else if (next.provider === 'gemini') {
      setSelectedVoice(next.voice ?? GEMINI_TTS_VOICES[0]);
    } else {
      setSelectedVoice(next.voice ?? '');
    }
  }

  function buildOverride(): SpeechOverride {
    if (selectedPipeline) {
      return {
        pipelineId: selectedPipeline.id,
        ...(selectedVoice.trim() ? { voice: selectedVoice.trim() } : {}),
      };
    }
    if (!selectedProvider) return {};
    if (selectedProvider.provider === 'browser') {
      return { providerId: selectedProvider.id, voiceURI: selectedVoice };
    }
    return {
      providerId: selectedProvider.id,
      ...(selectedVoice.trim() ? { voice: selectedVoice.trim() } : {}),
    };
  }

  async function saveAsDefaultAndSpeak() {
    if (!selectedProvider) return;
    if (!canConfigure) {
      onOpenChange(false);
      onSpeak(buildOverride());
      return;
    }
    setSaving(true);
    try {
      const current = await voiceRequest<VoiceStatus>('settings');
      const nextOutputs = (current.outputProviders ?? outputProviders).map((p) => {
        const isTarget = p.id === selectedProvider.id;
        if (!isTarget) return { ...p, active: false };
        if (p.provider === 'browser') {
          localStorage.setItem(voicePreference, selectedVoice);
          return { ...p, active: true, voiceURI: selectedVoice };
        }
        return {
          ...p,
          active: true,
          ...(selectedVoice.trim() ? { voice: selectedVoice.trim() } : {}),
        };
      });
      const nextPipelines = (current.pipelines ?? pipelines).map((p) => ({
        ...p,
        active: selectedPipeline ? p.id === selectedPipeline.id : false,
        ...(selectedPipeline && p.id === selectedPipeline.id && selectedVoice.trim()
          ? { voice: selectedVoice.trim() }
          : {}),
      }));
      await voiceRequest('settings', {
        method: 'PUT',
        body: JSON.stringify({
          providers: current.providers ?? [],
          outputProviders: nextOutputs,
          pipelines: nextPipelines,
        }),
      });
      window.dispatchEvent(new Event('erneste:voice-settings'));
    } catch {
      // Still play with the selected override even if saving default fails
    } finally {
      setSaving(false);
    }
    onOpenChange(false);
    onSpeak(buildOverride());
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogOverlay className="overlay nested-overlay" />
        <DialogContent className="modal nested-dialog space-y-3" aria-describedby={undefined}>
          <DialogTitle>Select voice provider &amp; voice</DialogTitle>
          {outputProviders.length === 0 ? (
            <p className="text-xs text-[var(--muted-foreground)]">
              No voice output providers configured. Add one in Settings → Voice.
            </p>
          ) : (
            <>
              <label className="block space-y-1">
                <span>Provider</span>
                <select
                  value={selectedProviderId}
                  onChange={(e) => handleProviderChange(e.target.value)}
                >
                  {pipelines.length > 0 && (
                    <optgroup label="Voice Pipelines">
                      {pipelines.map((p) => (
                        <option key={p.id} value={`pipeline:${p.id}`}>
                          {p.name}
                          {p.active ? ' (Default)' : ''}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Voice Output Providers">
                    {outputProviders.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.active && !pipelines.some((pipe) => pipe.active) ? ' (Default)' : ''}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>

              {selectedProvider?.provider === 'browser' && (
                <label className="block space-y-1">
                  <span>Browser voice</span>
                  <select
                    value={selectedVoice}
                    onChange={(e) => setSelectedVoice(e.target.value)}
                  >
                    <option value="">Automatic (local voices only)</option>
                    {browserVoices.map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {v.name} ({v.lang}){v.localService ? '' : ' · Remote'}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {selectedProvider?.provider === 'openai' && (
                <label className="block space-y-1">
                  <span>Voice</span>
                  {selectedProvider.voices && selectedProvider.voices.length > 0 ? (
                    <select
                      value={selectedVoice}
                      onChange={(e) => setSelectedVoice(e.target.value)}
                    >
                      {selectedProvider.voices.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      value={selectedVoice}
                      placeholder={selectedProvider.voice || 'default'}
                      onChange={(e) => setSelectedVoice(e.target.value)}
                    />
                  )}
                </label>
              )}

              {selectedProvider?.provider === 'gemini' && (
                <label className="block space-y-1">
                  <span>Voice</span>
                  <select
                    value={selectedVoice}
                    onChange={(e) => setSelectedVoice(e.target.value)}
                  >
                    {selectedProvider.voice &&
                      !(GEMINI_TTS_VOICES as readonly string[]).includes(selectedProvider.voice) && (
                        <option value={selectedProvider.voice}>{selectedProvider.voice}</option>
                      )}
                    {GEMINI_TTS_VOICES.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {selectedProvider?.provider === 'wyoming' && (
                <p className="text-xs text-[var(--muted-foreground)]">
                  Wyoming TTS playback is not yet supported in the browser.
                </p>
              )}
            </>
          )}
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            {selectedProvider && selectedProvider.provider !== 'wyoming' && (
              <>
                {canConfigure && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving}
                    onClick={() => void saveAsDefaultAndSpeak()}
                  >
                    {saving ? 'Saving…' : 'Set default & speak'}
                  </Button>
                )}
                <Button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    onOpenChange(false);
                    onSpeak(buildOverride());
                  }}
                >
                  Speak
                </Button>
              </>
            )}
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

export function useAssistantSpeech(text: string, complete: boolean) {
  const contentRef = useRef<HTMLDivElement>(null);
  const speech = useSpeech();
  const [pickerOpen, setPickerOpen] = useState(false);

  function extractReadableText(): string {
    const readable = contentRef.current?.cloneNode(true) as HTMLDivElement | undefined;
    if (!readable) return text.trim();
    readable.querySelectorAll('[data-code-block], button, input').forEach((node) => node.remove());
    readable.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, br, td, th').forEach((node) => node.after(' '));
    return (readable.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  function read(override?: SpeechOverride) {
    if (!complete) {
      speech.startStream(extractReadableText(), override);
      return;
    }
    speech.speak(extractReadableText(), override);
  }

  useEffect(() => {
    if (!speech.active) return;
    speech.updateStreamText(extractReadableText());
    if (complete) {
      speech.finishStream();
    }
  }, [text, complete, speech.active]);

  const hasServerOutput = speech.outputProviders.some((p) => p.provider === 'openai' || p.provider === 'gemini');
  const canSpeak =
    (speechSupported || hasServerOutput) &&
    (Boolean(text.trim()) || speech.active);

  const pickerModal = (
    <VoicePickerDialog
      open={pickerOpen}
      onOpenChange={setPickerOpen}
      outputProviders={speech.outputProviders}
      pipelines={speech.pipelines}
      canConfigure={speech.canConfigure}
      onSpeak={(override) => read(override)}
    />
  );

  return {
    contentRef,
    canSpeak,
    active: speech.active,
    error: speech.error,
    toggle: speech.active ? speech.stop : () => read(),
    openPicker: () => setPickerOpen(true),
    pickerModal,
  };
}

export function AssistantSpeech({ text, complete }: { text: string; complete: boolean }) {
  const { contentRef, canSpeak, active, error, toggle, openPicker, pickerModal } =
    useAssistantSpeech(text, complete);
  return (
    <>
      <div ref={contentRef}><MarkdownRenderer text={text} /></div>
      {canSpeak && (
        <button
          type="button"
          aria-label={active ? 'Stop reading' : 'Read aloud'}
          title={active ? 'Stop reading' : 'Read aloud (right-click to choose voice)'}
          className="mt-1 inline-flex items-center justify-center rounded p-1 text-[var(--muted)] hover:text-[var(--text)]"
          onClick={toggle}
          onContextMenu={(e) => {
            e.preventDefault();
            openPicker();
          }}
        >
          {active ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
      )}
      {error && <p role="status">{error}</p>}
      {pickerModal}
    </>
  );
}
