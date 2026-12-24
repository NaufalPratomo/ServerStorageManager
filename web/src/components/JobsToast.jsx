import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  FolderInput,
  Loader2,
  Slash,
  Trash2,
  X,
} from 'lucide-react';
import * as api from '../lib/api.js';
import { formatBytes } from '../lib/format.js';

const ACTIVE_STATUSES = new Set(['pending', 'running']);

const STATUS_LABELS = {
  pending: 'Menunggu',
  running: 'Berjalan',
  completed: 'Selesai',
  failed: 'Gagal',
  cancelled: 'Dibatalkan',
};

function JobIcon({ type, className = 'h-4 w-4' }) {
  if (type === 'copy') return <Copy className={className} />;
  if (type === 'move') return <FolderInput className={className} />;
  if (type === 'delete') return <Trash2 className={className} />;
  return <Loader2 className={className} />;
}

export default function JobsToast({
  seedJobs = [],
  onJobFinished,
  onError,
}) {
  const [jobs, setJobs] = useState([]);
  const [dismissedIds, setDismissedIds] = useState(() => new Set());
  const trackedIdsRef = useRef(new Set());
  const prevStatusRef = useRef(new Map());
  const dismissedRef = useRef(new Set());
  const finishedCbRef = useRef(onJobFinished);
  const errorCbRef = useRef(onError);
  const timerRef = useRef(null);

  useEffect(() => {
    finishedCbRef.current = onJobFinished;
  }, [onJobFinished]);

  useEffect(() => {
    errorCbRef.current = onError;
  }, [onError]);

  useEffect(() => {
    dismissedRef.current = dismissedIds;
  }, [dismissedIds]);

  const mergeServerJobs = useCallback((serverJobs) => {
    if (!Array.isArray(serverJobs)) return false;
    let hasActive = false;
    const finishedNow = [];

    for (const job of serverJobs) {
      const isActive = ACTIVE_STATUSES.has(job.status);
      if (isActive) {
        hasActive = true;
        trackedIdsRef.current.add(job.id);
      }

      const prev = prevStatusRef.current.get(job.id);
      if (prev && ACTIVE_STATUSES.has(prev) && !isActive) {
        finishedNow.push(job);
      }
      prevStatusRef.current.set(job.id, job.status);
    }

    const visible = serverJobs.filter(
      (job) =>
        (ACTIVE_STATUSES.has(job.status) || trackedIdsRef.current.has(job.id)) &&
        !dismissedRef.current.has(job.id),
    );
    setJobs(visible);

    for (const job of finishedNow) {
      finishedCbRef.current?.(job);
    }

    return hasActive;
  }, []);

  const pollNow = useCallback(async () => {
    try {
      const data = await api.listJobs();
      return mergeServerJobs(data?.jobs || []);
    } catch {
      return false;
    }
  }, [mergeServerJobs]);

  // Seed newly created jobs returned by POST /api/files/move|copy|delete
  useEffect(() => {
    if (!seedJobs?.length) return;
    let added = false;
    for (const job of seedJobs) {
      if (!job?.id) continue;
      if (!trackedIdsRef.current.has(job.id)) {
        trackedIdsRef.current.add(job.id);
        prevStatusRef.current.set(job.id, job.status);
        added = true;
      }
    }
    if (added) {
      setJobs((prev) => {
        const byId = new Map(prev.map((j) => [j.id, j]));
        for (const job of seedJobs) {
          if (job?.id && !dismissedRef.current.has(job.id)) {
            byId.set(job.id, job);
          }
        }
        return Array.from(byId.values());
      });
      pollNow();
    }
  }, [seedJobs, pollNow]);

  // Adaptive polling: fast (1000ms) while active, slow (12000ms) when idle & tab visible
  useEffect(() => {
    let cancelled = false;

    const schedule = (delayMs) => {
      clearTimeout(timerRef.current);
      if (cancelled) return;
      timerRef.current = setTimeout(tick, delayMs);
    };

    const tick = async () => {
      if (cancelled) return;
      if (document.hidden) {
        schedule(8000);
        return;
      }
      const hasActive = await pollNow();
      schedule(hasActive ? 1000 : 12000);
    };

    tick();

    const onVisibility = () => {
      if (!document.hidden) {
        clearTimeout(timerRef.current);
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      clearTimeout(timerRef.current);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [pollNow]);

  const handleCancel = async (id) => {
    try {
      const data = await api.cancelJob(id);
      if (data?.job) {
        setJobs((prev) => prev.map((j) => (j.id === id ? data.job : j)));
      }
      await pollNow();
    } catch (err) {
      errorCbRef.current?.(err.message || 'Gagal membatalkan proses.');
    }
  };

  const handleDismiss = (id) => {
    const next = new Set(dismissedRef.current);
    next.add(id);
    dismissedRef.current = next;
    setDismissedIds(next);
    setJobs((prev) => prev.filter((j) => j.id !== id));
  };

  const handleClearCompleted = () => {
    const completedIds = jobs
      .filter((j) => !ACTIVE_STATUSES.has(j.status))
      .map((j) => j.id);
    if (completedIds.length === 0) return;
    const next = new Set(dismissedRef.current);
    for (const id of completedIds) next.add(id);
    dismissedRef.current = next;
    setDismissedIds(next);
    setJobs((prev) => prev.filter((j) => ACTIVE_STATUSES.has(j.status)));
  };

  if (jobs.length === 0) return null;

  const hasFinished = jobs.some((j) => !ACTIVE_STATUSES.has(j.status));

  return (
    <section
      aria-label="Proses latar belakang"
      className="pointer-events-auto w-[calc(100vw-2rem)] max-w-sm overflow-hidden rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] shadow-[var(--ssm-shadow-lg)] sm:w-96"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)] px-3.5 py-2">
        <span className="text-xs font-semibold text-[var(--ssm-text)]">
          Proses Latar ({jobs.length})
        </span>
        {hasFinished && (
          <button
            type="button"
            onClick={handleClearCompleted}
            className="text-[11px] font-medium text-[var(--ssm-accent-text)] hover:underline"
          >
            Bersihkan selesai
          </button>
        )}
      </div>

      <div className="ssm-scroll max-h-60 divide-y divide-[var(--ssm-border)] overflow-y-auto">
        {jobs.map((job) => {
          const isActive = ACTIVE_STATUSES.has(job.status);
          const isDone = job.status === 'completed';
          const isFailed = job.status === 'failed';
          const isCancelled = job.status === 'cancelled';
          const progress = job.progress || {};
          const doneItems = Number(progress.doneItems || 0);
          const totalItems = Number(progress.totalItems || 0);
          const doneBytes = Number(progress.doneBytes || 0);
          const totalBytes = Number(progress.totalBytes || 0);

          let percent = null;
          if (isDone) {
            percent = 100;
          } else if (totalBytes > 0) {
            percent = Math.min(100, Math.round((doneBytes / totalBytes) * 100));
          } else if (totalItems > 0) {
            percent = Math.min(100, Math.round((doneItems / totalItems) * 100));
          }

          return (
            <div key={job.id} className="space-y-1.5 px-3.5 py-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2">
                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                      isFailed
                        ? 'bg-[var(--ssm-danger-soft)] text-[var(--ssm-danger)]'
                        : isDone
                          ? 'bg-[var(--ssm-success-soft)] text-[var(--ssm-success)]'
                          : isCancelled
                            ? 'bg-[var(--ssm-surface-subtle)] text-[var(--ssm-text-muted)]'
                            : 'bg-[var(--ssm-accent-soft)] text-[var(--ssm-accent-text)]'
                    }`}
                  >
                    {isActive ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : isDone ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : isFailed ? (
                      <AlertCircle className="h-3.5 w-3.5" />
                    ) : isCancelled ? (
                      <Slash className="h-3.5 w-3.5" />
                    ) : (
                      <JobIcon type={job.type} className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p
                      className="truncate text-xs font-medium text-[var(--ssm-text)]"
                      title={job.label}
                    >
                      {job.label}
                    </p>
                    <p className="text-[10px] tabular-nums text-[var(--ssm-text-muted)]">
                      {STATUS_LABELS[job.status] || job.status}
                      {totalItems > 0 ? ` · ${doneItems}/${totalItems} item` : ''}
                      {doneBytes > 0 ? ` · ${formatBytes(doneBytes)}` : ''}
                      {totalBytes > 0 ? ` / ${formatBytes(totalBytes)}` : ''}
                    </p>
                  </div>
                </div>

                {isActive ? (
                  <button
                    type="button"
                    onClick={() => handleCancel(job.id)}
                    className="min-h-[44px] shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium text-[var(--ssm-danger)] hover:bg-[var(--ssm-danger-soft)] sm:min-h-0"
                  >
                    Batal
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleDismiss(job.id)}
                    aria-label="Tutup status proses"
                    className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md text-[var(--ssm-text-muted)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] sm:h-6 sm:w-6 sm:min-h-0 sm:min-w-0"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ssm-surface-subtle)]">
                {percent === null && isActive ? (
                  <div className="h-full w-1/3 rounded-full bg-[var(--ssm-accent)]/60" />
                ) : (
                  <div
                    className={`h-full rounded-full transition-all duration-200 ${
                      isFailed
                        ? 'bg-[var(--ssm-danger)]'
                        : isCancelled
                          ? 'bg-[var(--ssm-text-muted)]'
                          : isDone
                            ? 'bg-[var(--ssm-success)]'
                            : 'bg-[var(--ssm-accent)]'
                    }`}
                    style={{ width: `${percent ?? 0}%` }}
                  />
                )}
              </div>

              {isActive && progress.currentPath && (
                <p
                  className="truncate text-[10px] tabular-nums text-[var(--ssm-text-muted)]"
                  title={progress.currentPath}
                >
                  {progress.currentPath}
                </p>
              )}

              {isFailed && job.error && (
                <p className="break-words text-[10px] text-[var(--ssm-danger)]">{job.error}</p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
