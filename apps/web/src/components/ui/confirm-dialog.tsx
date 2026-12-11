import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from './dialog';
import { Button } from './button';
import { Input } from './input';

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  busy = false,
  nested = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  nested?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onCancel();
      }}
    >
      <DialogPortal>
        <DialogOverlay className={nested ? 'nested-overlay' : undefined} />
        <DialogContent
          className={
            (nested ? 'nested-dialog ' : '') +
            'w-[min(92vw,420px)] rounded-xl border border-[var(--border)] bg-[var(--side)] p-5 shadow-2xl'
          }
        >
          <div className="flex items-start justify-between gap-3">
            <DialogTitle className="text-[15px] font-semibold leading-snug">
              {title}
            </DialogTitle>
            <DialogClose asChild>
              <button
                type="button"
                aria-label="Close"
                disabled={busy}
                className="rounded-md p-1 text-[var(--muted)] transition-colors hover:bg-[var(--card)] hover:text-[var(--text)]"
              >
                <X size={15} />
              </button>
            </DialogClose>
          </div>
          {description && (
            <DialogDescription className="mt-2 text-xs leading-relaxed text-[var(--muted)]">
              {description}
            </DialogDescription>
          )}
          <div className="mt-5 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={onCancel}
            >
              {cancelLabel}
            </Button>
            <Button
              type="button"
              variant={destructive ? 'destructive' : 'default'}
              size="sm"
              disabled={busy}
              onClick={() => void onConfirm()}
            >
              {busy ? 'Working…' : confirmLabel}
            </Button>
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

export function PromptDialog({
  open,
  title,
  description,
  label,
  initialValue = '',
  placeholder,
  submitLabel = 'Save',
  busy = false,
  nested = false,
  onSubmit,
  onCancel,
}: {
  open: boolean;
  title: string;
  description?: string;
  label?: string;
  initialValue?: string;
  placeholder?: string;
  submitLabel?: string;
  busy?: boolean;
  nested?: boolean;
  onSubmit: (value: string) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (open) setValue(initialValue);
  }, [open, initialValue]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onCancel();
      }}
    >
      <DialogPortal>
        <DialogOverlay className={nested ? 'nested-overlay' : undefined} />
        <DialogContent
          className={
            (nested ? 'nested-dialog ' : '') +
            'w-[min(92vw,420px)] rounded-xl border border-[var(--border)] bg-[var(--side)] p-5 shadow-2xl'
          }
        >
          <div className="flex items-start justify-between gap-3">
            <DialogTitle className="text-[15px] font-semibold leading-snug">
              {title}
            </DialogTitle>
            <DialogClose asChild>
              <button
                type="button"
                aria-label="Close"
                disabled={busy}
                className="rounded-md p-1 text-[var(--muted)] transition-colors hover:bg-[var(--card)] hover:text-[var(--text)]"
              >
                <X size={15} />
              </button>
            </DialogClose>
          </div>
          {description && (
            <DialogDescription className="mt-1.5 text-xs text-[var(--muted)]">
              {description}
            </DialogDescription>
          )}
          <form
            className="mt-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = value.trim();
              if (!trimmed || busy) return;
              void onSubmit(trimmed);
            }}
          >
            <label className="block space-y-1.5 text-xs text-[var(--muted)]">
              {label && <span>{label}</span>}
              <Input
                autoFocus
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={placeholder}
                disabled={busy}
              />
            </label>
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={onCancel}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={busy || !value.trim()}
              >
                {busy ? 'Saving…' : submitLabel}
              </Button>
            </div>
          </form>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
