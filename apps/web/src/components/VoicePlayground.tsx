import { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, Play, Square, Trash2, Upload } from 'lucide-react';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';
import {
  isRemoteInputProvider,
  isRemoteOutputProvider,
  speechSupported,
  toWav,
  type SttCompareResult,
  type SttCompareTarget,
  type VoiceInputProvider,
  type VoiceOutputProvider,
} from '../lib/voice';

export type VoicePlaygroundProps = {
  inputProviders: VoiceInputProvider[];
  outputProviders?: VoiceOutputProvider[];
  voices: SpeechSynthesisVoice[];
  canConfigureStt?: boolean;
  initialResults?: SttCompareResult[];
  initialSelectedIds?: string[];
  initialTab?: 'stt' | 'tts';
  initialTtsProviderFilter?: string;
};

type TtsVoiceItem =
  | {
      id: string;
      kind: 'browser';
      providerFilterId: 'browser';
      providerName: string;
      label: string;
      detail: string;
      isRemote: boolean;
      voice: SpeechSynthesisVoice;
    }
  | {
      id: string;
      kind: 'server';
      providerFilterId: string;
      providerName: string;
      label: string;
      detail: string;
      isRemote: boolean;
      provider: Extract<VoiceOutputProvider, { provider: 'openai' | 'gemini' }>;
      voiceName: string;
    };

type AudioClip = {
  blob: Blob;
  label: string;
  sizeBytes: number;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function VoicePlayground({
  inputProviders,
  outputProviders = [],
  voices,
  canConfigureStt = true,
  initialResults = [],
  initialSelectedIds,
  initialTab,
  initialTtsProviderFilter = 'all',
}: VoicePlaygroundProps) {
  const defaultTab = initialTab ?? (canConfigureStt ? 'stt' : 'tts');
  const [tab, setTab] = useState<'stt' | 'tts'>(defaultTab);
  const userPickedTabRef = useRef(Boolean(initialTab));

  useEffect(() => {
    if (!canConfigureStt && tab === 'stt') {
      setTab('tts');
    } else if (canConfigureStt && !userPickedTabRef.current && tab === 'tts') {
      setTab('stt');
    }
  }, [canConfigureStt, tab]);

  const effectiveTab: 'stt' | 'tts' = !canConfigureStt ? 'tts' : tab;

  // Server-side STT providers only (openai + wyoming)
  const serverSttProviders = useMemo(
    () => inputProviders.filter((p) => p.provider === 'openai' || p.provider === 'wyoming'),
    [inputProviders],
  );

  // STT state
  const [selectedIds, setSelectedIds] = useState<string[]>(() => initialSelectedIds ?? []);
  const [modelOverrides, setModelOverrides] = useState<Record<string, string>>({});
  const [clip, setClip] = useState<AudioClip | null>(null);
  const [recording, setRecording] = useState(false);
  const [sttError, setSttError] = useState('');
  const [comparing, setComparing] = useState(false);
  const [results, setResults] = useState<SttCompareResult[]>(initialResults);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // TTS state
  const [sampleText, setSampleText] = useState(
    'The quick brown fox jumps over the lazy dog.',
  );
  const [ttsProviderFilter, setTtsProviderFilter] = useState<string>(initialTtsProviderFilter);
  const [ttsSearch, setTtsSearch] = useState('');
  const [selectedVoiceIds, setSelectedVoiceIds] = useState<string[]>([]);
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [ttsError, setTtsError] = useState('');
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);

  function cleanupTtsAudio() {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  }

  useEffect(() => {
    const onSpeechStart = () => {
      utteranceRef.current = null;
      cleanupTtsAudio();
      setPlayingVoiceId(null);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('erneste:speech-start', onSpeechStart);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('erneste:speech-start', onSpeechStart);
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.onstop = null;
          recorderRef.current.onerror = null;
          recorderRef.current.stop();
        } catch {}
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (utteranceRef.current && typeof speechSynthesis !== 'undefined') {
        speechSynthesis.cancel();
      }
      cleanupTtsAudio();
    };
  }, []);

  const selectedProviders = useMemo(
    () => serverSttProviders.filter((p) => selectedIds.includes(p.id)),
    [serverSttProviders, selectedIds],
  );

  const remoteSelectedProviders = useMemo(
    () => selectedProviders.filter((p) => isRemoteInputProvider(p)),
    [selectedProviders],
  );

  const serverTtsProviders = useMemo(
    () =>
      outputProviders.filter(
        (p): p is Extract<VoiceOutputProvider, { provider: 'openai' | 'gemini' }> =>
          p.provider === 'openai' || p.provider === 'gemini',
      ),
    [outputProviders],
  );

  const ttsItems = useMemo<TtsVoiceItem[]>(() => {
    const items: TtsVoiceItem[] = [];
    for (const provider of serverTtsProviders) {
      const configuredVoices =
        provider.provider === 'openai' && provider.voices && provider.voices.length > 0
          ? Array.from(new Set(provider.voices.map((v) => v.trim()).filter(Boolean)))
          : [provider.voice?.trim() || provider.model || 'default'];
      const isRemote = isRemoteOutputProvider(provider);
      for (const voiceName of configuredVoices) {
        items.push({
          id: `${provider.provider}:${provider.id}:${voiceName}`,
          kind: 'server',
          providerFilterId: provider.id,
          providerName: provider.name,
          label: voiceName,
          detail: `${provider.name} · ${provider.model}`,
          isRemote,
          provider,
          voiceName,
        });
      }
    }
    for (const voice of voices) {
      items.push({
        id: `browser:${voice.voiceURI}`,
        kind: 'browser',
        providerFilterId: 'browser',
        providerName: 'Browser',
        label: voice.name,
        detail: voice.lang,
        isRemote: voice.localService === false,
        voice,
      });
    }
    return items;
  }, [serverTtsProviders, voices]);

  const ttsProviderFilters = useMemo(() => {
    const filters: Array<{ id: string; label: string; count: number }> = [];
    if (ttsItems.length > 0) {
      filters.push({ id: 'all', label: 'All', count: ttsItems.length });
    }
    for (const provider of serverTtsProviders) {
      const count = ttsItems.filter((item) => item.providerFilterId === provider.id).length;
      filters.push({ id: provider.id, label: provider.name, count });
    }
    if (voices.length > 0 || outputProviders.some((p) => p.provider === 'browser')) {
      filters.push({ id: 'browser', label: 'Browser', count: voices.length });
    }
    return filters;
  }, [ttsItems, serverTtsProviders, voices.length, outputProviders]);

  const activeTtsFilter = ttsProviderFilters.some((f) => f.id === ttsProviderFilter)
    ? ttsProviderFilter
    : 'all';

  const filteredTtsItems = useMemo(() => {
    const byProvider =
      activeTtsFilter === 'all'
        ? ttsItems
        : ttsItems.filter((item) => item.providerFilterId === activeTtsFilter);
    const q = ttsSearch.trim().toLowerCase();
    if (!q) return byProvider;
    return byProvider.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.detail.toLowerCase().includes(q) ||
        item.providerName.toLowerCase().includes(q),
    );
  }, [ttsItems, activeTtsFilter, ttsSearch]);

  const selectedTtsItems = useMemo(
    () => ttsItems.filter((item) => selectedVoiceIds.includes(item.id)),
    [ttsItems, selectedVoiceIds],
  );

  const remoteTtsItems = useMemo(
    () => filteredTtsItems.filter((item) => item.isRemote),
    [filteredTtsItems],
  );

  const remoteSelectedTtsItems = useMemo(
    () => selectedTtsItems.filter((item) => item.isRemote),
    [selectedTtsItems],
  );

  function toggleProvider(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function toggleVoice(id: string) {
    setSelectedVoiceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function toggleRecording() {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      return;
    }
    setSttError('');
    if (
      typeof window === 'undefined' ||
      !window.isSecureContext ||
      typeof navigator.mediaDevices?.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined' ||
      typeof OfflineAudioContext === 'undefined'
    ) {
      setSttError('Microphone recording requires a supported browser and a secure connection.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onerror = () => {
        setSttError('Microphone recording failed.');
        setRecording(false);
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        recorderRef.current = null;
      };
      recorder.onstop = async () => {
        setRecording(false);
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        recorderRef.current = null;
        try {
          const raw = new Blob(chunks, { type: recorder.mimeType });
          const wav = await toWav(raw);
          setClip({ blob: wav, label: 'Recorded clip', sizeBytes: wav.size });
        } catch (err) {
          setSttError(
            err instanceof Error ? err.message : 'Failed to encode recording to WAV.',
          );
        }
      };
      recorder.start();
      setRecording(true);
    } catch (err) {
      setSttError(
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied.'
          : err instanceof Error
            ? err.message
            : 'Could not start recording.',
      );
    }
  }

  async function handleFileUpload(file: File | undefined) {
    if (!file) return;
    setSttError('');
    try {
      const wav = await toWav(file);
      setClip({ blob: wav, label: file.name, sizeBytes: wav.size });
    } catch (err) {
      setSttError(
        err instanceof Error ? err.message : 'Could not decode the uploaded audio file.',
      );
    }
  }

  async function runSttCompare() {
    if (!clip || selectedProviders.length === 0) return;
    setComparing(true);
    setSttError('');
    try {
      const targets: SttCompareTarget[] = selectedProviders.map((p) => {
        const override = modelOverrides[p.id]?.trim();
        return override ? { providerId: p.id, model: override } : { providerId: p.id };
      });
      const formData = new FormData();
      formData.append('file', clip.blob, 'clip.wav');
      formData.append('targets', JSON.stringify(targets));

      const response = await fetch('/api/voice/playground/stt-compare', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Erneste-Voice': '1' },
        body: formData,
      });
      const data = (await response.json()) as {
        results?: SttCompareResult[];
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || 'STT comparison failed.');
      }
      setResults(data.results ?? []);
    } catch (err) {
      setSttError(err instanceof Error ? err.message : 'STT comparison failed.');
    } finally {
      setComparing(false);
    }
  }

  function stopTts() {
    if (typeof speechSynthesis !== 'undefined') {
      speechSynthesis.cancel();
    }
    utteranceRef.current = null;
    cleanupTtsAudio();
    setPlayingVoiceId(null);
  }

  async function playTtsItem(item: TtsVoiceItem) {
    const text = sampleText.trim();
    if (!text) {
      setTtsError('Enter sample text to preview.');
      return;
    }
    setTtsError('');
    if (typeof speechSynthesis !== 'undefined') {
      speechSynthesis.cancel();
    }
    cleanupTtsAudio();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('erneste:speech-start'));
    }

    if (item.kind === 'browser') {
      if (!speechSupported) {
        setTtsError('Speech playback is unavailable in this browser.');
        return;
      }
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = item.voice;
      utterance.lang = item.voice.lang;
      utterance.onend = () => {
        if (utteranceRef.current === utterance) {
          utteranceRef.current = null;
          setPlayingVoiceId(null);
        }
      };
      utterance.onerror = () => {
        if (utteranceRef.current === utterance) {
          utteranceRef.current = null;
          setPlayingVoiceId(null);
          setTtsError(`Playback failed for ${item.label}.`);
        }
      };
      utteranceRef.current = utterance;
      setPlayingVoiceId(item.id);
      speechSynthesis.speak(utterance);
      return;
    }

    const controller = new AbortController();
    ttsAbortRef.current = controller;
    setPlayingVoiceId(item.id);
    try {
      const response = await fetch('/api/voice/speak', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'X-Erneste-Voice': '1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text,
          providerId: item.provider.id,
          voice: item.voiceName,
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const err = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Speech synthesis failed.');
      }
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        if (audioRef.current === audio) {
          cleanupTtsAudio();
          setPlayingVoiceId(null);
        }
      };
      audio.onerror = () => {
        if (audioRef.current === audio) {
          cleanupTtsAudio();
          setPlayingVoiceId(null);
          setTtsError(`Playback failed for ${item.label}.`);
        }
      };
      await audio.play();
    } catch (err) {
      if (!controller.signal.aborted) {
        cleanupTtsAudio();
        setPlayingVoiceId(null);
        setTtsError(err instanceof Error ? err.message : `Playback failed for ${item.label}.`);
      }
    }
  }

  return (
    <section className="space-y-3 border-t border-[var(--border)] pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3>Voice playground</h3>
          <p className="text-xs text-[var(--muted-foreground)]">
            Playground runs never change your active default voice settings.
          </p>
        </div>
        <div className="flex items-center gap-1" role="tablist" aria-label="Voice playground mode">
          {canConfigureStt && (
            <Button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'stt'}
              variant={effectiveTab === 'stt' ? 'default' : 'outline'}
              size="sm"
              onClick={() => {
                userPickedTabRef.current = true;
                setTab('stt');
              }}
            >
              STT Compare
            </Button>
          )}
          <Button
            type="button"
            role="tab"
            aria-selected={effectiveTab === 'tts'}
            variant={effectiveTab === 'tts' ? 'default' : 'outline'}
            size="sm"
            onClick={() => {
              userPickedTabRef.current = true;
              setTab('tts');
            }}
          >
            TTS Compare
          </Button>
        </div>
      </div>

      {effectiveTab === 'stt' && canConfigureStt && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={recording ? 'destructive' : 'outline'}
              size="sm"
              onClick={() => void toggleRecording()}
              disabled={comparing}
            >
              {recording ? <Square size={14} /> : <Mic size={14} />}
              {recording ? 'Stop recording' : 'Record clip'}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={comparing || recording}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={14} />
              Upload audio
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                void handleFileUpload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {clip && (
              <div className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                <span>
                  Ready: {clip.label} ({formatBytes(clip.sizeBytes)})
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setClip(null)}
                  aria-label="Clear audio clip"
                >
                  <Trash2 size={14} />
                  Clear
                </Button>
              </div>
            )}
          </div>

          {serverSttProviders.length === 0 ? (
            <p className="text-sm text-[var(--muted-foreground)]">
              Add an OpenAI-compatible or Wyoming voice input provider above to compare STT
              targets.
            </p>
          ) : (
            <div className="space-y-2">
              {serverSttProviders.map((provider) => {
                const checked = selectedIds.includes(provider.id);
                const remote = isRemoteInputProvider(provider);
                const defaultModel = provider.model ?? '';
                return (
                  <div
                    key={provider.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border)] p-2.5"
                  >
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleProvider(provider.id)}
                      />
                      <span>{provider.name}</span>
                      <Badge
                        className={
                          remote
                            ? 'border-amber-500/40 bg-amber-500/10 px-1.5 py-0 text-[10px] text-amber-400'
                            : 'border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[10px] text-emerald-400'
                        }
                      >
                        {remote ? 'Remote' : 'Local'}
                      </Badge>
                    </label>
                    {checked && (
                      <div className="flex items-center gap-2">
                        <label className="text-xs text-[var(--muted-foreground)]">
                          Model
                          <Input
                            className="ml-2 inline-block h-7 w-44 text-xs"
                            value={modelOverrides[provider.id] ?? defaultModel}
                            placeholder={defaultModel || 'Default model'}
                            onChange={(e) =>
                              setModelOverrides((prev) => ({
                                ...prev,
                                [provider.id]: e.target.value,
                              }))
                            }
                          />
                        </label>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {remoteSelectedProviders.length > 0 && (
            <div
              role="alert"
              className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
            >
              <strong>Remote Provider Notice:</strong> Audio will be sent to a remote host for{' '}
              {remoteSelectedProviders.map((p) => p.name).join(', ')}.
            </div>
          )}

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!clip || selectedProviders.length === 0 || comparing || recording}
              onClick={() => void runSttCompare()}
            >
              {comparing ? 'Comparing…' : 'Compare'}
            </Button>
            {sttError && (
              <p role="status" className="text-xs text-red-400">
                {sttError}
              </p>
            )}
          </div>

          {results.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {results.map((r, idx) => (
                <div
                  key={`${r.providerId}-${r.model ?? ''}-${idx}`}
                  className="space-y-1.5 rounded-md border border-[var(--border)] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-sm font-medium">{r.providerName}</span>
                      <Badge
                        className={
                          r.isRemote
                            ? 'shrink-0 border-amber-500/40 bg-amber-500/10 px-1.5 py-0 text-[10px] text-amber-400'
                            : 'shrink-0 border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[10px] text-emerald-400'
                        }
                      >
                        {r.isRemote ? 'Remote' : 'Local'}
                      </Badge>
                    </div>
                    <span className="shrink-0 text-xs text-[var(--muted-foreground)]">
                      {r.latencyMs} ms
                    </span>
                  </div>
                  {r.model && (
                    <div className="text-xs text-[var(--muted-foreground)]">Model: {r.model}</div>
                  )}
                  {r.error ? (
                    <p className="text-xs text-red-400">{r.error}</p>
                  ) : (
                    <p className="text-sm whitespace-pre-wrap">
                      {r.transcript || '(empty transcript)'}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {effectiveTab === 'tts' && (
        <div className="space-y-4">
          <label className="block space-y-1">
            <span className="text-xs text-[var(--muted-foreground)]">Sample text</span>
            <textarea
              className="w-full rounded-md border border-[var(--border)] bg-transparent p-2 text-sm"
              rows={3}
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
            />
          </label>

          {ttsProviderFilters.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Filter by output provider"
              >
                {ttsProviderFilters.map((filter) => {
                  const active = activeTtsFilter === filter.id;
                  return (
                    <button
                      key={filter.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTtsProviderFilter(filter.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent)]/15 font-medium text-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:border-[var(--muted-foreground)]/50 hover:text-[var(--text)]'
                      }`}
                    >
                      <span>{filter.label}</span>
                      <span className="text-[10px] opacity-75">{filter.count}</span>
                    </button>
                  );
                })}
              </div>
              {ttsItems.length > 6 && (
                <Input
                  type="search"
                  value={ttsSearch}
                  onChange={(e) => setTtsSearch(e.target.value)}
                  placeholder="Filter voices…"
                  aria-label="Filter voices"
                  className="h-7 w-44 text-xs"
                />
              )}
            </div>
          )}

          {(remoteSelectedTtsItems.length > 0 || remoteTtsItems.length > 0) && (
            <div
              role="alert"
              className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
            >
              <strong>Remote Provider Notice:</strong>{' '}
              {remoteSelectedTtsItems.length > 0
                ? `Sample text will be sent to a remote speech service for ${remoteSelectedTtsItems.map((v) => v.label).join(', ')}.`
                : 'Playing voices marked Remote will send sample text to a remote speech service.'}
            </div>
          )}

          {ttsError && (
            <p role="status" className="text-xs text-red-400">
              {ttsError}
            </p>
          )}

          {filteredTtsItems.length === 0 ? (
            <p className="text-sm text-[var(--muted-foreground)]">
              No speech synthesis voices available for this provider.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {filteredTtsItems.map((item) => {
                const isPlaying = playingVoiceId === item.id;
                const checked = selectedVoiceIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-[var(--border)] p-2.5"
                  >
                    <label className="flex min-w-0 items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleVoice(item.id)}
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate">{item.label}</span>
                          <Badge
                            className={
                              item.isRemote
                                ? 'shrink-0 border-amber-500/40 bg-amber-500/10 px-1.5 py-0 text-[10px] text-amber-400'
                                : 'shrink-0 border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[10px] text-emerald-400'
                            }
                          >
                            {item.isRemote ? 'Remote' : 'Local'}
                          </Badge>
                        </span>
                        <small className="block truncate text-xs text-[var(--muted-foreground)]">
                          {item.detail}
                        </small>
                      </span>
                    </label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => (isPlaying ? stopTts() : void playTtsItem(item))}
                      aria-label={isPlaying ? `Stop ${item.label}` : `Play ${item.label}`}
                    >
                      {isPlaying ? <Square size={14} /> : <Play size={14} />}
                      {isPlaying ? 'Stop' : 'Play'}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
