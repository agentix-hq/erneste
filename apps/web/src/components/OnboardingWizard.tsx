import { useState } from 'react';
import { ernesteApi } from '../lib/api';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { HatIcon } from './HatIcon';
import type { HarnessType } from '../../../../packages/acp-bridge/src/types';

export function OnboardingWizard({
  hasOwner,
  signedIn,
  onComplete,
}: {
  hasOwner: boolean;
  signedIn: boolean;
  onComplete: () => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(signedIn ? 2 : 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Step 1: Owner Account
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeatPassword, setRepeatPassword] = useState('');

  // Step 2: Harness & fx provider
  const [harness, setHarness] = useState<HarnessType>('antigravity');
  const [apiKey, setApiKey] = useState('');
  const [fxProviderName, setFxProviderName] = useState('LM Studio (Local)');
  const [fxBaseUrl, setFxBaseUrl] = useState('http://brique-de-gaming:1234/v1');
  const [loginStatus, setLoginStatus] = useState('');

  // Step 3: Search & Migration
  const [registrySource, setRegistrySource] = useState('');
  const [openWebUiJson, setOpenWebUiJson] = useState('');
  const [replaceDefaults, setReplaceDefaults] = useState(true);
  const [step3Notice, setStep3Notice] = useState('');

  async function submitStep1() {
    setError('');
    if (!hasOwner && password !== repeatPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      if (!hasOwner) {
        await ernesteApi.auth.signUp({
          name: name.trim() || 'Owner',
          email: email.trim(),
          password,
        });
        setStep(2);
      } else {
        await ernesteApi.auth.signIn({ email: email.trim(), password });
        const status = await ernesteApi.onboarding.status();
        if (status.completed) {
          onComplete();
        } else {
          setStep(2);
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
        setStep(2);
      } else {
        await ernesteApi.auth.signIn(credentials);
        const status = await ernesteApi.onboarding.status();
        if (status.completed) onComplete();
        else setStep(2);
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
        setStep3Notice(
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
      <section className="onboarding-card">
        <div className="onboarding-header">
          <div className="onboarding-logo">
            <HatIcon color="var(--accent)" glyph="mustache" size={34} />
            <span>Erneste</span>
          </div>
          {step > 1 && (
            <div className="onboarding-progress" aria-label={`Setup step ${step} of 3`}>
              {[1, 2, 3].map((n) => (
                <span
                  key={n}
                  className="onboarding-progress-step"
                  style={{
                    background:
                      n < step ? 'var(--success)' : n === step ? 'var(--accent)' : 'var(--border)',
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {error && (
          <div className="onboarding-error" role="alert">
            {error}
          </div>
        )}

        {step === 1 && (
          <form
            className="onboarding-form"
            onSubmit={(e) => {
              e.preventDefault();
              void submitStep1();
            }}
          >
            <div>
              <h1 className="onboarding-title">
                {hasOwner ? 'Sign in to Erneste' : 'Welcome to Erneste'}
              </h1>
              <p className="onboarding-description">
                {hasOwner
                  ? 'Sign in with your owner account to continue.'
                  : 'Create your single-operator owner account to secure your harnesses and MCP Gateway.'}
              </p>
            </div>
            {!hasOwner && (
              <label className="onboarding-field">
                Name
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Andrew"
                  className="onboarding-input"
                  required
                />
              </label>
            )}
            <label className="onboarding-field">
              Email
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@home.lab"
                  className="onboarding-input"
                required
              />
            </label>
            <label className="onboarding-field">
              Password
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                  className="onboarding-input"
                required
              />
            </label>
            {!hasOwner && (
              <label className="onboarding-field">
                Repeat password
                <Input
                  type="password"
                  value={repeatPassword}
                  onChange={(e) => setRepeatPassword(e.target.value)}
                  className="onboarding-input"
                  required
                />
              </label>
            )}
            <Button type="submit" className="onboarding-submit" disabled={busy}>
              {busy
                ? 'Working…'
                : hasOwner
                  ? 'Sign In →'
                  : 'Create Owner Account →'}
            </Button>
            {import.meta.env.DEV && (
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
              </div>
            )}
          </form>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div>
              <h1 className="onboarding-title">
                Connect First Harness
              </h1>
              <p className="onboarding-description">
                Authenticate a sandboxed harness natively (ToS-compliant). Select{' '}
                <code>fx</code> to add a custom OpenAI-compatible provider &amp;
                login.
              </p>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {(['antigravity', 'opencode', 'codex', 'fx'] as HarnessType[]).map(
                (h) => (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={harness === h}
                    onClick={() => setHarness(h)}
                    className={
                      'rounded-lg border px-2 py-2 text-xs font-medium transition-colors ' +
                      (harness === h
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]'
                        : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]')
                    }
                  >
                    {h === 'antigravity' ? 'agy' : h}
                  </button>
                ),
              )}
            </div>

            {harness === 'fx' && (
              <div className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--accent)]">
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
                  placeholder="Base URL (e.g. http://localhost:1234/v1)"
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
              <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-500 dark:text-emerald-300">
                {loginStatus}
              </p>
            )}

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                className="text-xs text-[var(--muted)] transition-colors hover:text-[var(--text)]"
                onClick={() => setStep(3)}
              >
                Skip for now
              </button>
              <Button type="button" onClick={() => setStep(3)}>
                Continue →
              </Button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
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

            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--muted)]">
              <input
                type="checkbox"
                className="accent-[var(--accent)]"
                checked={replaceDefaults}
                onChange={(e) => setReplaceDefaults(e.target.checked)}
              />
              Replace default seeded agents on import
            </label>

            {step3Notice && (
              <p role="status" className="text-xs text-emerald-500 dark:text-emerald-400">{step3Notice}</p>
            )}

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                className="text-xs text-[var(--muted)] transition-colors hover:text-[var(--text)]"
                disabled={busy}
                onClick={() =>
                  void ernesteApi.onboarding.complete().then(onComplete)
                }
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
      </section>
    </main>
  );
}
