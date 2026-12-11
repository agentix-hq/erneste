import { useEffect, useState } from 'react';
import { MoreHorizontal, Plus } from 'lucide-react';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from './ui/dialog';
import { Input } from './ui/input';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from './ui/popover';
import { Switch } from './ui/switch';
import { VoicePlayground } from './VoicePlayground';
import {
  speechSupported,
  useDictation,
  useSpeech,
  voicePreference,
  voiceRequest,
  type VoiceInputProvider,
  type VoiceOutputProvider,
  type VoiceStatus,
} from '../lib/voice';

function makeId(prefix: string) {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? `${prefix}-${crypto.randomUUID().slice(0, 8)}`
    : `${prefix}-${Date.now().toString(36)}`;
}

function providerTypeLabel(kind: 'wyoming' | 'openai' | 'browser') {
  if (kind === 'wyoming') return 'Wyoming';
  if (kind === 'openai') return 'OpenAI-compatible';
  return 'Browser';
}

export function VoiceSettings() {
  const [status, setStatus] = useState<VoiceStatus>();
  const [inputProviders, setInputProviders] = useState<VoiceInputProvider[]>([]);
  const [outputProviders, setOutputProviders] = useState<VoiceOutputProvider[]>([]);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  const [testText, setTestText] = useState('');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [testingInputProvider, setTestingInputProvider] = useState<VoiceInputProvider | null>(null);
  const [previewingOutputProvider, setPreviewingOutputProvider] = useState<VoiceOutputProvider | null>(null);
  const [previewText, setPreviewText] = useState('This is a preview of your Erneste voice.');

  // Input provider dialog state
  const [inputDialogOpen, setInputDialogOpen] = useState(false);
  const [editingInputId, setEditingInputId] = useState<string | null>(null);
  const [inputName, setInputName] = useState('');
  const [inputType, setInputType] = useState<'wyoming' | 'openai' | 'browser'>('wyoming');
  const [inputLang, setInputLang] = useState('');
  const [inputHost, setInputHost] = useState('');
  const [inputPort, setInputPort] = useState('10300');
  const [inputModel, setInputModel] = useState('');
  const [inputBaseUrl, setInputBaseUrl] = useState('');
  const [inputApiKey, setInputApiKey] = useState('');
  const [inputHasKey, setInputHasKey] = useState(false);
  const [inputClearKey, setInputClearKey] = useState(false);
  const [inputTestNotice, setInputTestNotice] = useState('');
  const [inputTesting, setInputTesting] = useState(false);

  // Output provider dialog state
  const [outputDialogOpen, setOutputDialogOpen] = useState(false);
  const [editingOutputId, setEditingOutputId] = useState<string | null>(null);
  const [outputName, setOutputName] = useState('');
  const [outputType, setOutputType] = useState<'browser' | 'wyoming' | 'openai'>('browser');
  const [outputVoiceUri, setOutputVoiceUri] = useState('');
  const [outputHost, setOutputHost] = useState('');
  const [outputPort, setOutputPort] = useState('10200');
  const [outputBaseUrl, setOutputBaseUrl] = useState('');
  const [outputModel, setOutputModel] = useState('');
  const [outputVoice, setOutputVoice] = useState('');
  const [outputApiKey, setOutputApiKey] = useState('');
  const [outputHasKey, setOutputHasKey] = useState(false);
  const [outputClearKey, setOutputClearKey] = useState(false);

  const dictation = useDictation(setTestText, 10);
  const speech = useSpeech();

  function syncBrowserVoicePreference(outputs: VoiceOutputProvider[]) {
    const active = outputs.find((p) => p.active);
    if (active?.provider === 'browser') {
      localStorage.setItem(voicePreference, active.voiceURI ?? '');
    }
  }

  async function load() {
    const result = await voiceRequest<VoiceStatus>('settings');
    setStatus(result);
    setInputProviders(result.providers ?? []);
    const outputs = result.outputProviders ?? [];
    setOutputProviders(outputs);
    syncBrowserVoicePreference(outputs);
  }

  useEffect(() => {
    void load().catch((error) => setNotice(error.message));
  }, []);

  useEffect(() => {
    if (!speechSupported) return;
    const refresh = () => setVoices(speechSynthesis.getVoices());
    refresh();
    speechSynthesis.addEventListener('voiceschanged', refresh);
    return () => speechSynthesis.removeEventListener('voiceschanged', refresh);
  }, []);

  async function persist(
    nextInputs: VoiceInputProvider[],
    nextOutputs: VoiceOutputProvider[],
    successMessage?: string,
  ) {
    setWorking(true);
    setNotice('');
    try {
      await voiceRequest('settings', {
        method: 'PUT',
        body: JSON.stringify({ providers: nextInputs, outputProviders: nextOutputs }),
      });
      window.dispatchEvent(new Event('erneste:voice-settings'));
      await load();
      if (successMessage) setNotice(successMessage);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Voice request failed.');
    } finally {
      setWorking(false);
    }
  }

  async function testInputProvider(provider: VoiceInputProvider) {
    if (provider.provider === 'browser') {
      const supported =
        typeof window !== 'undefined' &&
        ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);
      setNotice(
        supported
          ? `${provider.name}: Web Speech API is supported in this browser.`
          : `${provider.name}: Web Speech API is not supported in this browser.`,
      );
      return;
    }
    setWorking(true);
    setNotice('');
    try {
      const result = await voiceRequest<{ models?: string[] }>('test', {
        method: 'POST',
        body: JSON.stringify({ providerId: provider.id }),
      });
      if (result.models) {
        const list = result.models.length > 0 ? ` (${result.models.join(', ')})` : '';
        setNotice(`${provider.name}: Wyoming responded to model discovery${list}.`);
      } else {
        setNotice(`${provider.name}: accepted a silent test clip.`);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Voice test failed.');
    } finally {
      setWorking(false);
    }
  }

  function openAddInput() {
    setEditingInputId(null);
    setInputName('');
    setInputType('wyoming');
    setInputLang('');
    setInputHost('');
    setInputPort('10300');
    setInputModel('');
    setInputBaseUrl('');
    setInputApiKey('');
    setInputHasKey(false);
    setInputClearKey(false);
    setInputTestNotice('');
    setInputDialogOpen(true);
  }

  function openEditInput(p: VoiceInputProvider) {
    setEditingInputId(p.id);
    setInputName(p.name);
    setInputType(p.provider);
    setInputTestNotice('');
    if (p.provider === 'browser') {
      setInputLang(p.lang ?? '');
      setInputHost('');
      setInputPort('10300');
      setInputModel('');
      setInputBaseUrl('');
      setInputApiKey('');
      setInputHasKey(false);
      setInputClearKey(false);
    } else if (p.provider === 'wyoming') {
      setInputLang('');
      setInputHost(p.host);
      setInputPort(String(p.port));
      setInputModel(p.model ?? '');
      setInputBaseUrl('');
      setInputApiKey('');
      setInputHasKey(false);
      setInputClearKey(false);
    } else {
      setInputBaseUrl(p.baseUrl);
      setInputModel(p.model);
      setInputApiKey('');
      setInputHasKey(Boolean(p.hasKey));
      setInputClearKey(false);
      setInputHost('');
      setInputPort('10300');
    }
    setInputDialogOpen(true);
  }

  async function testInputDialog() {
    if (inputType === 'browser') {
      const supported =
        typeof window !== 'undefined' &&
        ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);
      setInputTestNotice(
        supported
          ? 'Web Speech API is supported in this browser.'
          : 'Web Speech API is not supported in this browser.',
      );
      return;
    }
    setInputTesting(true);
    setInputTestNotice('');
    try {
      const config =
        inputType === 'wyoming'
          ? {
              provider: 'wyoming' as const,
              host: inputHost.trim(),
              port: Number(inputPort) || 10300,
              ...(inputModel.trim() ? { model: inputModel.trim() } : {}),
            }
          : {
              provider: 'openai' as const,
              baseUrl: inputBaseUrl.trim(),
              model: inputModel.trim(),
              ...(inputClearKey ? { apiKey: '' } : inputApiKey ? { apiKey: inputApiKey } : {}),
            };
      const result = await voiceRequest<{ models?: string[] }>('test', {
        method: 'POST',
        body: JSON.stringify({
          ...(editingInputId ? { providerId: editingInputId } : {}),
          config,
        }),
      });
      if (result.models) {
        const list = result.models.length > 0 ? ` (${result.models.join(', ')})` : '';
        setInputTestNotice(`Wyoming responded to model discovery${list}.`);
      } else {
        setInputTestNotice('The provider accepted a silent test clip.');
      }
    } catch (error) {
      setInputTestNotice(error instanceof Error ? error.message : 'Connection test failed.');
    } finally {
      setInputTesting(false);
    }
  }

  async function saveInputDialog() {
    const trimmedName = inputName.trim() || providerTypeLabel(inputType);
    const existing = editingInputId ? inputProviders.find((p) => p.id === editingInputId) : undefined;
    const isActive = existing ? existing.active : inputProviders.length === 0;
    const id = editingInputId ?? makeId('stt');

    let nextItem: VoiceInputProvider;
    if (inputType === 'browser') {
      nextItem = {
        id,
        name: trimmedName,
        active: isActive,
        provider: 'browser',
        ...(inputLang.trim() ? { lang: inputLang.trim() } : {}),
      };
    } else if (inputType === 'wyoming') {
      nextItem = {
        id,
        name: trimmedName,
        active: isActive,
        provider: 'wyoming',
        host: inputHost.trim(),
        port: Number(inputPort) || 10300,
        ...(inputModel.trim() ? { model: inputModel.trim() } : {}),
      };
    } else {
      nextItem = {
        id,
        name: trimmedName,
        active: isActive,
        provider: 'openai',
        baseUrl: inputBaseUrl.trim(),
        model: inputModel.trim(),
        ...(inputClearKey ? { apiKey: '' } : inputApiKey ? { apiKey: inputApiKey } : {}),
      };
    }

    const nextInputs = editingInputId
      ? inputProviders.map((p) => (p.id === editingInputId ? nextItem : p))
      : [...inputProviders, nextItem];

    setInputDialogOpen(false);
    await persist(nextInputs, outputProviders, `Saved voice input provider "${trimmedName}".`);
  }

  function openAddOutput() {
    setEditingOutputId(null);
    setOutputName('');
    setOutputType('browser');
    setOutputVoiceUri('');
    setOutputHost('');
    setOutputPort('10200');
    setOutputBaseUrl('');
    setOutputModel('');
    setOutputVoice('');
    setOutputApiKey('');
    setOutputHasKey(false);
    setOutputClearKey(false);
    setOutputDialogOpen(true);
  }

  function openEditOutput(p: VoiceOutputProvider) {
    setEditingOutputId(p.id);
    setOutputName(p.name);
    setOutputType(p.provider);
    if (p.provider === 'browser') {
      setOutputVoiceUri(p.voiceURI ?? '');
      setOutputHost('');
      setOutputPort('10200');
      setOutputBaseUrl('');
      setOutputModel('');
      setOutputVoice('');
      setOutputApiKey('');
      setOutputHasKey(false);
      setOutputClearKey(false);
    } else if (p.provider === 'wyoming') {
      setOutputHost(p.host);
      setOutputPort(String(p.port));
      setOutputVoice(p.voice ?? '');
      setOutputVoiceUri('');
      setOutputBaseUrl('');
      setOutputModel('');
      setOutputApiKey('');
      setOutputHasKey(false);
      setOutputClearKey(false);
    } else {
      setOutputBaseUrl(p.baseUrl);
      setOutputModel(p.model);
      setOutputVoice(p.voice ?? '');
      setOutputApiKey('');
      setOutputHasKey(Boolean(p.hasKey));
      setOutputClearKey(false);
      setOutputVoiceUri('');
      setOutputHost('');
      setOutputPort('10200');
    }
    setOutputDialogOpen(true);
  }

  async function saveOutputDialog() {
    const trimmedName = outputName.trim() || providerTypeLabel(outputType);
    const existing = editingOutputId ? outputProviders.find((p) => p.id === editingOutputId) : undefined;
    const isActive = existing ? existing.active : outputProviders.length === 0;
    const id = editingOutputId ?? makeId('tts');

    let nextItem: VoiceOutputProvider;
    if (outputType === 'browser') {
      nextItem = {
        id,
        name: trimmedName,
        active: isActive,
        provider: 'browser',
        voiceURI: outputVoiceUri,
      };
    } else if (outputType === 'wyoming') {
      nextItem = {
        id,
        name: trimmedName,
        active: isActive,
        provider: 'wyoming',
        host: outputHost.trim(),
        port: Number(outputPort) || 10200,
        ...(outputVoice.trim() ? { voice: outputVoice.trim() } : {}),
      };
    } else {
      nextItem = {
        id,
        name: trimmedName,
        active: isActive,
        provider: 'openai',
        baseUrl: outputBaseUrl.trim(),
        model: outputModel.trim(),
        ...(outputVoice.trim() ? { voice: outputVoice.trim() } : {}),
        ...(outputClearKey ? { apiKey: '' } : outputApiKey ? { apiKey: outputApiKey } : {}),
      };
    }

    const nextOutputs = editingOutputId
      ? outputProviders.map((p) => (p.id === editingOutputId ? nextItem : p))
      : [...outputProviders, nextItem];

    setOutputDialogOpen(false);
    await persist(inputProviders, nextOutputs, `Saved voice output provider "${trimmedName}".`);
  }

  function browserVoiceLabel(voiceURI?: string) {
    if (!voiceURI) return 'Automatic (local voices only)';
    const match = voices.find((v) => v.voiceURI === voiceURI);
    return match ? `${match.name} (${match.lang})` : voiceURI;
  }

  const activeOutput = outputProviders.find((p) => p.active);

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <div className="tools-section-heading">
          <h3>Voice input</h3>
          {status?.canConfigure && (
            <button
              type="button"
              aria-label="Add voice input provider"
              disabled={working}
              onClick={openAddInput}
            >
              <Plus size={18} />
            </button>
          )}
        </div>
        {status && !status.canConfigure && (
          <p>
            {status.enabled ? 'Dictation is enabled.' : 'Dictation is disabled.'} Input providers
            are managed by the operator.
          </p>
        )}
        {status?.canConfigure && inputProviders.length === 0 && (
          <p>No voice input providers configured.</p>
        )}
        {status?.canConfigure && inputProviders.length > 0 && (
          <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3">
            {inputProviders.map((p) => (
              <div
                className="group col-span-full grid grid-cols-subgrid items-center border-b border-[var(--border)] py-2.5"
                key={p.id}
              >
                <Switch
                  aria-label={`Activate ${p.name}`}
                  checked={p.active}
                  disabled={working}
                  onCheckedChange={(checked) => {
                    const next = inputProviders.map((item) => ({
                      ...item,
                      active: item.id === p.id ? checked : false,
                    }));
                    void persist(next, outputProviders);
                  }}
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="truncate">{p.name}</span>
                    <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                      {providerTypeLabel(p.provider)}
                    </Badge>
                    {p.active && (
                      <Badge className="shrink-0 border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[10px] font-medium text-emerald-400">
                        Active
                      </Badge>
                    )}
                    {p.provider === 'openai' && p.hasKey && (
                      <Badge className="shrink-0 px-1.5 py-0 text-[10px]">Key saved</Badge>
                    )}
                  </span>
                  <small className="block truncate text-[var(--muted-foreground)]">
                    {p.provider === 'browser'
                      ? p.lang
                        ? `Web Speech API · ${p.lang}`
                        : 'Web Speech API (browser default)'
                      : p.provider === 'wyoming'
                        ? `${p.host}:${p.port}${p.model ? ` · ${p.model}` : ''}`
                        : `${p.baseUrl} · ${p.model}`}
                  </small>
                </span>
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      aria-label={`Actions for ${p.name}`}
                      className="m-0! flex size-8 items-center justify-center rounded-md border-0! bg-transparent! p-0! text-[var(--muted-foreground)] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5! hover:text-[var(--text)]!"
                    >
                      <MoreHorizontal size={16} />
                    </button>
                  </PopoverTrigger>
                  <PopoverPortal>
                    <PopoverContent
                      className="session-action-menu z-[200]"
                      side="bottom"
                      align="end"
                      sideOffset={4}
                    >
                      <button type="button" onClick={() => openEditInput(p)}>
                        Edit
                      </button>
                      <button type="button" onClick={() => void testInputProvider(p)}>
                        Test connection
                      </button>
                      {p.active && (
                        <button
                          type="button"
                          onClick={() => {
                            setTestText('');
                            setTestingInputProvider(p);
                          }}
                        >
                          Test transcription
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const next = inputProviders.map((item) => ({
                            ...item,
                            active: item.id === p.id ? !p.active : false,
                          }));
                          void persist(next, outputProviders);
                        }}
                      >
                        {p.active ? 'Deactivate' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = inputProviders.filter((item) => item.id !== p.id);
                          void persist(next, outputProviders, `Removed "${p.name}".`);
                        }}
                      >
                        Delete
                      </button>
                    </PopoverContent>
                  </PopoverPortal>
                </Popover>
              </div>
            ))}
          </div>
        )}
        {status?.enabled && !dictation.supported && (
          <p>Microphone recording requires a supported browser and a secure connection.</p>
        )}
        {(notice || dictation.error || testText) && (
          <p role="status">{notice || dictation.error || testText}</p>
        )}
      </section>

      <section className="space-y-2">
        <div className="tools-section-heading">
          <h3>Voice output</h3>
          {status?.canConfigure && (
            <button
              type="button"
              aria-label="Add voice output provider"
              disabled={working}
              onClick={openAddOutput}
            >
              <Plus size={18} />
            </button>
          )}
        </div>
        {outputProviders.length === 0 && <p>No voice output providers configured.</p>}
        {outputProviders.length > 0 && (
          <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3">
            {outputProviders.map((p) => (
              <div
                className="group col-span-full grid grid-cols-subgrid items-center border-b border-[var(--border)] py-2.5"
                key={p.id}
              >
                <Switch
                  aria-label={`Activate ${p.name}`}
                  checked={p.active}
                  disabled={working || !status?.canConfigure}
                  onCheckedChange={(checked) => {
                    const next = outputProviders.map((item) => ({
                      ...item,
                      active: item.id === p.id ? checked : false,
                    }));
                    void persist(inputProviders, next);
                  }}
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="truncate">{p.name}</span>
                    <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                      {providerTypeLabel(p.provider)}
                    </Badge>
                    {p.active && (
                      <Badge className="shrink-0 border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[10px] font-medium text-emerald-400">
                        Active
                      </Badge>
                    )}
                    {p.provider === 'openai' && p.hasKey && (
                      <Badge className="shrink-0 px-1.5 py-0 text-[10px]">Key saved</Badge>
                    )}
                  </span>
                  <small className="block truncate text-[var(--muted-foreground)]">
                    {p.provider === 'browser'
                      ? browserVoiceLabel(p.voiceURI)
                      : p.provider === 'wyoming'
                        ? `${p.host}:${p.port}${p.voice ? ` · ${p.voice}` : ''}`
                        : `${p.baseUrl} · ${p.model}${p.voice ? ` · ${p.voice}` : ''}`}
                  </small>
                </span>
                {status?.canConfigure && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        aria-label={`Actions for ${p.name}`}
                        className="m-0! flex size-8 items-center justify-center rounded-md border-0! bg-transparent! p-0! text-[var(--muted-foreground)] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 hover:bg-white/5! hover:text-[var(--text)]!"
                      >
                        <MoreHorizontal size={16} />
                      </button>
                    </PopoverTrigger>
                    <PopoverPortal>
                      <PopoverContent
                        className="session-action-menu z-[200]"
                        side="bottom"
                        align="end"
                        sideOffset={4}
                      >
                        <button type="button" onClick={() => openEditOutput(p)}>
                          Edit
                        </button>
                        {p.provider === 'browser' && (
                          <button
                            type="button"
                            onClick={() => {
                              speech.stop();
                              setPreviewingOutputProvider(p);
                            }}
                          >
                            Preview voice
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const next = outputProviders.map((item) => ({
                              ...item,
                              active: item.id === p.id ? !p.active : false,
                            }));
                            void persist(inputProviders, next);
                          }}
                        >
                          {p.active ? 'Deactivate' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = outputProviders.filter((item) => item.id !== p.id);
                            void persist(inputProviders, next, `Removed "${p.name}".`);
                          }}
                        >
                          Delete
                        </button>
                      </PopoverContent>
                    </PopoverPortal>
                  </Popover>
                )}
              </div>
            ))}
          </div>
        )}
        {!speechSupported && activeOutput?.provider === 'browser' && (
          <p>Speech playback is unavailable in this browser.</p>
        )}
        {speech.error && <p role="status">{speech.error}</p>}
      </section>

      <VoicePlayground
        inputProviders={inputProviders}
        voices={voices}
        canConfigureStt={Boolean(status?.canConfigure)}
      />

      <Dialog open={inputDialogOpen} onOpenChange={setInputDialogOpen}>
        <DialogPortal>
          <DialogOverlay className="overlay nested-overlay" />
          <DialogContent className="modal nested-dialog space-y-3" aria-describedby={undefined}>
            <DialogTitle>
              {editingInputId ? 'Edit voice input provider' : 'Add voice input provider'}
            </DialogTitle>
            <label className="block space-y-1">
              <span>Name</span>
              <Input
                value={inputName}
                placeholder="e.g. Local Wyoming Whisper"
                onChange={(e) => setInputName(e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span>Provider type</span>
              <select
                value={inputType}
                onChange={(e) =>
                  setInputType(e.target.value as 'wyoming' | 'openai' | 'browser')
                }
              >
                <option value="wyoming">Wyoming</option>
                <option value="openai">OpenAI-compatible</option>
                <option value="browser">Web Speech API (Browser fallback)</option>
              </select>
            </label>
            {inputType === 'browser' ? (
              <label className="block space-y-1">
                <span>Language (optional)</span>
                <Input
                  value={inputLang}
                  placeholder="Browser default (e.g. en-US)"
                  onChange={(e) => setInputLang(e.target.value)}
                />
              </label>
            ) : inputType === 'wyoming' ? (
              <>
                <label className="block space-y-1">
                  <span>Host</span>
                  <Input
                    value={inputHost}
                    placeholder="127.0.0.1"
                    onChange={(e) => setInputHost(e.target.value)}
                  />
                </label>
                <label className="block space-y-1">
                  <span>Port</span>
                  <Input
                    type="number"
                    min={1}
                    max={65535}
                    value={inputPort}
                    onChange={(e) => setInputPort(e.target.value)}
                  />
                </label>
                <label className="block space-y-1">
                  <span>Model (optional)</span>
                  <Input
                    value={inputModel}
                    placeholder="Automatic"
                    onChange={(e) => setInputModel(e.target.value)}
                  />
                </label>
              </>
            ) : (
              <>
                <label className="block space-y-1">
                  <span>Base URL</span>
                  <Input
                    value={inputBaseUrl}
                    placeholder="http://localhost:8000"
                    onChange={(e) => setInputBaseUrl(e.target.value)}
                  />
                </label>
                <label className="block space-y-1">
                  <span>Model ID</span>
                  <Input
                    value={inputModel}
                    placeholder="whisper-1"
                    onChange={(e) => setInputModel(e.target.value)}
                  />
                </label>
                <label className="block space-y-1">
                  <span>API key (optional)</span>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={inputApiKey}
                    placeholder={inputHasKey && !inputClearKey ? 'Key saved' : ''}
                    onChange={(e) => {
                      setInputApiKey(e.target.value);
                      setInputClearKey(false);
                    }}
                  />
                </label>
                {inputHasKey && !inputClearKey && (
                  <Button type="button" variant="outline" size="sm" onClick={() => setInputClearKey(true)}>
                    Clear saved key
                  </Button>
                )}
              </>
            )}
            {inputTestNotice && (
              <p role="status" className="text-xs text-[var(--muted-foreground)]">
                {inputTestNotice}
              </p>
            )}
            <div className="flex items-center justify-between gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={
                  working ||
                  inputTesting ||
                  (inputType === 'wyoming'
                    ? !inputHost.trim() || !Number(inputPort)
                    : inputType === 'openai'
                      ? !inputBaseUrl.trim() || !inputModel.trim()
                      : false)
                }
                onClick={() => void testInputDialog()}
              >
                {inputTesting ? 'Testing…' : 'Test connection'}
              </Button>
              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" onClick={() => setInputDialogOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={
                    working ||
                    inputTesting ||
                    (inputType === 'wyoming'
                      ? !inputHost.trim() || !Number(inputPort)
                      : inputType === 'openai'
                        ? !inputBaseUrl.trim() || !inputModel.trim()
                        : false)
                  }
                  onClick={() => void saveInputDialog()}
                >
                  Save
                </Button>
              </div>
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>

      <Dialog open={outputDialogOpen} onOpenChange={setOutputDialogOpen}>
        <DialogPortal>
          <DialogOverlay className="overlay nested-overlay" />
          <DialogContent className="modal nested-dialog space-y-3" aria-describedby={undefined}>
            <DialogTitle>
              {editingOutputId ? 'Edit voice output provider' : 'Add voice output provider'}
            </DialogTitle>
            <label className="block space-y-1">
              <span>Name</span>
              <Input
                value={outputName}
                placeholder="e.g. Local Piper TTS"
                onChange={(e) => setOutputName(e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span>Provider type</span>
              <select
                value={outputType}
                onChange={(e) =>
                  setOutputType(e.target.value as 'browser' | 'wyoming' | 'openai')
                }
              >
                <option value="browser">Browser speech</option>
                <option value="wyoming">Wyoming</option>
                <option value="openai">OpenAI-compatible</option>
              </select>
            </label>
            {outputType === 'browser' && (
              <label className="block space-y-1">
                <span>Browser voice</span>
                <select
                  value={voices.some((v) => v.voiceURI === outputVoiceUri) ? outputVoiceUri : ''}
                  onChange={(e) => setOutputVoiceUri(e.target.value)}
                >
                  <option value="">Automatic (local voices only)</option>
                  {voices.map((item) => (
                    <option key={item.voiceURI} value={item.voiceURI}>
                      {item.name} ({item.lang})
                      {item.localService ? '' : ' — remote'}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {outputType === 'wyoming' && (
              <>
                <label className="block space-y-1">
                  <span>Host</span>
                  <Input
                    value={outputHost}
                    placeholder="127.0.0.1"
                    onChange={(e) => setOutputHost(e.target.value)}
                  />
                </label>
                <label className="block space-y-1">
                  <span>Port</span>
                  <Input
                    type="number"
                    min={1}
                    max={65535}
                    value={outputPort}
                    onChange={(e) => setOutputPort(e.target.value)}
                  />
                </label>
                <label className="block space-y-1">
                  <span>Voice (optional)</span>
                  <Input
                    value={outputVoice}
                    placeholder="Automatic"
                    onChange={(e) => setOutputVoice(e.target.value)}
                  />
                </label>
              </>
            )}
            {outputType === 'openai' && (
              <>
                <label className="block space-y-1">
                  <span>Base URL</span>
                  <Input
                    value={outputBaseUrl}
                    placeholder="http://localhost:8000"
                    onChange={(e) => setOutputBaseUrl(e.target.value)}
                  />
                </label>
                <label className="block space-y-1">
                  <span>Model ID</span>
                  <Input
                    value={outputModel}
                    placeholder="tts-1"
                    onChange={(e) => setOutputModel(e.target.value)}
                  />
                </label>
                <label className="block space-y-1">
                  <span>Voice (optional)</span>
                  <Input
                    value={outputVoice}
                    placeholder="alloy"
                    onChange={(e) => setOutputVoice(e.target.value)}
                  />
                </label>
                <label className="block space-y-1">
                  <span>API key (optional)</span>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={outputApiKey}
                    placeholder={outputHasKey && !outputClearKey ? 'Key saved' : ''}
                    onChange={(e) => {
                      setOutputApiKey(e.target.value);
                      setOutputClearKey(false);
                    }}
                  />
                </label>
                {outputHasKey && !outputClearKey && (
                  <Button type="button" variant="outline" size="sm" onClick={() => setOutputClearKey(true)}>
                    Clear saved key
                  </Button>
                )}
              </>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setOutputDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={
                  working ||
                  (outputType === 'wyoming'
                    ? !outputHost.trim() || !Number(outputPort)
                    : outputType === 'openai'
                      ? !outputBaseUrl.trim() || !outputModel.trim()
                      : false)
                }
                onClick={() => void saveOutputDialog()}
              >
                Save
              </Button>
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>

      <Dialog
        open={Boolean(testingInputProvider)}
        onOpenChange={(open) => {
          if (!open) setTestingInputProvider(null);
        }}
      >
        <DialogPortal>
          <DialogOverlay className="overlay nested-overlay" />
          <DialogContent className="modal nested-dialog space-y-3" aria-describedby={undefined}>
            <DialogTitle>Test transcription</DialogTitle>
            {testingInputProvider && (
              <p className="text-xs text-[var(--muted-foreground)]">
                {testingInputProvider.name} · {providerTypeLabel(testingInputProvider.provider)}
              </p>
            )}
            {!dictation.supported ? (
              <p className="text-sm text-[var(--muted-foreground)]">
                Microphone recording requires a supported browser and a secure connection.
              </p>
            ) : (
              <div className="space-y-3">
                <Button
                  type="button"
                  disabled={working || ['permission', 'loading'].includes(dictation.state)}
                  onClick={() => {
                    setTestText('');
                    void dictation.toggle();
                  }}
                >
                  {
                    {
                      idle: 'Record a test clip',
                      permission: 'Waiting for microphone permission…',
                      recording: 'Finish test clip',
                      loading: 'Transcribing…',
                    }[dictation.state]
                  }
                </Button>
                {(dictation.error || testText) && (
                  <div
                    role="status"
                    className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3 text-sm"
                  >
                    {dictation.error || testText}
                  </div>
                )}
              </div>
            )}
            <div className="flex justify-end pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setTestingInputProvider(null)}
              >
                Close
              </Button>
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>

      <Dialog
        open={Boolean(previewingOutputProvider)}
        onOpenChange={(open) => {
          if (!open) {
            speech.stop();
            setPreviewingOutputProvider(null);
          }
        }}
      >
        <DialogPortal>
          <DialogOverlay className="overlay nested-overlay" />
          <DialogContent className="modal nested-dialog space-y-3" aria-describedby={undefined}>
            <DialogTitle>Preview voice</DialogTitle>
            {previewingOutputProvider && (
              <p className="text-xs text-[var(--muted-foreground)]">
                {previewingOutputProvider.name} ·{' '}
                {previewingOutputProvider.provider === 'browser'
                  ? browserVoiceLabel(previewingOutputProvider.voiceURI)
                  : providerTypeLabel(previewingOutputProvider.provider)}
              </p>
            )}
            {!speechSupported ? (
              <p className="text-sm text-[var(--muted-foreground)]">
                Speech playback is unavailable in this browser.
              </p>
            ) : (
              <div className="space-y-3">
                <label className="block space-y-1">
                  <span>Sample text</span>
                  <Input
                    value={previewText}
                    onChange={(e) => setPreviewText(e.target.value)}
                  />
                </label>
                {speech.error && (
                  <p role="status" className="text-xs text-[var(--muted-foreground)]">
                    {speech.error}
                  </p>
                )}
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  speech.stop();
                  setPreviewingOutputProvider(null);
                }}
              >
                Close
              </Button>
              {speechSupported && previewingOutputProvider?.provider === 'browser' && (
                <Button
                  type="button"
                  onClick={() => {
                    if (speech.active) {
                      speech.stop();
                    } else {
                      localStorage.setItem(
                        voicePreference,
                        previewingOutputProvider.voiceURI ?? '',
                      );
                      speech.speak(previewText);
                    }
                  }}
                >
                  {speech.active ? 'Stop preview' : 'Play preview'}
                </Button>
              )}
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>
    </div>
  );
}
