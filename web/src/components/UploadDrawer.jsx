import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FolderUp,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatBytes } from '../lib/format.js';

const CONFLICT_OPTIONS = [
  { value: 'rename', label: 'Ganti nama otomatis' },
  { value: 'overwrite', label: 'Timpa (gabung folder)' },
  { value: 'skip', label: 'Lewati' },
];

const CONFLICT_LABELS = {
  rename: 'Ganti nama',
  overwrite: 'Timpa',
  skip: 'Lewati',
};

export default function UploadDrawer({
  tasks = [],
  conflict = 'rename',
  onConflictChange,
  onCancelTask,
  onRemoveTask,
  onClearFinished,
  onUploadFiles,
  onUploadFolder,
  canUpload = false,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [expandedErrors, setExpandedErrors] = useState(() => new Set());

  if (tasks.length === 0) return null;

  const uploadingCount = tasks.filter((t) => t.status === 'uploading').length;
  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const errorCount = tasks.filter((t) => t.status === 'error').length;
  const hasFinished = tasks.some((t) => t.status !== 'uploading');

  const toggleErrorDetail = (id) => {
    setExpandedErrors((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <section
      aria-label="Antrean unggahan"
      className="pointer-events-auto w-[calc(100vw-2rem)] max-w-sm overflow-hidden rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] shadow-[var(--ssm-shadow-lg)] sm:w-96"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)] px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
              uploadingCount > 0
                ? 'bg-[var(--ssm-accent-soft)] text-[var(--ssm-accent-text)]'
                : errorCount > 0
                  ? 'bg-[var(--ssm-danger-soft)] text-[var(--ssm-danger)]'
                  : 'bg-[var(--ssm-success-soft)] text-[var(--ssm-success)]'
            }`}
          >
            {uploadingCount > 0 ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : errorCount > 0 ? (
              <AlertCircle className="h-4 w-4" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-[var(--ssm-text)]">
              {uploadingCount > 0
                ? `Mengunggah (${uploadingCount} aktif)`
                : doneCount > 0
                  ? `${doneCount} unggahan selesai`
                  : `${tasks.length} riwayat unggahan`}
            </p>
            <p className="truncate text-[11px] tabular-nums text-[var(--ssm-text-muted)]">
              {errorCount > 0
                ? `${errorCount} gagal · klik untuk detail`
                : `${tasks.length} batch dalam antrean`}
            </p>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {hasFinished && (
            <button
              type="button"
              onClick={onClearFinished}
              title="Bersihkan unggahan selesai"
              aria-label="Bersihkan unggahan selesai"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-[var(--ssm-text-muted)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? 'Tampilkan antrean unggahan' : 'Ciutkan antrean unggahan'}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-[var(--ssm-text-muted)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
          >
            {collapsed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {uploadingCount === 0 && (
            <button
              type="button"
              onClick={onClearFinished}
              aria-label="Tutup panel unggahan"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-[var(--ssm-text-muted)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <>
          {/* Conflict mode selector & quick add */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ssm-border)] px-3.5 py-2">
            <label className="flex min-w-0 flex-1 items-center gap-1.5 text-[11px] text-[var(--ssm-text-secondary)]">
              <span className="shrink-0">Jika bentrok:</span>
              <select
                value={conflict}
                onChange={(e) => onConflictChange?.(e.target.value)}
                aria-label="Mode penanganan konflik file"
                className="min-h-[44px] min-w-0 flex-1 rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-2 py-1 text-[11px] font-medium text-[var(--ssm-text)] focus:border-[var(--ssm-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ssm-accent)] focus-visible:ring-offset-1 sm:min-h-0"
              >
                {CONFLICT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {canUpload && (
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={onUploadFiles}
                  title="Tambah file"
                  aria-label="Tambah file untuk diunggah"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--ssm-border-strong)] text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
                >
                  <Upload className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onUploadFolder}
                  title="Unggah folder"
                  aria-label="Unggah folder"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--ssm-border-strong)] text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
                >
                  <FolderUp className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Task list */}
          <div className="ssm-scroll max-h-64 divide-y divide-[var(--ssm-border)] overflow-y-auto">
            {tasks.map((task) => {
              const isUploading = task.status === 'uploading';
              const isDone = task.status === 'done';
              const isError = task.status === 'error';
              const isCancelled = task.status === 'cancelled';
              const errItems = Array.isArray(task.errors) ? task.errors : [];
              const showErrList = expandedErrors.has(task.id);

              return (
                <div key={task.id} className="space-y-1.5 px-3.5 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate text-xs font-medium text-[var(--ssm-text)]"
                        title={task.label}
                      >
                        {task.label}
                      </p>
                      <p
                        className="truncate text-[10px] tabular-nums text-[var(--ssm-text-muted)]"
                        title={task.targetPath}
                      >
                        Ke: {task.targetPath}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {task.conflict && (
                        <span className="rounded-sm bg-[var(--ssm-surface-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--ssm-text-muted)]">
                          {CONFLICT_LABELS[task.conflict] || task.conflict}
                        </span>
                      )}
                      {isUploading ? (
                        <button
                          type="button"
                          onClick={() => onCancelTask?.(task.id)}
                          title="Batalkan unggahan"
                          aria-label={`Batalkan ${task.label}`}
                          className="min-h-[44px] rounded-md px-1.5 py-0.5 text-[10px] font-medium text-[var(--ssm-danger)] hover:bg-[var(--ssm-danger-soft)] sm:min-h-0"
                        >
                          Batal
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onRemoveTask?.(task.id)}
                          aria-label={`Hapus ${task.label} dari daftar`}
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-[var(--ssm-text-muted)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] sm:h-6 sm:w-6 sm:min-h-0 sm:min-w-0"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ssm-surface-subtle)]">
                    <div
                      className={`h-full rounded-full transition-all duration-150 ${
                        isError
                          ? 'bg-[var(--ssm-danger)]'
                          : isCancelled
                            ? 'bg-[var(--ssm-text-muted)]'
                            : isDone
                              ? 'bg-[var(--ssm-success)]'
                              : 'bg-[var(--ssm-accent)]'
                      }`}
                      style={{ width: `${Math.max(0, Math.min(100, task.percent || 0))}%` }}
                    />
                  </div>

                  {/* Meta line */}
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] tabular-nums text-[var(--ssm-text-muted)]">
                    {isUploading ? (
                      <>
                        <span>
                          {formatBytes(task.loaded)}
                          {task.total > 0 ? ` / ${formatBytes(task.total)}` : ''}
                        </span>
                        <span className="font-medium text-[var(--ssm-text-secondary)]">
                          {task.speedBps > 0 ? `${formatBytes(task.speedBps)}/dtk · ` : ''}
                          {task.percent || 0}%
                        </span>
                      </>
                    ) : isCancelled ? (
                      <span>Dibatalkan</span>
                    ) : (
                      <>
                        <span className="flex flex-wrap items-center gap-1.5">
                          {(task.uploadedCount || 0) > 0 && (
                            <span className="text-[var(--ssm-success)]">
                              {task.uploadedCount} diunggah
                            </span>
                          )}
                          {(task.skippedCount || 0) > 0 && (
                            <span className="text-[var(--ssm-warning)]">
                              {task.skippedCount} dilewati
                            </span>
                          )}
                          {(task.errorCount || 0) > 0 && (
                            <span className="text-[var(--ssm-danger)]">
                              {task.errorCount} gagal
                            </span>
                          )}
                          {!task.uploadedCount &&
                            !task.skippedCount &&
                            !task.errorCount &&
                            (isDone ? (
                              <span className="text-[var(--ssm-success)]">Selesai</span>
                            ) : (
                              <span className="text-[var(--ssm-danger)]">
                                {task.error || 'Gagal'}
                              </span>
                            ))}
                        </span>
                        {errItems.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleErrorDetail(task.id)}
                            className="font-medium text-[var(--ssm-danger)] hover:underline"
                          >
                            {showErrList ? 'Sembunyikan' : 'Lihat error'}
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  {showErrList && errItems.length > 0 && (
                    <ul className="ssm-scroll max-h-24 space-y-1 overflow-y-auto rounded-md bg-[var(--ssm-danger-soft)] p-2 text-[10px] text-[var(--ssm-danger)]">
                      {errItems.map((e, i) => (
                        <li key={`${e.name}-${i}`} className="break-words">
                          <span className="font-medium">{e.name}:</span> {e.error}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
