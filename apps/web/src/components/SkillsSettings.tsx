import { useEffect, useState } from 'react';
import {
  FileText,
  GitBranch,
  RefreshCw,
  Trash2,
  Eye,
  Sparkles,
  Lock,
} from 'lucide-react';
import {
  ernesteApi,
  type Skill,
  type SkillSource,
  type SkillUpdateCheck,
} from '../lib/api';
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
import { Textarea } from './ui/textarea';

type ContextTier = 'compact' | 'standard' | 'full';

export function SkillsSettings({
  onError,
}: {
  onError?: (message: string) => void;
}) {
  const [sources, setSources] = useState<SkillSource[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');

  // Manual skill dialog
  const [manualOpen, setManualOpen] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualSlug, setManualSlug] = useState('');
  const [manualTier, setManualTier] = useState<ContextTier>('standard');
  const [manualContent, setManualContent] = useState('');

  // Git source dialog
  const [gitOpen, setGitOpen] = useState(false);
  const [gitName, setGitName] = useState('');
  const [gitRepoUrl, setGitRepoUrl] = useState('');
  const [gitBranch, setGitBranch] = useState('');
  const [gitToken, setGitToken] = useState('');
  const [gitAllowInsecureCerts, setGitAllowInsecureCerts] = useState(false);

  // Update review dialog
  const [checkingSourceId, setCheckingSourceId] = useState<string | null>(null);
  const [reviewingSource, setReviewingSource] = useState<SkillSource | null>(null);
  const [reviewCheck, setReviewCheck] = useState<SkillUpdateCheck | null>(null);
  const [applyingUpdate, setApplyingUpdate] = useState(false);

  function reportError(err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    setNotice(msg);
    onError?.(msg);
  }

  async function load() {
    setLoading(true);
    try {
      const [srcList, skillList] = await Promise.all([
        ernesteApi.skillSources.list(),
        ernesteApi.skills.list(),
      ]);
      setSources(srcList);
      setSkills(skillList);
    } catch (err) {
      reportError(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleImportManual() {
    if (!manualContent.trim()) return;
    setWorking(true);
    setNotice('');
    try {
      const created = await ernesteApi.skills.importManual({
        ...(manualName.trim() ? { name: manualName.trim() } : {}),
        ...(manualSlug.trim() ? { slug: manualSlug.trim() } : {}),
        minContextTier: manualTier,
        content: manualContent,
      });
      setManualOpen(false);
      setManualName('');
      setManualSlug('');
      setManualTier('standard');
      setManualContent('');
      setNotice(`Imported skill $${created.slug}.`);
      await load();
    } catch (err) {
      reportError(err);
    } finally {
      setWorking(false);
    }
  }

  async function handleImportGit() {
    if (!gitName.trim() || !gitRepoUrl.trim()) return;
    setWorking(true);
    setNotice('');
    try {
      const result = await ernesteApi.skillSources.createGit({
        name: gitName.trim(),
        repoUrl: gitRepoUrl.trim(),
        ...(gitBranch.trim() ? { branch: gitBranch.trim() } : {}),
        ...(gitToken.trim() ? { token: gitToken.trim() } : {}),
        ...(gitAllowInsecureCerts ? { allowInsecureCerts: true } : {}),
      });
      setGitOpen(false);
      setGitName('');
      setGitRepoUrl('');
      setGitBranch('');
      setGitToken('');
      setGitAllowInsecureCerts(false);
      setNotice(
        `Imported Git source "${result.source.name}" (${result.skills.length} skill${result.skills.length === 1 ? '' : 's'}).`,
      );
      await load();
    } catch (err) {
      reportError(err);
    } finally {
      setWorking(false);
    }
  }

  async function handleCheckUpdates(source: SkillSource, openReview = false) {
    setCheckingSourceId(source.id);
    setNotice('');
    try {
      const result = await ernesteApi.skillSources.checkUpdates(source.id);
      await load();
      if (openReview || result.hasUpdate) {
        setReviewingSource(source);
        setReviewCheck(result);
      } else {
        setNotice(`"${source.name}" is up to date.`);
      }
    } catch (err) {
      reportError(err);
    } finally {
      setCheckingSourceId(null);
    }
  }

  async function handleApplyUpdate() {
    if (!reviewingSource) return;
    setApplyingUpdate(true);
    setNotice('');
    try {
      const result = await ernesteApi.skillSources.applyUpdate(reviewingSource.id);
      setReviewingSource(null);
      setReviewCheck(null);
      setNotice(
        `Updated "${result.source.name}" to ${result.source.pinnedCommit?.slice(0, 7) ?? 'latest'} (${result.skills.length} skills).`,
      );
      await load();
    } catch (err) {
      reportError(err);
    } finally {
      setApplyingUpdate(false);
    }
  }

  async function handleDeleteSource(source: SkillSource) {
    setWorking(true);
    setNotice('');
    try {
      await ernesteApi.skillSources.delete(source.id);
      setNotice(`Removed skill source "${source.name}".`);
      await load();
    } catch (err) {
      reportError(err);
    } finally {
      setWorking(false);
    }
  }

  async function handleDeleteSkill(skill: Skill) {
    setWorking(true);
    setNotice('');
    try {
      await ernesteApi.skills.delete(skill.id);
      setNotice(`Deleted skill $${skill.slug}.`);
      await load();
    } catch (err) {
      reportError(err);
    } finally {
      setWorking(false);
    }
  }

  const gitSources = sources.filter((s) => s.kind === 'git');
  const sourceById = new Map(sources.map((s) => [s.id, s]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="!m-0">Skills</h3>
          <p className="text-xs text-[var(--muted-foreground)]">
            Import reusable SKILL.md instructions from manual definitions or pinned Git repositories.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={working}
            onClick={() => setManualOpen(true)}
          >
            <FileText size={14} className="mr-1.5" />
            Add Manual SKILL.md
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={working}
            onClick={() => setGitOpen(true)}
          >
            <GitBranch size={14} className="mr-1.5" />
            Add Git Source
          </Button>
        </div>
      </div>

      {notice && (
        <p
          role="status"
          className="rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-xs text-[var(--text)]"
        >
          {notice}
        </p>
      )}

      {/* Git Sources */}
      <section className="space-y-2">
        <div className="tools-section-heading">
          <h4>Git Sources</h4>
        </div>
        {loading && gitSources.length === 0 ? (
          <p className="text-xs text-[var(--muted-foreground)]">Loading skill sources…</p>
        ) : gitSources.length === 0 ? (
          <p className="text-xs text-[var(--muted-foreground)]">
            No Git skill sources configured. Add a repository to import pinned SKILL.md files.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)] bg-[var(--side)]">
            {gitSources.map((src) => {
              const hasUpdate = Boolean(
                src.latestCommit && src.latestCommit !== src.pinnedCommit,
              );
              const isChecking = checkingSourceId === src.id;
              return (
                <div
                  key={src.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium text-[var(--text)]">
                        {src.name}
                      </span>
                      {src.branch && (
                        <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                          {src.branch}
                        </Badge>
                      )}
                      {src.pinnedCommit && (
                        <Badge className="shrink-0 font-mono px-1.5 py-0 text-[10px]">
                          {src.pinnedCommit.slice(0, 7)}
                        </Badge>
                      )}
                      {src.hasToken && (
                        <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                          <Lock size={10} className="mr-1 inline" />
                          PAT
                        </Badge>
                      )}
                      {hasUpdate && (
                        <Badge className="shrink-0 border-amber-500/40 bg-amber-500/10 px-1.5 py-0 text-[10px] font-medium text-amber-400">
                          Update available
                        </Badge>
                      )}
                    </div>
                    <small className="block truncate text-[var(--muted-foreground)]">
                      {src.repoUrl}
                    </small>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={working || isChecking}
                      onClick={() => void handleCheckUpdates(src, false)}
                    >
                      <RefreshCw
                        size={13}
                        className={`mr-1 ${isChecking ? 'animate-spin' : ''}`}
                      />
                      Check Updates
                    </Button>
                    {hasUpdate && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={working || isChecking}
                        onClick={() => void handleCheckUpdates(src, true)}
                      >
                        <Eye size={13} className="mr-1" />
                        Review Update
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete ${src.name}`}
                      disabled={working}
                      onClick={() => void handleDeleteSource(src)}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Installed Skills */}
      <section className="space-y-2">
        <div className="tools-section-heading">
          <h4>Installed Skills ({skills.length})</h4>
        </div>
        {loading && skills.length === 0 ? (
          <p className="text-xs text-[var(--muted-foreground)]">Loading skills…</p>
        ) : skills.length === 0 ? (
          <p className="text-xs text-[var(--muted-foreground)]">
            No skills installed yet. Add a manual SKILL.md or import from Git.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)] bg-[var(--side)]">
            {skills.map((skill) => {
              const source = sourceById.get(skill.sourceId);
              const isManual = !source || source.kind === 'manual';
              return (
                <div
                  key={skill.id}
                  className="flex items-start justify-between gap-3 px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-[var(--text)]">
                        <Sparkles size={12} className="text-[var(--muted-foreground)]" />
                        ${skill.slug}
                      </span>
                      <span className="truncate text-sm text-[var(--text)]">
                        {skill.name}
                      </span>
                      <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                        {skill.minContextTier}
                      </Badge>
                      <Badge className="shrink-0 px-1.5 py-0 text-[10px]">
                        {skill.isBuiltin ? 'Built-in' : isManual ? 'manual' : source.name}
                      </Badge>
                    </div>
                    {skill.description && (
                      <small className="mt-0.5 block text-[var(--muted-foreground)]">
                        {skill.description}
                      </small>
                    )}
                  </div>
                  {isManual && !skill.isBuiltin && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete ${skill.name}`}
                      disabled={working}
                      onClick={() => void handleDeleteSkill(skill)}
                    >
                      <Trash2 size={14} />
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Add Manual SKILL.md Dialog */}
      <Dialog open={manualOpen} onOpenChange={setManualOpen}>
        <DialogPortal>
          <DialogOverlay className="overlay nested-overlay" />
          <DialogContent
            className="modal nested-dialog space-y-3"
            aria-describedby={undefined}
          >
            <DialogTitle>Add Manual SKILL.md</DialogTitle>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs">
                <span>Name (optional)</span>
                <Input
                  placeholder="e.g. Full Stop"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span>Slug (optional)</span>
                <Input
                  placeholder="e.g. full-stop"
                  value={manualSlug}
                  onChange={(e) => setManualSlug(e.target.value)}
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs">
              <span>Min Context Tier</span>
              <select
                aria-label="Min Context Tier"
                value={manualTier}
                onChange={(e) => setManualTier(e.target.value as ContextTier)}
              >
                <option value="compact">compact</option>
                <option value="standard">standard</option>
                <option value="full">full</option>
              </select>
            </label>
            <label className="block space-y-1 text-xs">
              <span>SKILL.md Content</span>
              <Textarea
                rows={10}
                className="font-mono text-xs"
                placeholder={`---\nname: My Skill\ndescription: What this skill does\n---\n\n# Instructions\n...`}
                value={manualContent}
                onChange={(e) => setManualContent(e.target.value)}
              />
            </label>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setManualOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={working || !manualContent.trim()}
                onClick={() => void handleImportManual()}
              >
                Import
              </Button>
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>

      {/* Add Git Source Dialog */}
      <Dialog open={gitOpen} onOpenChange={setGitOpen}>
        <DialogPortal>
          <DialogOverlay className="overlay nested-overlay" />
          <DialogContent
            className="modal nested-dialog space-y-3"
            aria-describedby={undefined}
          >
            <DialogTitle>Add Git Skill Source</DialogTitle>
            <label className="block space-y-1 text-xs">
              <span>Name</span>
              <Input
                placeholder="e.g. Team Skills"
                value={gitName}
                onChange={(e) => setGitName(e.target.value)}
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span>Repository URL (HTTPS)</span>
              <Input
                placeholder="https://github.com/org/skills-repo.git"
                value={gitRepoUrl}
                onChange={(e) => setGitRepoUrl(e.target.value)}
              />
            </label>
            <AllowInsecureCertsCheckbox
              checked={gitAllowInsecureCerts}
              onChange={setGitAllowInsecureCerts}
            />
            <label className="block space-y-1 text-xs">
              <span>Branch (optional)</span>
              <Input
                placeholder="main"
                value={gitBranch}
                onChange={(e) => setGitBranch(e.target.value)}
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span>Private Repo PAT (optional, stored encrypted)</span>
              <Input
                type="password"
                autoComplete="new-password"
                placeholder="ghp_... or fine-grained token"
                value={gitToken}
                onChange={(e) => setGitToken(e.target.value)}
              />
            </label>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setGitOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={working || !gitName.trim() || !gitRepoUrl.trim()}
                onClick={() => void handleImportGit()}
              >
                Import
              </Button>
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>

      {/* Review Git Update Diff Dialog */}
      <Dialog
        open={Boolean(reviewingSource && reviewCheck)}
        onOpenChange={(open) => {
          if (!open) {
            setReviewingSource(null);
            setReviewCheck(null);
          }
        }}
      >
        <DialogPortal>
          <DialogOverlay className="overlay nested-overlay" />
          <DialogContent
            className="modal nested-dialog max-w-2xl space-y-3"
            aria-describedby={undefined}
          >
            <DialogTitle>
              Review Update: {reviewingSource?.name}
            </DialogTitle>
            {reviewCheck && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted-foreground)]">
                  <span>
                    Pinned:{' '}
                    <code className="text-[var(--text)]">
                      {reviewCheck.pinnedCommit?.slice(0, 7) ?? 'none'}
                    </code>
                  </span>
                  <span>→</span>
                  <span>
                    Latest:{' '}
                    <code className="text-[var(--text)]">
                      {reviewCheck.latestCommit?.slice(0, 7) ?? 'unknown'}
                    </code>
                  </span>
                </div>
                <div className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
                  {reviewCheck.diffs.length === 0 ? (
                    <p className="text-xs text-[var(--muted-foreground)]">
                      No SKILL.md file changes detected between commits.
                    </p>
                  ) : (
                    reviewCheck.diffs.map((entry) => (
                      <div
                        key={`${entry.slug}-${entry.sourcePath ?? ''}`}
                        className="rounded-md border border-[var(--border)] bg-[var(--bg)]"
                      >
                        <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-1.5 text-xs">
                          <span className="font-mono font-medium text-[var(--text)]">
                            ${entry.slug}
                            {entry.sourcePath ? ` (${entry.sourcePath})` : ''}
                          </span>
                          <Badge className="px-1.5 py-0 text-[10px]">
                            {entry.status}
                          </Badge>
                        </div>
                        <pre className="max-h-60 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-[var(--text)]">
                          {entry.diff || '(no diff content)'}
                        </pre>
                      </div>
                    ))
                  )}
                </div>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setReviewingSource(null);
                      setReviewCheck(null);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    disabled={applyingUpdate || !reviewCheck.hasUpdate}
                    onClick={() => void handleApplyUpdate()}
                  >
                    Update to {reviewCheck.latestCommit?.slice(0, 7) ?? 'latest'}
                  </Button>
                </div>
              </>
            )}
          </DialogContent>
        </DialogPortal>
      </Dialog>
    </div>
  );
}
