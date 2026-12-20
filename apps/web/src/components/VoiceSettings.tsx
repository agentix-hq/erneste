import { useEffect, useState } from 'react';
import { MoreHorizontal, Plus, RefreshCw } from 'lucide-react';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { AllowInsecureCertsCheckbox } from './ui/allow-insecure-certs-checkbox';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { VoicePipelinesTab } from './VoicePipelinesTab';
import { VoicePlayground } from './VoicePlayground';
import {
  GEMINI_TTS_MODELS,
  GEMINI_TTS_VOICES,
  speechSupported,
  useDictation,
  useSpeech,
  voicePreference,
  voiceRequest,
  type VoiceInputProvider,
  type VoiceOutputProvider,
  type VoicePipeline,
  type VoiceProviderPlugin,
  type VoiceStatus,
} from '../lib/voice';
import { ernesteApi, type DirectApiProvider, type InternalGenerationConfig } from '../lib/api';
import { InternalGenerationJobEditor } from './InternalGenerationJobEditor';

const DEFAULT_TTS_CLEANUP_PROMPT =
  'Rewrite the text so it sounds natural when read aloud by a text-to-speech model. Expand numbers, dates, times, currencies, percentages, and common abbreviations into natural spoken words. Remove residual markdown symbols or raw URLs while preserving the exact meaning. Output only the spoken text with no commentary.';

function makeId(prefix: string) {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? `${prefix}-${crypto.randomUUID().slice(0, 8)}`
    : `${prefix}-${Date.now().toString(36)}`;
}

function providerTypeLabel(kind: 'wyoming' | 'openai' | 'browser' | 'gemini') {
  if (kind === 'wyoming') return 'Wyoming';
  if (kind === 'openai') return 'OpenAI-compatible';
  if (kind === 'gemini') return 'Gemini TTS';
  return 'Browser';
}

export function VoiceSettings() {
  const [activeTab, setActiveTab] = useState<'pipelines' | 'providers'>('pipelines');
  const [status, setStatus] = useState<VoiceStatus>();
  const [inputProviders, setInputProviders] = useState<VoiceInputProvider[]>([]);
  const [outputProviders, setOutputProviders] = useState<VoiceOutputProvider[]>([]);
  const [pipelines, setPipelines] = useState<VoicePipeline[]>([]);
  const [voicePlugins, setVoicePlugins] = useState<VoiceProviderPlugin[]>([]);
  const [directProviders, setDirectProviders] = useState<DirectApiProvider[]>([]);
  const [harnesses, setHarnesses] = useState<Array<{ id: string; label: string }>>([]);
  const [working, setWorking] = useState(false);

  // Voice pipeline dialog state
  const [pipelineDialogOpen, setPipelineDialogOpen] = useState(false);
  const [editingPipelineId, setEditingPipelineId] = useState<string | null>(null);
  const [pipelineName, setPipelineName] = useState('');
  const [pipelineOutputId, setPipelineOutputId] = useState('');
  const [pipelineVoice, setPipelineVoice] = useState('');
  const [pipelineCleanup, setPipelineCleanup] = useState<InternalGenerationConfig>({
    enabled: true,
    engineType: 'direct-openai',
    systemPrompt: DEFAULT_TTS_CLEANUP_PROMPT,
    timeoutMs: 8000,
  });
  const [cleanupSample, setCleanupSample] = useState(
    'The API returned 404 at 14:30 UTC on 2026-12-18, costing $1,250.50 (15.4% over budget).',
  );
  const [cleanupTestBusy, setCleanupTestBusy] = useState(false);
  const [cleanupTestResult, setCleanupTestResult] = useState<{
    cleanedText: string;
    latencyMs: number;
    usedFallback: boolean;
    error?: string;
  } | null>(null);

  // AIR Voice plugin dialog state
  const [airDialogOpen, setAirDialogOpen] = useState(false);
  const [airBaseUrl, setAirBaseUrl] = useState('');
  const [airAllowInsecureCerts, setAirAllowInsecureCerts] = useState(false);
  const [airApiKey, setAirApiKey] = useState('');
  const [airHasKey, setAirHasKey] = useState(false);
  const [airClearKey, setAirClearKey] = useState(false);
  const [airTesting, setAirTesting] = useState(false);
  const [airConnecting, setAirConnecting] = useState(false);
  const [airSyncing, setAirSyncing] = useState(false);
  const [airTestNotice, setAirTestNotice] = useState('');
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
  const [inputAllowInsecureCerts, setInputAllowInsecureCerts] = useState(false);
  const [inputApiKey, setInputApiKey] = useState('');
  const [inputHasKey, setInputHasKey] = useState(false);
  const [inputClearKey, setInputClearKey] = useState(false);
  const [inputTestNotice, setInputTestNotice] = useState('');
  const [inputTesting, setInputTesting] = useState(false);

  // Output provider dialog state
  const [outputDialogOpen, setOutputDialogOpen] = useState(false);
  const [editingOutputId, setEditingOutputId] = useState<string | null>(null);
  const [outputName, setOutputName] = useState('');
  const [outputType, setOutputType] = useState<'browser' | 'wyoming' | 'openai' | 'gemini'>('browser');
  const [outputVoiceUri, setOutputVoiceUri] = useState('');
  const [outputHost, setOutputHost] = useState('');
  const [outputPort, setOutputPort] = useState('10200');
  const [outputBaseUrl, setOutputBaseUrl] = useState('');
  const [outputAllowInsecureCerts, setOutputAllowInsecureCerts] = useState(false);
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
    setPipelines(result.pipelines ?? []);
    setVoicePlugins(result.plugins ?? []);
    syncBrowserVoicePreference(outputs);
  }

  useEffect(() => {
    void load().catch((error) => setNotice(error.message));
    void ernesteApi.directApi
      .list()
      .then((res) => setDirectProviders(res.providers as DirectApiProvider[]))
      .catch(() => {});
    void ernesteApi.sandboxes
      .list()
      .then((res) =>
        setHarnesses(
          (res.sandboxes ?? []).map((s) => ({ id: s.harness, label: s.name || s.harness })),
        ),
      )
      .catch(() => {});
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
    nextPipelines: VoicePipeline[] = pipelines,
  ) {
    setWorking(true);
    setNotice('');
    try {
      await voiceRequest('settings', {
        method: 'PUT',
        body: JSON.stringify({
          providers: nextInputs,
          outputProviders: nextOutputs,
          pipelines: nextPipelines,
        }),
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

  function openAddPipeline() {
    setEditingPipelineId(null);
    setPipelineName('');
    setPipelineOutputId(outputProviders[0]?.id ?? '');
    setPipelineVoice('');
    setPipelineCleanup({
      enabled: true,
      engineType: 'direct-openai',
      providerId: directProviders.find((d) => d.kind === 'openai' && d.enabled)?.id ?? '',
      model: directProviders.find((d) => d.kind === 'openai' && d.enabled)?.modelId ?? '',
      systemPrompt: DEFAULT_TTS_CLEANUP_PROMPT,
      timeoutMs: 8000,
    });
    setCleanupTestResult(null);
    setPipelineDialogOpen(true);
  }

  function openEditPipeline(p: VoicePipeline) {
    setEditingPipelineId(p.id);
    setPipelineName(p.name);
    setPipelineOutputId(p.outputProviderId);
    setPipelineVoice(p.voice ?? '');
    setPipelineCleanup({ ...p.cleanup });
    setCleanupTestResult(null);
    setPipelineDialogOpen(true);
  }

  async function savePipelineDialog() {
    const trimmedName = pipelineName.trim();
    if (!trimmedName || !pipelineOutputId) {
      setNotice('Pipeline name and target Voice Output provider are required.');
      return;
    }
    const existing = editingPipelineId
      ? pipelines.find((p) => p.id === editingPipelineId)
      : undefined;
    const nextItem: VoicePipeline = {
      id: editingPipelineId ?? makeId('pipe'),
      name: trimmedName,
      kind: 'tts',
      active: existing?.active ?? pipelines.length === 0,
      outputProviderId: pipelineOutputId,
      ...(pipelineVoice.trim() ? { voice: pipelineVoice.trim() } : {}),
      cleanup: pipelineCleanup,
    };
    const nextPipelines = editingPipelineId
      ? pipelines.map((p) => (p.id === editingPipelineId ? nextItem : p))
      : [...pipelines, nextItem];
    setPipelineDialogOpen(false);
    await persist(
      inputProviders,
      outputProviders,
      `Saved voice pipeline "${trimmedName}".`,
      nextPipelines,
    );
  }

  async function runCleanupTest() {
    if (!cleanupSample.trim()) return;
    setCleanupTestBusy(true);
    setCleanupTestResult(null);
    try {
      const res = await voiceRequest<{
        cleanedText: string;
        latencyMs: number;
        usedFallback: boolean;
        error?: string;
      }>('pipelines/test-cleanup', {
        method: 'POST',
        body: JSON.stringify({
          text: cleanupSample.trim(),
          cleanup: pipelineCleanup,
        }),
      });
      setCleanupTestResult(res);
    } catch (err) {
      setCleanupTestResult({
        cleanedText: cleanupSample.trim(),
        latencyMs: 0,
        usedFallback: true,
        error: err instanceof Error ? err.message : 'Cleanup test failed',
      });
    } finally {
      setCleanupTestBusy(false);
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
    setInputAllowInsecureCerts(false);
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
      setInputAllowInsecureCerts(false);
      setInputApiKey('');
      setInputHasKey(false);
      setInputClearKey(false);
    } else if (p.provider === 'wyoming') {
      setInputLang('');
      setInputHost(p.host);
      setInputPort(String(p.port));
      setInputModel(p.model ?? '');
      setInputBaseUrl('');
      setInputAllowInsecureCerts(false);
      setInputApiKey('');
      setInputHasKey(false);
      setInputClearKey(false);
    } else {
      setInputBaseUrl(p.baseUrl);
      setInputAllowInsecureCerts(Boolean(p.allowInsecureCerts));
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
              ...(inputAllowInsecureCerts ? { allowInsecureCerts: true } : {}),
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
        allowInsecureCerts: inputAllowInsecureCerts,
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
    setOutputAllowInsecureCerts(false);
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
      setOutputAllowInsecureCerts(false);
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
      setOutputAllowInsecureCerts(false);
      setOutputModel('');
      setOutputApiKey('');
      setOutputHasKey(false);
      setOutputClearKey(false);
    } else if (p.provider === 'gemini') {
      setOutputBaseUrl(p.baseUrl ?? '');
      setOutputAllowInsecureCerts(Boolean(p.allowInsecureCerts));
      setOutputModel(p.model);
      setOutputVoice(p.voice ?? GEMINI_TTS_VOICES[0]);
      setOutputApiKey('');
      setOutputHasKey(Boolean(p.hasKey));
      setOutputClearKey(false);
      setOutputVoiceUri('');
      setOutputHost('');
      setOutputPort('10200');
    } else {
      setOutputBaseUrl(p.baseUrl ?? '');
      setOutputAllowInsecureCerts(Boolean(p.allowInsecureCerts));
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
    } else if (outputType === 'gemini') {
      nextItem = {
        id,
        name: trimmedName,
        active: isActive,
        provider: 'gemini',
        model: outputModel.trim() || GEMINI_TTS_MODELS[0],
        ...(outputVoice.trim() ? { voice: outputVoice.trim() } : {}),
        ...(outputBaseUrl.trim() ? { baseUrl: outputBaseUrl.trim() } : {}),
        allowInsecureCerts: outputAllowInsecureCerts,
        ...(outputClearKey ? { apiKey: '' } : outputApiKey ? { apiKey: outputApiKey } : {}),
      };
    } else {
      nextItem = {
        id,
        name: trimmedName,
        active: isActive,
        provider: 'openai',
        baseUrl: outputBaseUrl.trim(),
        model: outputModel.trim(),
        allowInsecureCerts: outputAllowInsecureCerts,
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

  const airPlugin = voicePlugins.find((p) => p.kind === 'air-voice');

  function openAirDialog() {
    setAirBaseUrl(airPlugin?.baseUrl ?? '');
    setAirAllowInsecureCerts(Boolean(airPlugin?.allowInsecureCerts));
    setAirApiKey('');
    setAirHasKey(Boolean(airPlugin?.hasKey));
    setAirClearKey(false);
    setAirTestNotice('');
    setAirDialogOpen(true);
  }

  async function testAirConnection() {
    setAirTesting(true);
    setAirTestNotice('');
    try {
      const result = await voiceRequest<{
        ok: boolean;
        inputModels: string[];
        outputModels: string[];
        defaultVoice?: string;
      }>('plugins/test', {
        method: 'POST',
        body: JSON.stringify({
          ...(airPlugin ? { pluginId: airPlugin.id } : {}),
          kind: 'air-voice',
          baseUrl: airBaseUrl.trim(),
          allowInsecureCerts: airAllowInsecureCerts,
          ...(airClearKey ? { apiKey: '' } : airApiKey.trim() ? { apiKey: airApiKey.trim() } : {}),
        }),
      });
      const inSummary =
        result.inputModels.length > 0
          ? `${result.inputModels.length} input (${result.inputModels.join(', ')})`
          : '0 input';
      const outSummary =
        result.outputModels.length > 0
          ? `${result.outputModels.length} output (${result.outputModels.join(', ')})`
          : '0 output';
      setAirTestNotice(`Connected: discovered ${inSummary} and ${outSummary} models.`);
    } catch (error) {
      setAirTestNotice(error instanceof Error ? error.message : 'AIR Voice connection test failed.');
    } finally {
      setAirTesting(false);
    }
  }

  async function connectAirPlugin() {
    setAirConnecting(true);
    setAirTestNotice('');
    setNotice('');
    try {
      const result = await voiceRequest<{
        connected: boolean;
        importedInputs: number;
        importedOutputs: number;
      }>('plugins/connect', {
        method: 'POST',
        body: JSON.stringify({
          id: airPlugin?.id ?? 'air-voice',
          kind: 'air-voice',
          baseUrl: airBaseUrl.trim(),
          allowInsecureCerts: airAllowInsecureCerts,
          ...(airClearKey ? { apiKey: '' } : airApiKey.trim() ? { apiKey: airApiKey.trim() } : {}),
        }),
      });
      setAirDialogOpen(false);
      window.dispatchEvent(new Event('erneste:voice-settings'));
      await load();
      setNotice(
        `Connected AIR Voice: imported ${result.importedInputs} input and ${result.importedOutputs} output model${result.importedOutputs === 1 ? '' : 's'}.`,
      );
    } catch (error) {
      setAirTestNotice(error instanceof Error ? error.message : 'Could not connect AIR Voice.');
    } finally {
      setAirConnecting(false);
    }
  }

  async function syncAirPluginNow(pluginId: string) {
    setAirSyncing(true);
    setNotice('');
    try {
      const result = await voiceRequest<{
        synced: boolean;
        importedInputs: number;
        importedOutputs: number;
      }>(`plugins/${encodeURIComponent(pluginId)}/sync`, {
        method: 'POST',
      });
      window.dispatchEvent(new Event('erneste:voice-settings'));
      await load();
      setNotice(
        `Synced AIR Voice: ${result.importedInputs} input and ${result.importedOutputs} output model${result.importedOutputs === 1 ? '' : 's'}.`,
      );
    } catch (error) {
      await load().catch(() => {});
      setNotice(error instanceof Error ? error.message : 'AIR Voice sync failed.');
    } finally {
      setAirSyncing(false);
    }
  }

  async function disconnectAirPlugin(pluginId: string) {
    setWorking(true);
    setNotice('');
    try {
      await voiceRequest(`plugins/${encodeURIComponent(pluginId)}`, {
        method: 'DELETE',
      });
      window.dispatchEvent(new Event('erneste:voice-settings'));
      await load();
      setNotice('Disconnected AIR Voice and removed its imported models.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not disconnect AIR Voice.');
    } finally {
      setWorking(false);
    }
  }

  const activeOutput = outputProviders.find((p) => p.active);

  return (
    <Tabs
      value={activeTab}
      onValueChange={(value) => setActiveTab(value as 'pipelines' | 'providers')}
      className="space-y-5"
    >
      <div className="voice-settings-tabs border-b border-[var(--border)]">
        <TabsList
          aria-label="Voice settings tabs"
          className="flex w-full items-center justify-center gap-1"
        >
          {(['pipelines', 'providers'] as const).map((tabKey) => {
            const active = activeTab === tabKey;
            return (
              <TabsTrigger
                key={tabKey}
                value={tabKey}
                className="cursor-pointer rounded-b-none rounded-t-md px-4 py-2 text-xs font-medium transition-colors"
                style={{
                  background: active ? 'var(--card)' : 'transparent',
                  color: active ? 'var(--text)' : 'var(--muted)',
                  borderTop: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                  borderLeft: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                  borderRight: `1px solid ${active ? 'var(--border)' : 'transparent'}`,
                  borderBottom: `2px solid ${active ? 'var(--accent)' : 'transparent'}`,
                  marginBottom: -1,
                }}
              >
                {tabKey === 'pipelines' ? 'Pipelines' : 'Providers'}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </div>

      <TabsContent value="pipelines" className="mt-0">
        <VoicePipelinesTab
          canConfigure={Boolean(status?.canConfigure)}
          inputProviders={inputProviders}
          outputProviders={outputProviders}
        />
      </TabsContent>

      <TabsContent value="providers" className="mt-0 space-y-6">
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
                    {p.provider === 'openai' && p.pluginId === 'air-voice' && (
                      <Badge className="shrink-0 px-1.5 py-0 text-[10px]">AIR Voice</Badge>
                    )}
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
                    {p.provider === 'openai' && p.pluginId === 'air-voice' && (
                      <Badge className="shrink-0 px-1.5 py-0 text-[10px]">AIR Voice</Badge>
                    )}
                    {p.active && (
                      <Badge className="shrink-0 border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[10px] font-medium text-emerald-400">
                        Active
                      </Badge>
                    )}
                    {(p.provider === 'openai' || p.provider === 'gemini') && p.hasKey && (
                      <Badge className="shrink-0 px-1.5 py-0 text-[10px]">Key saved</Badge>
                    )}
                  </span>
                  <small className="block truncate text-[var(--muted-foreground)]">
                    {p.provider === 'browser'
                      ? browserVoiceLabel(p.voiceURI)
                      : p.provider === 'wyoming'
                        ? `${p.host}:${p.port}${p.voice ? ` · ${p.voice}` : ''}`
                        : p.provider === 'gemini'
                          ? `${p.model}${p.voice ? ` · ${p.voice}` : ''}${p.baseUrl ? ` · ${p.baseUrl}` : ' · generativelanguage.googleapis.com'}`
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

      <section className="space-y-2">
        <div className="tools-section-heading">
          <h3>Voice pipelines</h3>
          {status?.canConfigure && (
            <button
              type="button"
              aria-label="Add voice pipeline"
              disabled={working || outputProviders.length === 0}
              onClick={openAddPipeline}
            >
              <Plus size={18} />
            </button>
          )}
        </div>
        <p className="text-xs text-[var(--muted)]">
          Chain an optional text-cleanup pass (Direct API or tool-free ACP) before sending text to a TTS output provider.
        </p>
        {status?.canConfigure && pipelines.length === 0 && (
          <p>No voice pipelines configured.</p>
        )}
        {status?.canConfigure && pipelines.length > 0 && (
          <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3">
            {pipelines.map((p) => {
              const targetOut = outputProviders.find((o) => o.id === p.outputProviderId);
              const engineBadge = !p.cleanup.enabled
                ? 'Cleanup off'
                : p.cleanup.engineType === 'harness'
                  ? `ACP · ${p.cleanup.harness || 'Harness'} (no tools)`
                  : `Direct API · ${p.cleanup.model || 'default'}`;
              return (
                <div
                  className="group col-span-full grid grid-cols-subgrid items-center border-b border-[var(--border)] py-2.5"
                  key={p.id}
                >
                  <Switch
                    aria-label={`Activate ${p.name}`}
                    checked={p.active}
                    disabled={working}
                    onCheckedChange={(checked) => {
                      const next = pipelines.map((item) => ({
                        ...item,
                        active: item.id === p.id ? checked : false,
                      }));
                      void persist(inputProviders, outputProviders, undefined, next);
                    }}
                  />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">{p.name}</span>
                      <Badge className="shrink-0 px-1.5 py-0 text-[10px]">{engineBadge}</Badge>
                    </span>
                    <small className="block truncate text-[var(--muted)]">
                      Output → {targetOut?.name ?? p.outputProviderId}
                      {p.voice ? ` (${p.voice})` : ''}
                    </small>
                  </span>
                  <Popover>
                    <PopoverTrigger asChild>
                      <button type="button" className="icon-btn" aria-label={`Actions for ${p.name}`}>
                        <MoreHorizontal size={16} />
                      </button>
                    </PopoverTrigger>
                    <PopoverPortal>
                      <PopoverContent align="end" className="w-36 p-1">
                        <button
                          type="button"
                          className="w-full rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--card)]"
                          onClick={() => openEditPipeline(p)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="w-full rounded px-2 py-1.5 text-left text-xs text-red-400 hover:bg-[var(--card)]"
                          onClick={() => {
                            const next = pipelines.filter((item) => item.id !== p.id);
                            void persist(inputProviders, outputProviders, `Removed "${p.name}".`, next);
                          }}
                        >
                          Delete
                        </button>
                      </PopoverContent>
                    </PopoverPortal>
                  </Popover>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <div className="tools-section-heading">
          <h3>Voice provider plugins</h3>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
          <div className="group col-span-full grid grid-cols-subgrid items-center border-b border-[var(--border)] py-2.5">
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-2">
                <span className="truncate font-medium">AIR Voice</span>
                <Badge className="shrink-0 px-1.5 py-0 text-[10px]">Input &amp; Output</Badge>
                {airPlugin?.connected ? (
                  airPlugin.lastSyncError ? (
                    <Badge className="shrink-0 border-amber-500/40 bg-amber-500/10 px-1.5 py-0 text-[10px] font-medium text-amber-400">
                      Sync error
                    </Badge>
                  ) : (
                    <Badge className="shrink-0 border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[10px] font-medium text-emerald-400">
                      Connected
                    </Badge>
                  )
                ) : (
                  <Badge className="shrink-0 px-1.5 py-0 text-[10px]">Not connected</Badge>
                )}
                {airPlugin?.hasKey && (
                  <Badge className="shrink-0 px-1.5 py-0 text-[10px]">Key saved</Badge>
                )}
              </span>
              <small className="block truncate text-[var(--muted-foreground)]">
                {airPlugin?.connected
                  ? `${airPlugin.baseUrl} · ${airPlugin.importedInputCount ?? 0} input · ${airPlugin.importedOutputCount ?? 0} output${airPlugin.lastSyncedAt ? ` · Synced ${new Date(airPlugin.lastSyncedAt).toLocaleTimeString()}` : ''}`
                  : 'Connect an AIR server to automatically import and periodically sync transcription (STT) and speech (TTS) models.'}
              </small>
              {airPlugin?.lastSyncError && (
                <small className="block truncate text-amber-400">
                  Last sync failed: {airPlugin.lastSyncError}
                </small>
              )}
            </span>
            {status?.canConfigure && (
              <div className="flex items-center gap-1.5">
                {airPlugin?.connected ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={working || airSyncing}
                      onClick={() => void syncAirPluginNow(airPlugin.id)}
                    >
                      <RefreshCw size={13} className={airSyncing ? 'animate-spin' : ''} />
                      {airSyncing ? 'Syncing…' : 'Sync now'}
                    </Button>
                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          aria-label="Actions for AIR Voice"
                          className="m-0! flex size-8 items-center justify-center rounded-md border-0! bg-transparent! p-0! text-[var(--muted-foreground)] hover:bg-white/5! hover:text-[var(--text)]!"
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
                          <button type="button" onClick={openAirDialog}>
                            Configure
                          </button>
                          <button
                            type="button"
                            disabled={airSyncing}
                            onClick={() => void syncAirPluginNow(airPlugin.id)}
                          >
                            Sync models now
                          </button>
                          <button
                            type="button"
                            onClick={() => void disconnectAirPlugin(airPlugin.id)}
                          >
                            Disconnect
                          </button>
                        </PopoverContent>
                      </PopoverPortal>
                    </Popover>
                  </>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={working}
                    onClick={openAirDialog}
                  >
                    Connect
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      <VoicePlayground
        inputProviders={inputProviders}
        outputProviders={outputProviders}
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
                <AllowInsecureCertsCheckbox
                  checked={inputAllowInsecureCerts}
                  onChange={setInputAllowInsecureCerts}
                />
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
                onChange={(e) => {
                  const nextType = e.target.value as 'browser' | 'wyoming' | 'openai' | 'gemini';
                  setOutputType(nextType);
                  if (nextType === 'gemini') {
                    if (!outputModel.trim()) setOutputModel(GEMINI_TTS_MODELS[0]);
                    if (!outputVoice.trim()) setOutputVoice(GEMINI_TTS_VOICES[0]);
                  }
                }}
              >
                <option value="browser">Browser speech</option>
                <option value="wyoming">Wyoming</option>
                <option value="openai">OpenAI-compatible</option>
                <option value="gemini">Gemini TTS</option>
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
                <AllowInsecureCertsCheckbox
                  checked={outputAllowInsecureCerts}
                  onChange={setOutputAllowInsecureCerts}
                />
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
            {outputType === 'gemini' && (
              <>
                <label className="block space-y-1">
                  <span>Model ID</span>
                  <Input
                    list="gemini-tts-models"
                    value={outputModel}
                    placeholder={GEMINI_TTS_MODELS[0]}
                    onChange={(e) => setOutputModel(e.target.value)}
                  />
                  <datalist id="gemini-tts-models">
                    {GEMINI_TTS_MODELS.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                </label>
                <label className="block space-y-1">
                  <span>Voice</span>
                  <select
                    value={outputVoice || GEMINI_TTS_VOICES[0]}
                    onChange={(e) => setOutputVoice(e.target.value)}
                  >
                    {outputVoice && !(GEMINI_TTS_VOICES as readonly string[]).includes(outputVoice) && (
                      <option value={outputVoice}>{outputVoice}</option>
                    )}
                    {GEMINI_TTS_VOICES.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span>API key</span>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={outputApiKey}
                    placeholder={outputHasKey && !outputClearKey ? 'Key saved' : 'AIza...'}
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
                <label className="block space-y-1">
                  <span>Base URL (optional)</span>
                  <Input
                    value={outputBaseUrl}
                    placeholder="https://generativelanguage.googleapis.com"
                    onChange={(e) => setOutputBaseUrl(e.target.value)}
                  />
                </label>
                <AllowInsecureCertsCheckbox
                  checked={outputAllowInsecureCerts}
                  onChange={setOutputAllowInsecureCerts}
                />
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
                      : outputType === 'gemini'
                        ? !outputModel.trim() || ((!outputHasKey || outputClearKey) && !outputApiKey.trim())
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

      <Dialog open={airDialogOpen} onOpenChange={setAirDialogOpen}>
        <DialogPortal>
          <DialogOverlay className="overlay nested-overlay" />
          <DialogContent className="modal nested-dialog space-y-3" aria-describedby={undefined}>
            <DialogTitle>
              {airPlugin?.connected ? 'Configure AIR Voice' : 'Connect AIR Voice'}
            </DialogTitle>
            <p className="text-xs text-[var(--muted-foreground)]">
              Connect an AIR server to automatically import its transcription (input) and speech
              (output) models and keep them periodically synced.
            </p>
            <label className="block space-y-1">
              <span>Base URL</span>
              <Input
                value={airBaseUrl}
                placeholder="http://localhost:1235"
                onChange={(e) => setAirBaseUrl(e.target.value)}
              />
            </label>
            <AllowInsecureCertsCheckbox
              checked={airAllowInsecureCerts}
              onChange={setAirAllowInsecureCerts}
            />
            <label className="block space-y-1">
              <span>API key (optional)</span>
              <Input
                type="password"
                autoComplete="new-password"
                value={airApiKey}
                placeholder={airHasKey && !airClearKey ? 'Key saved' : 'Leave blank if auth is disabled'}
                onChange={(e) => {
                  setAirApiKey(e.target.value);
                  setAirClearKey(false);
                }}
              />
            </label>
            {airHasKey && !airClearKey && (
              <Button type="button" variant="outline" size="sm" onClick={() => setAirClearKey(true)}>
                Clear saved key
              </Button>
            )}
            {airTestNotice && (
              <p role="status" className="text-xs text-[var(--muted-foreground)]">
                {airTestNotice}
              </p>
            )}
            <div className="flex items-center justify-between gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={airTesting || airConnecting || !airBaseUrl.trim()}
                onClick={() => void testAirConnection()}
              >
                {airTesting ? 'Testing…' : 'Test connection'}
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setAirDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={airConnecting || airTesting || !airBaseUrl.trim()}
                  onClick={() => void connectAirPlugin()}
                >
                  {airConnecting
                    ? 'Connecting…'
                    : airPlugin?.connected
                      ? 'Save & Sync'
                      : 'Connect'}
                </Button>
              </div>
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>

      <Dialog open={pipelineDialogOpen} onOpenChange={setPipelineDialogOpen}>
        <DialogPortal>
          <DialogOverlay className="overlay nested-overlay" />
          <DialogContent className="modal nested-dialog max-w-xl space-y-3" aria-describedby={undefined}>
            <DialogTitle>
              {editingPipelineId ? 'Edit voice pipeline' : 'Add voice pipeline'}
            </DialogTitle>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span>Pipeline name</span>
                <Input
                  value={pipelineName}
                  placeholder="Natural Read Aloud"
                  onChange={(e) => setPipelineName(e.target.value)}
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span>Target Voice Output</span>
                <select
                  value={pipelineOutputId}
                  onChange={(e) => setPipelineOutputId(e.target.value)}
                >
                  {outputProviders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-xs">
              <span>Voice override (optional)</span>
              <Input
                value={pipelineVoice}
                placeholder="Leave blank to use output provider default"
                onChange={(e) => setPipelineVoice(e.target.value)}
              />
            </label>

            <div className="rounded-lg border border-[var(--border)] bg-[var(--card)]/40 p-3">
              <InternalGenerationJobEditor
                title="TTS Cleanup Pass"
                toggleLabel="Enable cleanup"
                value={pipelineCleanup}
                defaultPrompt={DEFAULT_TTS_CLEANUP_PROMPT}
                directProviders={directProviders.filter((dp) => dp.kind === 'openai')}
                harnesses={harnesses}
                onChange={setPipelineCleanup}
              />
            </div>

            {pipelineCleanup.enabled && (
              <div className="space-y-2 rounded-lg border border-dashed border-[var(--border)] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Test cleanup pass</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={cleanupTestBusy || !cleanupSample.trim()}
                    onClick={() => void runCleanupTest()}
                  >
                    {cleanupTestBusy ? 'Testing…' : 'Run test'}
                  </Button>
                </div>
                <textarea
                  rows={2}
                  className="w-full rounded border border-[var(--border)] bg-[var(--bg)] p-2 text-xs"
                  value={cleanupSample}
                  onChange={(e) => setCleanupSample(e.target.value)}
                />
                {cleanupTestResult && (
                  <div className="rounded bg-[var(--card)] p-2 text-xs space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                      <span>
                        {cleanupTestResult.usedFallback ? 'Fallback (original text)' : 'Cleaned spoken text'}
                      </span>
                      <span>{cleanupTestResult.latencyMs} ms</span>
                    </div>
                    <p>{cleanupTestResult.cleanedText}</p>
                    {cleanupTestResult.error && (
                      <p className="text-[11px] text-amber-400">{cleanupTestResult.error}</p>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setPipelineDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="button" disabled={working} onClick={() => void savePipelineDialog()}>
                Save pipeline
              </Button>
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>
      </TabsContent>
    </Tabs>
  );
}
