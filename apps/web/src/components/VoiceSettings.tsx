import { useEffect, useState } from 'react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { speechSupported, useDictation, useSpeech, voicePreference, voiceRequest, type VoiceSettings as Settings, type VoiceStatus } from '../lib/voice';

export function VoiceSettings() {
  const [status, setStatus] = useState<VoiceStatus>();
  const [settings, setSettings] = useState<Settings>({ provider: 'off' });
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [testText, setTestText] = useState('');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voice, setVoice] = useState(() => localStorage.getItem(voicePreference) ?? '');
  const dictation = useDictation(setTestText, 10);
  const speech = useSpeech();
  const dirty = JSON.stringify(settings) !== JSON.stringify(status?.settings ?? { provider: 'off' });

  async function load() {
    const result = await voiceRequest<VoiceStatus>('settings');
    setStatus(result);
    setSettings(result.settings ?? { provider: 'off' });
  }
  useEffect(() => { void load().catch((error) => setNotice(error.message)); }, []);
  useEffect(() => {
    if (!speechSupported) return;
    const refresh = () => setVoices(speechSynthesis.getVoices());
    refresh();
    speechSynthesis.addEventListener('voiceschanged', refresh);
    return () => speechSynthesis.removeEventListener('voiceschanged', refresh);
  }, []);

  async function run(action: 'save' | 'test') {
    setWorking(true);
    setNotice('');
    try {
      if (action === 'save') {
        await voiceRequest('settings', { method: 'PUT', body: JSON.stringify(settings) });
        window.dispatchEvent(new Event('erneste:voice-settings'));
        await load();
        setNotice('Voice input settings saved.');
      } else {
        const result = await voiceRequest<{ models?: string[] }>('test', { method: 'POST' });
        setModels(result.models ?? []);
        setNotice(result.models ? 'Wyoming responded to model discovery.' : 'The provider accepted a silent test clip.');
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Voice request failed.');
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3>Voice input</h3>
        {status?.enabled && <p>Finished recordings are sent to the configured transcription provider.</p>}
        {status && !status.canConfigure && <p>{status.enabled ? 'Dictation is enabled.' : 'Dictation is disabled.'} Input providers are managed by the operator.</p>}
        {status?.canConfigure && (
          <fieldset className="space-y-2" disabled={working || dictation.state !== 'idle'}>
            <label>Provider
              <select value={settings.provider} onChange={(event) => {
                setModels([]);
                setSettings(event.target.value === 'openai' ? { provider: 'openai', baseUrl: '', model: '' }
                  : event.target.value === 'wyoming' ? { provider: 'wyoming', host: '', port: 10300 }
                  : { provider: 'off' });
              }}>
                <option value="off">Disabled</option>
                <option value="openai">OpenAI-compatible</option>
                <option value="wyoming">Wyoming</option>
              </select>
            </label>
            {settings.provider === 'openai' && <>
              <label>Base URL<Input value={settings.baseUrl} onChange={(event) => setSettings({ ...settings, baseUrl: event.target.value })} /></label>
              <label>Model ID<Input value={settings.model} onChange={(event) => setSettings({ ...settings, model: event.target.value })} /></label>
              <p>For AIR with Parakeet Ultra, enter your AIR server URL and the model ID configured there.</p>
              <label>API key (optional)<Input type="password" autoComplete="new-password" value={settings.apiKey ?? ''} placeholder={settings.hasKey ? 'Key saved' : ''} onChange={(event) => setSettings({ ...settings, apiKey: event.target.value || undefined })} /></label>
              {settings.hasKey && <Button onClick={() => setSettings({ ...settings, apiKey: '', hasKey: false })}>Clear saved key</Button>}
            </>}
            {settings.provider === 'wyoming' && <>
              <label>Host<Input value={settings.host} onChange={(event) => { setModels([]); setSettings({ ...settings, host: event.target.value, model: undefined }); }} /></label>
              <label>Port<Input type="number" min={1} max={65535} value={settings.port || ''} onChange={(event) => { setModels([]); setSettings({ ...settings, port: Number(event.target.value), model: undefined }); }} /></label>
              <label>Model
                <select value={settings.model ?? ''} onChange={(event) => setSettings({ ...settings, model: event.target.value || undefined })}>
                  <option value="">Automatic{models.length === 1 ? ' · ' + models[0] : ''}</option>
                  {Array.from(new Set([...(settings.model ? [settings.model] : []), ...models])).map((model) => <option key={model}>{model}</option>)}
                </select>
              </label>
            </>}
            <Button disabled={!dirty} onClick={() => void run('save')}>Save input settings</Button>{' '}
            <Button disabled={dirty || !status.enabled} onClick={() => void run('test')}>Test connection</Button>
          </fieldset>
        )}
        {status?.enabled && !dirty && (
          <Button disabled={working || !dictation.supported || ['permission', 'loading'].includes(dictation.state)}
            onClick={() => { setNotice(''); setTestText(''); void dictation.toggle(); }}>
            {{ idle: 'Record a test clip', permission: 'Waiting for microphone permission…', recording: 'Finish test clip', loading: 'Transcribing…' }[dictation.state]}
          </Button>
        )}
        {status?.enabled && !dictation.supported && <p>Microphone recording requires a supported browser and a secure connection.</p>}
        <p role="status">{notice || dictation.error || testText}</p>
      </section>
      <section className="space-y-2">
        <h3>Voice output</h3>
        {speechSupported ? <>
          <label>Browser voice
            <select value={voices.some((item) => item.voiceURI === voice) ? voice : ''} onChange={(event) => {
              setVoice(event.target.value);
              localStorage.setItem(voicePreference, event.target.value);
            }}>
              <option value="">Automatic (local voices only)</option>
              {voices.map((item) => <option key={item.voiceURI} value={item.voiceURI}>{item.name} ({item.lang}){item.localService ? '' : ' — remote'}</option>)}
            </select>
          </label>
          <p>Remote voices may send text to a speech service.</p>
          <Button onClick={() => speech.active ? speech.stop() : speech.speak('This is a preview of your Erneste voice.')}>{speech.active ? 'Stop preview' : 'Preview voice'}</Button>
          {speech.error && <p role="status">{speech.error}</p>}
        </> : <p>Speech playback is unavailable in this browser.</p>}
      </section>
    </div>
  );
}
