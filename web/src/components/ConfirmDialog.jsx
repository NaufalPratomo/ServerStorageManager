import { useEffect, useState } from 'react';
import { AlertTriangle, Info, ShieldAlert, Trash2, X } from 'lucide-react';

export default function ConfirmDialog({ state, onClose }) {
  const [typed, setTyped] = useState('');
  const [toggleChecked, setToggleChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!state) return;
    setTyped('');
    setToggleChecked(Boolean(state.toggle?.defaultChecked));
    setSubmitting(false);
  }, [state]);

  useEffect(() => {
    if (!state) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) {
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [state, submitting, onClose]);

  if (!state) return null;

  const toggle = state.toggle || null;
  const activeTone =
    toggle && toggleChecked && toggle.checkedTone ? toggle.checkedTone : state.tone || 'warning';
  const activeConfirmLabel =
    toggle && toggleChecked && toggle.checkedConfirmLabel
      ? toggle.checkedConfirmLabel
      : state.confirmLabel || 'Konfirmasi';
  const activeMessage =
    toggle && toggleChecked && toggle.checkedMessage
      ? toggle.checkedMessage
      : state.message;
  const activeRequireTypedText =
    toggle && toggleChecked && toggle.checkedRequireTypedText !== undefined
      ? toggle.checkedRequireTypedText
      : state.requireTypedText || '';

  const needsTyping = Boolean(activeRequireTypedText);
  const typedMatches = !needsTyping || typed.trim() === activeRequireTypedText.trim();
  const canConfirm = typedMatches && !submitting;

  const handleConfirm = async (e) => {
    e?.preventDefault?.();
    if (!canConfirm) return;
    setSubmitting(true);
    try {
      await state.onConfirm?.({ toggleChecked, typed: typed.trim() });
    } finally {
      setSubmitting(false);
    }
  };

  const iconWrapClass =
    activeTone === 'danger'
      ? 'bg-[var(--ssm-danger-soft)] text-[var(--ssm-danger)]'
      : activeTone === 'warning'
        ? 'bg-[var(--ssm-warning-soft)] text-[var(--ssm-warning)]'
        : 'bg-[var(--ssm-accent-soft)] text-[var(--ssm-accent-text)]';

  const confirmBtnClass =
    activeTone === 'danger'
      ? 'bg-[var(--ssm-danger)] text-white hover:opacity-90 disabled:opacity-50 dark:text-slate-950'
      : activeTone === 'warning'
        ? 'bg-[var(--ssm-warning)] text-white hover:opacity-90 disabled:opacity-50 dark:text-slate-950'
        : 'bg-[var(--ssm-accent)] text-white hover:bg-[var(--ssm-accent-hover)] disabled:opacity-50 dark:text-slate-950';

  const IconComponent =
    activeTone === 'danger'
      ? Trash2
      : activeTone === 'warning'
        ? needsTyping
          ? ShieldAlert
          : AlertTriangle
        : Info;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="ssm-confirm-title"
      aria-describedby="ssm-confirm-desc"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-4"
      onClick={() => !submitting && onClose?.()}
    >
      <form
        onSubmit={handleConfirm}
        onClick={(e) => e.stopPropagation()}
        className="ssm-fade-in w-full max-w-md overflow-hidden rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] shadow-[var(--ssm-shadow-lg)]"
      >
        <div className="flex items-start justify-between gap-3 p-5 pb-3">
          <div className="flex min-w-0 items-start gap-3">
            <span
              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${iconWrapClass}`}
            >
              <IconComponent className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2
                id="ssm-confirm-title"
                className="text-base font-semibold text-[var(--ssm-text)]"
              >
                {state.title}
              </h2>
              <p
                id="ssm-confirm-desc"
                className="mt-1.5 text-sm leading-relaxed text-[var(--ssm-text-secondary)]"
              >
                {activeMessage}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Tutup dialog konfirmasi"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md p-1 text-[var(--ssm-text-muted)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] disabled:opacity-40 sm:min-h-8 sm:min-w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 px-5 pb-2">
          {state.details && state.details.length > 0 && (
            <div className="ssm-scroll max-h-28 overflow-y-auto rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)] px-3 py-2">
              <ul className="space-y-1 text-[11px] tabular-nums text-[var(--ssm-text-secondary)]">
                {state.details.slice(0, 8).map((line, i) => (
                  <li key={`${line}-${i}`} className="truncate" title={line}>
                    {line}
                  </li>
                ))}
                {state.details.length > 8 && (
                  <li className="text-[var(--ssm-text-muted)]">
                    +{state.details.length - 8} item lainnya...
                  </li>
                )}
              </ul>
            </div>
          )}

          {toggle && (
            <div className="rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)] p-2">
              <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={toggle.label}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={!toggleChecked}
                  onClick={() => setToggleChecked(false)}
                  className={`min-h-[44px] rounded-md px-2.5 py-2 text-xs font-medium transition-colors sm:min-h-0 ${
                    !toggleChecked
                      ? 'bg-[var(--ssm-surface)] text-[var(--ssm-text)] ring-1 ring-[var(--ssm-border-strong)]'
                      : 'text-[var(--ssm-text-muted)] hover:text-[var(--ssm-text)]'
                  }`}
                >
                  {toggle.uncheckedLabel || 'Pindah ke Sampah'}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={toggleChecked}
                  onClick={() => setToggleChecked(true)}
                  className={`min-h-[44px] rounded-md px-2.5 py-2 text-xs font-medium transition-colors sm:min-h-0 ${
                    toggleChecked
                      ? 'bg-[var(--ssm-danger-soft)] text-[var(--ssm-danger)] ring-1 ring-[var(--ssm-danger)]/50'
                      : 'text-[var(--ssm-text-muted)] hover:text-[var(--ssm-text)]'
                  }`}
                >
                  {toggle.checkedLabel || 'Hapus Permanen'}
                </button>
              </div>
              {toggle.description && (
                <p className="mt-1.5 px-1 text-[11px] text-[var(--ssm-text-muted)]">
                  {toggleChecked && toggle.checkedDescription
                    ? toggle.checkedDescription
                    : toggle.description}
                </p>
              )}
            </div>
          )}

          {needsTyping && (
            <div className="rounded-lg border border-[var(--ssm-warning)]/45 bg-[var(--ssm-warning-soft)] p-3">
              <label
                htmlFor="ssm-confirm-typed"
                className="block text-xs font-medium text-[var(--ssm-warning)]"
              >
                Ketik{' '}
                <code className="rounded-sm border border-[var(--ssm-warning)]/40 bg-[var(--ssm-surface)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--ssm-warning)]">
                  {activeRequireTypedText}
                </code>{' '}
                untuk mengonfirmasi tindakan ini:
              </label>
              <input
                id="ssm-confirm-typed"
                type="text"
                autoFocus
                autoComplete="off"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={activeRequireTypedText}
                className="mt-2 h-11 w-full rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-3 font-mono text-xs text-[var(--ssm-text)] placeholder:text-[var(--ssm-text-muted)] focus:border-[var(--ssm-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ssm-accent)] focus-visible:ring-offset-1 sm:h-9"
              />
            </div>
          )}
        </div>

        <div className="mt-3 flex flex-col-reverse gap-2 border-t border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)]/50 px-5 py-3.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="min-h-[44px] rounded-md px-4 py-2 text-sm font-medium text-[var(--ssm-text-secondary)] transition-colors hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] disabled:opacity-40 sm:min-h-0"
          >
            {state.cancelLabel || 'Batal'}
          </button>
          <button
            type="submit"
            disabled={!canConfirm}
            className={`min-h-[44px] rounded-md px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 ${confirmBtnClass}`}
          >
            {submitting ? 'Memproses...' : activeConfirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
