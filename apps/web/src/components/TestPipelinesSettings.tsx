import { useEffect, useRef, useState } from 'react';
import { Play, CheckCircle2, RefreshCw, Upload, FileJson } from 'lucide-react';
import {
  ernesteApi,
  type ExpandedTestMatrixItem,
  type TestPipelineResultRow,
  type TestPipelineSummary,
  type TestSuiteV1,
} from '../lib/api';
import { Button } from './ui/button';
import { Badge } from './ui/badge';

const EXAMPLE_SUITE: TestSuiteV1 = {
  version: 1,
  name: 'Router Accuracy Benchmark',
  defaults: {
    model: 'qwen2.5:7b',
  },
  variants: [
    { id: 'baseline' },
    {
      id: 'strict-instructions',
      modifiedPrompt: 'Select the single best specialist agent for the user prompt.',
    },
  ],
  set: [
    {
      id: 'ts-bugfix',
      prompt: 'Fix the race condition in the WebSocket reconnect handler.',
      expectAgent: 'engineer',
    },
    {
      id: 'release-notes',
      prompt: 'Draft release notes summarizing the latest API changes.',
      expectAgent: 'writer',
    },
  ],
};

type RecentRun = {
  id: string;
  suiteName: string;
  status: string;
  summary: TestPipelineSummary;
  createdAt: string;
  finishedAt: string | null;
};

type ActiveRunView = {
  run: {
    id: string;
    suiteName: string;
    status: string;
    createdAt: string;
    finishedAt?: string | null;
  };
  summary: TestPipelineSummary;
  results: TestPipelineResultRow[];
};

function outcomeBadgeClass(outcome: string): string {
  switch (outcome) {
    case 'pass':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'wrong_agent':
      return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
    case 'no_match':
      return 'border-orange-500/40 bg-orange-500/15 text-orange-300';
    case 'error':
      return 'border-red-500/40 bg-red-500/15 text-red-300';
    default:
      return '';
  }
}

function formatDate(value?: string | null): string {
  return value ? new Date(value).toLocaleString() : '—';
}

export function TestPipelinesSettings() {
  const [suiteText, setSuiteText] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [validatedSuite, setValidatedSuite] = useState<TestSuiteV1 | null>(null);
  const [expandedMatrix, setExpandedMatrix] = useState<ExpandedTestMatrixItem[]>([]);
  const [validating, setValidating] = useState(false);
  const [running, setRunning] = useState(false);
  const [rerunningId, setRerunningId] = useState<string | null>(null);
  const [loadingRunId, setLoadingRunId] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [recentRuns, setRecentRuns] = useState<RecentRun[]>([]);
  const [activeRun, setActiveRun] = useState<ActiveRunView | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function loadRecentRuns() {
    try {
      const res = await ernesteApi.testPipelines.listRuns();
      setRecentRuns(res.runs ?? []);
    } catch {
      // ignore initial load error if endpoint unavailable
    }
  }

  useEffect(() => {
    void loadRecentRuns();
  }, []);

  function parseSuiteInput(): unknown | null {
    setParseError(null);
    setValidationErrors([]);
    setRunError(null);
    const trimmed = suiteText.trim();
    if (!trimmed) {
      setParseError('Paste a JSON test suite or upload a .json file first.');
      return null;
    }
    try {
      return JSON.parse(trimmed) as unknown;
    } catch (err) {
      setParseError(`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  async function handleValidate() {
    const parsed = parseSuiteInput();
    if (!parsed) return;
    setValidating(true);
    try {
      const res = await ernesteApi.testPipelines.validate(parsed);
      if (!res.valid) {
        setValidatedSuite(null);
        setExpandedMatrix([]);
        setValidationErrors(res.errors?.length ? res.errors : ['Suite validation failed.']);
        return;
      }
      setValidatedSuite(res.suite ?? null);
      setExpandedMatrix(res.expanded ?? []);
    } catch (err) {
      setValidationErrors([err instanceof Error ? err.message : String(err)]);
      setValidatedSuite(null);
      setExpandedMatrix([]);
    } finally {
      setValidating(false);
    }
  }

  async function handleRun() {
    const parsed = parseSuiteInput();
    if (!parsed) return;
    setRunning(true);
    setRunError(null);
    try {
      let suiteToRun = validatedSuite;
      if (!suiteToRun) {
        const v = await ernesteApi.testPipelines.validate(parsed);
        if (!v.valid || !v.suite) {
          setValidationErrors(v.errors?.length ? v.errors : ['Suite validation failed.']);
          return;
        }
        suiteToRun = v.suite;
        setValidatedSuite(v.suite);
        setExpandedMatrix(v.expanded ?? []);
      }
      const res = await ernesteApi.testPipelines.run(suiteToRun);
      setActiveRun({
        run: res.run,
        summary: res.summary,
        results: res.results,
      });
      await loadRecentRuns();
    } catch (err) {
      setRunError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  async function handleViewRun(id: string) {
    setLoadingRunId(id);
    setRunError(null);
    try {
      const res = await ernesteApi.testPipelines.getRun(id);
      setActiveRun({
        run: res.run,
        summary: res.summary,
        results: res.results,
      });
    } catch (err) {
      setRunError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingRunId(null);
    }
  }

  async function handleRerun(id: string) {
    setRerunningId(id);
    setRunError(null);
    try {
      const res = await ernesteApi.testPipelines.rerun(id);
      setActiveRun({
        run: res.run,
        summary: res.summary,
        results: res.results,
      });
      await loadRecentRuns();
    } catch (err) {
      setRunError(err instanceof Error ? err.message : String(err));
    } finally {
      setRerunningId(null);
    }
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setSuiteText(typeof reader.result === 'string' ? reader.result : '');
      setValidatedSuite(null);
      setExpandedMatrix([]);
      setParseError(null);
      setValidationErrors([]);
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  function handleLoadExample() {
    setSuiteText(JSON.stringify(EXAMPLE_SUITE, null, 2));
    setValidatedSuite(null);
    setExpandedMatrix([]);
    setParseError(null);
    setValidationErrors([]);
    setRunError(null);
  }

  const activeVariantIds = activeRun?.summary.variants.map((v) => v.variantId) ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h3>Test Pipelines</h3>
        <p className="text-xs text-[var(--muted-foreground)]">
          Validate and run router evaluation suites across model and instruction variants, inspect side-by-side accuracy and latency, and rerun saved snapshots.
        </p>
      </div>

      {/* JSON Suite Editor */}
      <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--card)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium">Test Suite JSON (version 1)</span>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={handleFileUpload}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={14} className="mr-1.5" />
              Upload .json
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={handleLoadExample}
            >
              <FileJson size={14} className="mr-1.5" />
              Load Example Suite
            </Button>
          </div>
        </div>

        <textarea
          aria-label="Test suite JSON"
          rows={10}
          className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2 font-mono text-xs text-[var(--text)]"
          placeholder='{"version": 1, "name": "...", "variants": [...], "set": [...]}'
          value={suiteText}
          onChange={(e) => {
            setSuiteText(e.target.value);
            setValidatedSuite(null);
          }}
        />

        {parseError && (
          <p className="text-xs text-red-400">{parseError}</p>
        )}
        {validationErrors.length > 0 && (
          <div className="space-y-1 rounded-md border border-red-500/40 bg-red-500/10 p-2 text-xs text-red-300">
            {validationErrors.map((err, i) => (
              <div key={i}>{err}</div>
            ))}
          </div>
        )}
        {runError && (
          <p className="text-xs text-red-400">{runError}</p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={validating || running}
            onClick={() => void handleValidate()}
          >
            <CheckCircle2 size={14} className="mr-1.5" />
            {validating ? 'Validating…' : 'Validate & Preview Matrix'}
          </Button>
          <Button
            type="button"
            disabled={running || validating}
            onClick={() => void handleRun()}
          >
            <Play size={14} className="mr-1.5" />
            {running ? 'Running Pipeline…' : 'Run Pipeline'}
          </Button>
        </div>
      </div>

      {/* Expanded Matrix Preview */}
      {expandedMatrix.length > 0 && (
        <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--card)] p-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold">
              Expanded Matrix Preview ({expandedMatrix.length} runs)
            </h4>
            <Badge className="px-1.5 py-0 text-[10px]">Valid v1</Badge>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--muted-foreground)]">
                  <th className="py-1.5 pr-3">Variant</th>
                  <th className="py-1.5 pr-3">Case</th>
                  <th className="py-1.5 pr-3">Prompt</th>
                  <th className="py-1.5 pr-3">Expect Agent</th>
                  <th className="py-1.5 pr-3">Model / Preset</th>
                  <th className="py-1.5">Instructions Override</th>
                </tr>
              </thead>
              <tbody>
                {expandedMatrix.map((item) => (
                  <tr
                    key={`${item.variantId}:${item.caseId}`}
                    className="border-b border-[var(--border)]/60 align-top"
                  >
                    <td className="py-1.5 pr-3 font-mono">{item.variantId}</td>
                    <td className="py-1.5 pr-3 font-mono">{item.caseId}</td>
                    <td className="max-w-xs py-1.5 pr-3 truncate" title={item.prompt}>
                      {item.prompt}
                    </td>
                    <td className="py-1.5 pr-3 font-mono">{item.expectAgent}</td>
                    <td className="py-1.5 pr-3 font-mono text-[var(--muted-foreground)]">
                      {item.model || item.presetId || '—'}
                    </td>
                    <td
                      className="max-w-xs py-1.5 truncate text-[var(--muted-foreground)]"
                      title={item.modifiedPrompt || ''}
                    >
                      {item.modifiedPrompt || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Active Run Results */}
      {activeRun && (
        <div className="space-y-4 rounded-md border border-[var(--border)] bg-[var(--card)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold">
                Run Results: {activeRun.run.suiteName}
              </h4>
              <small className="text-[var(--muted-foreground)]">
                ID: <code>{activeRun.run.id}</code> · {formatDate(activeRun.run.createdAt)} ·{' '}
                {activeRun.summary.totalCases} total evaluations
              </small>
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={rerunningId === activeRun.run.id}
              onClick={() => void handleRerun(activeRun.run.id)}
            >
              <RefreshCw size={14} className="mr-1.5" />
              {rerunningId === activeRun.run.id ? 'Rerunning…' : 'Rerun from Snapshot'}
            </Button>
          </div>

          {/* Side-by-side Variant Comparison */}
          <div className="space-y-1.5">
            <h5 className="text-xs font-medium">Variant Comparison</h5>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--muted-foreground)]">
                    <th className="py-1.5 pr-3">Variant ID</th>
                    <th className="py-1.5 pr-3">Accuracy</th>
                    <th className="py-1.5 pr-3">Pass</th>
                    <th className="py-1.5 pr-3">Wrong Agent</th>
                    <th className="py-1.5 pr-3">No Match</th>
                    <th className="py-1.5 pr-3">Error</th>
                    <th className="py-1.5">Avg / p50 / p95 Latency</th>
                  </tr>
                </thead>
                <tbody>
                  {activeRun.summary.variants.map((v) => (
                    <tr
                      key={v.variantId}
                      className="border-b border-[var(--border)]/60"
                    >
                      <td className="py-1.5 pr-3 font-mono font-medium">{v.variantId}</td>
                      <td className="py-1.5 pr-3 font-mono">
                        {(v.accuracy * 100).toFixed(1)}%
                      </td>
                      <td className="py-1.5 pr-3 text-emerald-400">{v.pass}</td>
                      <td className="py-1.5 pr-3 text-amber-400">{v.wrongAgent}</td>
                      <td className="py-1.5 pr-3 text-orange-400">{v.noMatch}</td>
                      <td className="py-1.5 pr-3 text-red-400">{v.error}</td>
                      <td className="py-1.5 font-mono text-[var(--muted-foreground)]">
                        {v.avgLatencyMs}ms / {v.p50LatencyMs}ms / {v.p95LatencyMs}ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Per-Case Disagreements & Failures */}
          <div className="space-y-1.5">
            <h5 className="text-xs font-medium">
              Per-Case Disagreements &amp; Failures ({activeRun.summary.disagreements.length})
            </h5>
            {activeRun.summary.disagreements.length === 0 ? (
              <p className="text-xs text-[var(--muted-foreground)]">
                All cases passed with full agreement across variants.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[var(--muted-foreground)]">
                      <th className="py-1.5 pr-3">Case ID</th>
                      <th className="py-1.5 pr-3">Prompt</th>
                      <th className="py-1.5 pr-3">Expected</th>
                      {activeVariantIds.map((vid) => (
                        <th key={vid} className="py-1.5 pr-3 font-mono">
                          {vid}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeRun.summary.disagreements.map((d) => (
                      <tr
                        key={d.caseId}
                        className="border-b border-[var(--border)]/60 align-top"
                      >
                        <td className="py-1.5 pr-3 font-mono">{d.caseId}</td>
                        <td className="max-w-xs py-1.5 pr-3 truncate" title={d.prompt}>
                          {d.prompt}
                        </td>
                        <td className="py-1.5 pr-3 font-mono">{d.expectedAgent}</td>
                        {activeVariantIds.map((vid) => {
                          const cell = d.byVariant[vid];
                          if (!cell) {
                            return (
                              <td key={vid} className="py-1.5 pr-3 text-[var(--muted-foreground)]">
                                —
                              </td>
                            );
                          }
                          return (
                            <td key={vid} className="py-1.5 pr-3">
                              <div className="flex flex-col gap-1">
                                <span className="inline-flex items-center gap-1.5">
                                  <Badge
                                    className={`px-1.5 py-0 text-[10px] ${outcomeBadgeClass(cell.outcome)}`}
                                  >
                                    {cell.outcome}
                                  </Badge>
                                  <span className="font-mono">
                                    {cell.actualAgent || 'no_match'}
                                  </span>
                                </span>
                                <small className="font-mono text-[10px] text-[var(--muted-foreground)]">
                                  {cell.latencyMs}ms
                                  {cell.errorMessage ? ` · ${cell.errorMessage}` : ''}
                                </small>
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Recent Runs */}
      <div className="space-y-2">
        <h4 className="text-xs font-semibold">Recent Runs</h4>
        {recentRuns.length === 0 ? (
          <p className="text-xs text-[var(--muted-foreground)]">
            No pipeline runs recorded yet.
          </p>
        ) : (
          <div className="space-y-1.5">
            {recentRuns.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2"
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 border-0! bg-transparent! p-0! text-left"
                  onClick={() => void handleViewRun(r.id)}
                >
                  <div className="flex items-center gap-2">
                    <span className="truncate text-xs font-medium">{r.suiteName}</span>
                    <Badge className="shrink-0 px-1.5 py-0 text-[10px]">{r.status}</Badge>
                    {loadingRunId === r.id && (
                      <small className="text-[var(--muted-foreground)]">Loading…</small>
                    )}
                  </div>
                  <small className="block text-[var(--muted-foreground)]">
                    {formatDate(r.createdAt)} · {r.summary?.variants?.length ?? 0} variants ·{' '}
                    {r.summary?.totalCases ?? 0} evaluations
                  </small>
                </button>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={loadingRunId === r.id}
                    onClick={() => void handleViewRun(r.id)}
                  >
                    View
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={rerunningId === r.id}
                    onClick={() => void handleRerun(r.id)}
                  >
                    {rerunningId === r.id ? 'Rerunning…' : 'Rerun from Snapshot'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
