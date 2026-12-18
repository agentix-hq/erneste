import { useState } from 'react';
import { ArrowRight, Check, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ernesteApi } from '../lib/api';

export interface UpdateVersionState {
  currentVersion: string;
  gitSha: string;
  channel: 'stable' | 'dev';
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseNotes: string | null;
  releaseUrl: string | null;
  publishedAt: string | null;
  canSelfUpdate: boolean;
  checkedAt: string | null;
}

export function UpdateModal({
  open,
  onOpenChange,
  info,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  info: UpdateVersionState | null;
}) {
  const [applying, setApplying] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [cliCommand, setCliCommand] = useState<string>('docker compose pull && docker compose up -d');
  const [copied, setCopied] = useState(false);

  if (!info) return null;

  const targetVersion = info.latestVersion ?? info.currentVersion;

  const handleApply = async () => {
    setApplying(true);
    setStatusMessage(null);
    try {
      const res = await ernesteApi.system.applyUpdate(targetVersion);
      setCliCommand(res.command);
      setStatusMessage(res.message);
      if (res.started) {
        setStatusMessage(`Updating to v${targetVersion}… waiting for server to restart.`);
      }
    } catch (err) {
      setStatusMessage(`Update failed: ${String(err)}`);
    } finally {
      setApplying(false);
    }
  };

  const handleCopy = () => {
    void navigator.clipboard.writeText(cliCommand).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogOverlay className="modalbg" />
        <DialogContent className="modal max-w-xl">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <DialogTitle className="!m-0 text-base font-semibold text-[var(--text)]">
                Update available
              </DialogTitle>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 font-mono text-[var(--muted)]">
                  v{info.currentVersion}
                </span>
                <ArrowRight size={12} className="text-[var(--muted)]" />
                <span className="rounded border border-[var(--accent)]/50 bg-[var(--accent)]/15 px-2 py-0.5 font-mono font-medium text-[var(--text)]">
                  v{targetVersion}
                </span>
                {info.releaseUrl && (
                  <a
                    href={info.releaseUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="ml-1 inline-flex items-center gap-1 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    <span>Release notes</span>
                    <ExternalLink size={11} />
                  </a>
                )}
              </div>
            </div>
            <DialogClose asChild>
              <button
                type="button"
                className="rounded px-2 py-1 text-xs text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)]"
              >
                Close
              </button>
            </DialogClose>
          </div>

          <div className="max-h-72 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
            {info.releaseNotes ? (
              <MarkdownRenderer text={info.releaseNotes} />
            ) : (
              <p className="text-[var(--muted)]">No release notes provided for this version.</p>
            )}
          </div>

          {!info.canSelfUpdate && (
            <div className="mt-3 space-y-1.5 rounded-lg border border-[var(--border)] bg-[var(--side)] p-3">
              <div className="text-[11px] font-medium text-[var(--muted)]">
                Run on your Docker host to update:
              </div>
              <div className="flex items-center justify-between gap-2 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text)]">
                <span className="truncate">{cliCommand}</span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-[var(--muted)] hover:bg-white/10 hover:text-[var(--text)]"
                >
                  {copied ? <Check size={11} /> : <Copy size={11} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          )}

          {statusMessage && (
            <div className="mt-2.5 text-xs text-[var(--muted)]" role="status">
              {statusMessage}
            </div>
          )}

          <div className="mt-4 flex items-center justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="ghost" size="sm">
                Later
              </Button>
            </DialogClose>
            {info.canSelfUpdate && (
              <Button
                type="button"
                size="sm"
                disabled={applying}
                onClick={() => void handleApply()}
              >
                <RefreshCw size={12} className={applying ? 'mr-1.5 animate-spin' : 'mr-1.5'} />
                {applying ? 'Updating…' : `Update to v${targetVersion}`}
              </Button>
            )}
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
