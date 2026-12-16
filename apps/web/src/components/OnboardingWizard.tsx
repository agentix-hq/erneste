import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { ernesteApi } from '../lib/api';
import { enableDemoMode } from '../lib/demo-mode';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { HatIcon } from './HatIcon';
import type { HarnessType } from '../../../../packages/acp-bridge/src/types';

const setupSteps = ['Account', 'Password', 'Harness', 'Tools'] as const;
type Step = 1 | 2 | 3 | 4;

export function OnboardingWizard({
  hasOwner,
  signedIn,
  onComplete,
  initialStep,
  onClose,
}: {
  hasOwner: boolean;
  signedIn: boolean;
  onComplete: () => void;
  initialStep?: Step;
  onClose?: () => void;
}) {
  const [step, setStep] = useState<Step>(initialStep ?? (signedIn ? 3 : 1));
  const [mode, setMode] = useState<'signIn' | 'signUp'>(hasOwner && !onClose ? 'signIn' : 'signUp');
  const signIn = mode === 'signIn';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Owner account
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeatPassword, setRepeatPassword] = useState('');

  // Harness & fx provider
  const [harness, setHarness] = useState<HarnessType>('antigravity');
  const [apiKey, setApiKey] = useState('');
  const [fxProviderName, setFxProviderName] = useState('LM Studio (Local)');
  const [fxBaseUrl, setFxBaseUrl] = useState('http://brique-de-gaming:1234/v1');
  const [loginStatus, setLoginStatus] = useState('');

  // Search & Migration
  const [registrySource, setRegistrySource] = useState('');
  const [openWebUiJson, setOpenWebUiJson] = useState('');
  const [replaceDefaults, setReplaceDefaults] = useState(true);
  const [importNotice, setImportNotice] = useState('');

  useEffect(() => {
    if (!onClose) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose?.();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  function switchAuthMode(nextMode: 'signIn' | 'signUp') {
    setMode(nextMode);
    setStep(1);
    setError('');
    setPassword('');
    setRepeatPassword('');
  }

  async function submitAccount() {
    setError('');
    if (step === 1 && !signIn) {
      setStep(2);
      return;
    }
    if (!signIn && password !== repeatPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (onClose) {
      setStep(3);
      return;
    }
    setBusy(true);
    try {
      if (!signIn) {
        await ernesteApi.auth.signUp({
          name: name.trim() || 'Owner',
          email: email.trim(),
          password,
        });
        setStep(3);
      } else {
        await ernesteApi.auth.signIn({ email: email.trim(), password });
        const status = await ernesteApi.onboarding.status();
        if (status.completed) {
          onComplete();
        } else {
          setStep(3);
        }
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitTestLogin() {
    setError('');
    setBusy(true);
    try {
      const credentials = {
        email: 'default@erneste.local',
        password: 'erneste-default-dev-password',
      };
      if (!hasOwner) {
        await ernesteApi.auth.signUp({ ...credentials, name: 'Default User' });
        setStep(3);
      } else {
        await ernesteApi.auth.signIn(credentials);
        const status = await ernesteApi.onboarding.status();
        if (status.completed) onComplete();
        else setStep(3);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function runHarnessLogin() {
    setError('');
    setBusy(true);
    try {
      if (harness === 'fx') {
        await ernesteApi.sandboxes.addFxProvider({
          name: fxProviderName.trim() || 'Custom Provider',
          baseUrl: fxBaseUrl.trim(),
          apiKey: apiKey.trim() || undefined,
        });
      }
      const res = await ernesteApi.sandboxes.login(
        harness,
        apiKey.trim() || undefined,
      );
      setLoginStatus(
        typeof res === 'object' && res && 'message' in res
          ? String((res as { message?: string }).message)
          : `${harness} login started.`,
      );
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function finishOnboarding() {
    setError('');
    setBusy(true);
    try {
      if (registrySource.trim()) {
        const { registry } = await ernesteApi.registries.create({
          name: 'Subpolar Registry',
          source: registrySource.trim(),
        });
        await ernesteApi.registries.sync(registry.id);
      }
      if (openWebUiJson.trim()) {
        const parsed = JSON.parse(openWebUiJson);
        const models = Array.isArray(parsed) ? parsed : (parsed.models ?? []);
        const res = await ernesteApi.agents.importOpenWebUI(
          models,
          replaceDefaults,
        );
        setImportNotice(
          `Imported ${res.imported.length} agents (skipped ${res.skipped.length}).`,
        );
      }
      await ernesteApi.onboarding.complete();
      onComplete();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="onboarding-page">
      <svg className="onboarding-waves" aria-hidden="true" viewBox="0 0 1440 900" preserveAspectRatio="none">
        {Array.from({ length: 28 }, (_, i) => (
          <path
            key={i}
            d={`M -50 ${220 + i * 18} C 270 ${40 + i * 22}, 170 ${780 + i * 7}, 720 680 S 1150 ${100 + i * 22}, 1490 ${260 + i * 12}`}
          />
        ))}
      </svg>
      <section className="onboarding-content">
        <header className="onboarding-header">
          <div className="onboarding-logo">
            <HatIcon color="#e1784a" glyph="mustache" size={34} />
            <span>Erneste</span>
          </div>
          {(!signIn || step >= 3) && (
            <div className="onboarding-progress" aria-label={`Setup step ${signIn && step > 1 ? step - 1 : step} of ${signIn ? 3 : 4}`}>
              {setupSteps.map((label, index) => {
                const n = (index + 1) as Step;
                if (signIn && n === 2) return null;
                const current = step === n ? 'step' : undefined;
                return onClose ? (
                  <button
                    key={label}
                    type="button"
                    disabled={busy}
                    aria-current={current}
                    onClick={() => {
                      setError('');
                      setStep(n);
                    }}
                  >
                    {label}
                  </button>
                ) : (
                  <span key={label} aria-current={current}>{label}</span>
                );
              })}
            </div>
          )}
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Close onboarding">
              <X size={18} />
            </button>
          )}
        </header>
        <div key={step} className="onboarding-stage">
          {error && (
            <div role="alert" className="onboarding-error">
              {error}
            </div>
          )}

          {(step === 1 || step === 2) && (
            <form
              className="onboarding-form"
              onSubmit={(e) => {
                e.preventDefault();
                void submitAccount();
              }}
            >
              <div>
                <h1 className="onboarding-title">
                  {signIn ? 'Sign in to Erneste' : step === 1 ? 'Create account' : 'Choose password'}
                </h1>
                <p className="onboarding-description">
                  {signIn
                    ? 'Sign in with your owner account to continue.'
                    : onClose
                      ? 'Preview only. Your account will stay unchanged.'
                      : step === 1
                        ? 'Welcome to Erneste. Start with your name and email.'
                        : `Set a password for ${email}.`}
                </p>
              </div>
              {step === 1 && !signIn && (
                <label className="onboarding-field">
                  Name
                  <Input
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    className="onboarding-input"
                    required={!onClose}
                  />
                </label>
              )}
              {step === 1 && (
                <label className="onboarding-field">
                  Email
                  <Input
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@home.lab"
                    className="onboarding-input"
                    required={!onClose}
                  />
                </label>
              )}
              {(signIn || step === 2) && (
                <label className="onboarding-field">
                  Password
                  <Input
                    type="password"
                    autoComplete={signIn ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="onboarding-input"
                    required={!onClose}
                  />
                </label>
              )}
              {step === 2 && (
                <label className="onboarding-field">
                  Confirm password
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={repeatPassword}
                    onChange={(e) => setRepeatPassword(e.target.value)}
                    className="onboarding-input"
                    required={!onClose}
                  />
                </label>
              )}
              <Button type="submit" className="onboarding-submit" disabled={busy}>
                {busy ? 'Working…' : signIn ? 'Sign in →' : step === 1 || onClose ? 'Continue →' : 'Create account →'}
              </Button>
              {step === 2 && (
                <button type="button" disabled={busy} onClick={() => {
                  setError('');
                  setStep(1);
                }}>
                  ← Back
                </button>
              )}
              <p className="onboarding-switch">
                {signIn ? (
                  <>
                    Don&apos;t have an account?{' '}
                    <button
                      type="button"
                      className="onboarding-switch-link"
                      disabled={busy}
                      onClick={() => switchAuthMode('signUp')}
                    >
                      Sign up
                    </button>
                  </>
                ) : (
                  <>
                    Already have an account?{' '}
                    <button
                      type="button"
                      className="onboarding-switch-link"
                      disabled={busy}
                      onClick={() => switchAuthMode('signIn')}
                    >
                      Sign in
                    </button>
                  </>
                )}
              </p>
              {import.meta.env?.DEV && step === 1 && !onClose && (
                <div className="onboarding-dev-login">
                  <div className="onboarding-dev-divider">
                    <span />
                    local development
                    <span />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    className="onboarding-submit"
                    disabled={busy}
                    onClick={() => void submitTestLogin()}
                  >
                    {busy ? 'Working…' : 'Continue as Default User'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="onboarding-submit mt-2"
                    disabled={busy}
                    onClick={() => {
                      enableDemoMode();
                      onComplete();
                    }}
                  >
                    Continue in Demo Mode (no backend)
                  </Button>
                </div>
              )}
            </form>
          )}

          {step === 3 && (
            <div className="onboarding-form">
              <div>
                <h1 className="onboarding-title">
                  Connect First Harness
                </h1>
                <p className="onboarding-description">
                  Choose a Harness to sign in, or select fx for a custom OpenAI-compatible API.
                </p>
              </div>
              <div className="onboarding-harnesses">
                {(
                  [
                    { id: 'antigravity', label: 'agy', subtitle: 'Antigravity' },
                    { id: 'opencode', label: 'opencode', subtitle: 'OpenCode' },
                    { id: 'codex', label: 'codex', subtitle: 'OpenAI Codex' },
                    { id: 'claude', label: 'claude', subtitle: 'Claude Code' },
                    { id: 'pi', label: 'pi', subtitle: 'Pi' },
                    { id: 'fx', label: 'fx', subtitle: 'Custom API' },
                  ] as const satisfies ReadonlyArray<{
                    id: HarnessType;
                    label: string;
                    subtitle: string;
                  }>
                ).map(({ id, label, subtitle }) => (
                  <button
                    key={id}
                    type="button"
                    disabled={busy}
                    aria-pressed={harness === id}
                    onClick={() => {
                      if (harness === id) return;
                      setHarness(id);
                      setApiKey('');
                      setLoginStatus('');
                      setError('');
                    }}
                  >
                    <strong>{label}</strong>
                    <span>{subtitle}</span>
                  </button>
                ))}
              </div>

              {harness === 'fx' && (
                <div className="space-y-2.5 onboarding-stage">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#c85a32]">
                    fx Provider + Login
                  </div>
                  <Input
                    aria-label="fx provider name"
                    placeholder="Provider name (e.g. LM Studio)"
                    value={fxProviderName}
                    onChange={(e) => setFxProviderName(e.target.value)}
                  />
                  <Input
                    aria-label="fx provider base URL"
                    placeholder="Base URL (e.g. http://brique-de-gaming:1234/v1)"
                    value={fxBaseUrl}
                    onChange={(e) => setFxBaseUrl(e.target.value)}
                  />
                </div>
              )}

              <Input
                type="password"
                aria-label="API Key (optional)"
                placeholder="API key (optional for no-browser / local login)"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />

              <Button
                type="button"
                variant="secondary"
                className="w-full"
                disabled={busy}
                onClick={() => void runHarnessLogin()}
              >
                {harness === 'fx'
                  ? 'Add fx Provider & Run Login'
                  : `Run ${harness} Login`}
              </Button>

              {loginStatus && (
                <p className="text-xs text-emerald-400">
                  {loginStatus}
                </p>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  className="text-xs text-[#bcb5ac] hover:text-[#faf8f5]"
                  disabled={busy} onClick={() => { setError(''); setStep(4); }}
                >
                  Skip for now
                </button>
                <Button type="button" disabled={busy} onClick={() => { setError(''); setStep(4); }}>
                  Continue →
                </Button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="onboarding-form">
              <div>
                <h1 className="onboarding-title">
                  Tools &amp; Migration
                </h1>
                <p className="onboarding-description">
                  Optionally sync a Subpolar plugin registry or import your Open
                  WebUI agents.
                </p>
              </div>

              <label className="onboarding-field">
                Subpolar Plugin Registry (optional)
                <Input
                  placeholder="Local path or https://.../catalog.json"
                  value={registrySource}
                  onChange={(e) => setRegistrySource(e.target.value)}
                />
              </label>

              <label className="onboarding-field">
                Import Open WebUI Agents JSON (optional)
                <Textarea
                  rows={4}
                  placeholder="Paste Open WebUI models export JSON..."
                  value={openWebUiJson}
                  onChange={(e) => setOpenWebUiJson(e.target.value)}
                />
              </label>

              <label className="flex items-center gap-2 text-xs text-[#a8a29e]">
                <input
                  type="checkbox"
                  checked={replaceDefaults}
                  onChange={(e) => setReplaceDefaults(e.target.checked)}
                />
                Replace default seeded agents on import
              </label>

              {importNotice && (
                <p className="text-xs text-emerald-400">{importNotice}</p>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  className="text-xs text-[#bcb5ac] hover:text-[#faf8f5]"
                  disabled={busy}
                  onClick={() => {
                    if (onClose) {
                      onClose();
                      return;
                    }
                    void ernesteApi.onboarding.complete().then(onComplete);
                  }}
                >
                  Skip for now
                </button>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void finishOnboarding()}
                >
                  {busy ? 'Finishing…' : 'Finish & Open Erneste'}
                </Button>
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
