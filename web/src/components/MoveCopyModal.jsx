import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Copy,
  Folder,
  FolderInput,
  FolderPlus,
  HardDrive,
  Lock,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import * as api from '../lib/api.js';
import { buildBreadcrumbs, getDriveRoot, getParentPath } from '../lib/format.js';

function isSameOrDescendant(targetPath, basePath) {
  if (!targetPath || !basePath) return false;
  const targetLower = targetPath.toLowerCase().replace(/\\+$/, '');
  const baseLower = basePath.toLowerCase().replace(/\\+$/, '');
  if (!baseLower) return false;
  return targetLower === baseLower || targetLower.startsWith(`${baseLower}\\`);
}

const CONFLICT_OPTIONS = [
  { value: 'rename', label: 'Ganti nama otomatis' },
  { value: 'overwrite', label: 'Timpa (gabung folder)' },
  { value: 'skip', label: 'Lewati' },
];

export default function MoveCopyModal({
  mode = 'move',
  items = [],
  drives = [],
  initialPath = '',
  onClose,
  onConfirm,
  onRequestSystemConfirm,
}) {
  const startPath = useMemo(() => {
    if (initialPath) return initialPath;
    if (items[0]?.path) {
      const parent = getParentPath(items[0].path);
      if (parent) return parent;
    }
    const firstWritable = drives.find((d) => !d.offline && !d.readOnly);
    const firstOnline = firstWritable || drives.find((d) => !d.offline);
    return firstOnline ? firstOnline.id : '';
  }, [initialPath, items, drives]);

  const [destPath, setDestPath] = useState(startPath);
  const [folders, setFolders] = useState([]);
  const [dirMeta, setDirMeta] = useState({
    isSystem: false,
    isProtected: false,
    isReadOnly: false,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState('rename');
  const [submitting, setSubmitting] = useState(false);

  // Inline new folder creation
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [mkdirBusy, setMkdirBusy] = useState(false);
  const [mkdirError, setMkdirError] = useState('');

  const reqSeqRef = useRef(0);

  const loadDir = useCallback(async (target) => {
    if (!target) return;
    const reqId = ++reqSeqRef.current;
    setLoading(true);
    setError('');
    try {
      const data = await api.listFiles({
        path: target,
        sort: 'name',
        dir: 'asc',
        showHidden: false,
      });
      if (reqId !== reqSeqRef.current) return;
      setDestPath(data.path);
      setDirMeta({
        isSystem: Boolean(data.isSystem),
        isProtected: Boolean(data.isProtected),
        isReadOnly: Boolean(data.isReadOnly),
      });
      setFolders((data.items || []).filter((it) => it.isDir));
    } catch (err) {
      if (reqId !== reqSeqRef.current) return;
      setError(err.message || 'Gagal memuat folder tujuan.');
      setFolders([]);
    } finally {
      if (reqId === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (startPath) {
      loadDir(startPath);
    }
  }, [startPath, loadDir]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [submitting, onClose]);

  const activeDrive = useMemo(() => {
    const root = getDriveRoot(destPath).toUpperCase();
    return drives.find((d) => d.id.toUpperCase() === root) || null;
  }, [destPath, drives]);

  const breadcrumbs = useMemo(() => buildBreadcrumbs(destPath), [destPath]);

  const invalidReason = useMemo(() => {
    if (!destPath) return 'Pilih folder tujuan terlebih dahulu.';
    if (activeDrive?.offline) return 'Drive tujuan sedang offline.';
    if (activeDrive?.readOnly || dirMeta.isReadOnly) {
      return 'Drive tujuan bersifat read-only.';
    }
    if (dirMeta.isProtected) {
      return 'Folder tujuan dilindungi dan tidak dapat dimodifikasi.';
    }
    for (const item of items) {
      if (item.isDir && isSameOrDescendant(destPath, item.path)) {
        return `Tidak dapat ${mode === 'move' ? 'memindahkan' : 'menyalin'} "${item.name}" ke dalam dirinya sendiri.`;
      }
    }
    if (mode === 'move' && items.length > 0) {
      const allSameParent = items.every((item) => {
        const parent = getParentPath(item.path);
        return parent && parent.toLowerCase().replace(/\\+$/, '') === destPath.toLowerCase().replace(/\\+$/, '');
      });
      if (allSameParent) {
        return 'Item sudah berada di folder ini.';
      }
    }
    return '';
  }, [destPath, activeDrive, dirMeta, items, mode]);

  const canCreateFolder =
    Boolean(destPath) && !loading && !activeDrive?.offline && !activeDrive?.readOnly && !dirMeta.isReadOnly && !dirMeta.isProtected;

  const handleCreateFolder = async (e, confirmSystem = false) => {
    e?.preventDefault?.();
    const trimmed = newFolderName.trim();
    if (!trimmed) {
      setMkdirError('Nama folder tidak boleh kosong.');
      return;
    }
    setMkdirBusy(true);
    setMkdirError('');
    try {
      const created = await api.createFolder({
        parentPath: destPath,
        name: trimmed,
        confirmSystem,
      });
      setCreatingFolder(false);
      setNewFolderName('');
      await loadDir(created.path || destPath);
    } catch (err) {
      if (err?.requiresConfirm && typeof onRequestSystemConfirm === 'function') {
        onRequestSystemConfirm({
          title: 'Konfirmasi Folder Sistem',
          message: err.message,
          confirmLabel: 'Buat Folder',
          onConfirm: async () => {
            await handleCreateFolder(null, true);
          },
        });
      } else {
        setMkdirError(err.message || 'Gagal membuat folder.');
      }
    } finally {
      setMkdirBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (invalidReason || submitting) return;
    setSubmitting(true);
    try {
      await onConfirm?.({ destinationDir: destPath, conflict });
    } finally {
      setSubmitting(false);
    }
  };

  const parentPath = getParentPath(destPath);
  const title = mode === 'move' ? 'Pindahkan Item' : 'Salin Item';
  const summaryLabel =
    items.length === 1 ? `"${items[0].name}"` : `${items.length} item terpilih`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ssm-movecopy-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 sm:p-4"
      onClick={() => !submitting && onClose?.()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ssm-fade-in flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] shadow-[var(--ssm-shadow-lg)]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--ssm-border)] px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[var(--ssm-accent-soft)] text-[var(--ssm-accent-text)]">
              {mode === 'move' ? (
                <FolderInput className="h-5 w-5" />
              ) : (
                <Copy className="h-5 w-5" />
              )}
            </span>
            <div className="min-w-0">
              <h2
                id="ssm-movecopy-title"
                className="text-base font-semibold text-[var(--ssm-text)]"
              >
                {title}
              </h2>
              <p className="truncate text-xs text-[var(--ssm-text-secondary)]">
                Pilih folder tujuan untuk {summaryLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Tutup dialog"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md p-1 text-[var(--ssm-text-muted)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] sm:min-h-8 sm:min-w-8"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Drive selector strip */}
        <div className="ssm-scroll flex gap-1.5 overflow-x-auto border-b border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)]/60 px-4 py-2.5">
          {drives.map((drive) => {
            const isActive =
              getDriveRoot(destPath).toUpperCase() === drive.id.toUpperCase();
            return (
              <button
                key={drive.id}
                type="button"
                disabled={drive.offline}
                onClick={() => loadDir(drive.id)}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-md border px-3 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-0 ${
                  isActive
                    ? 'border-[var(--ssm-accent)] bg-[var(--ssm-accent-soft)] text-[var(--ssm-accent-text)]'
                    : 'border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)]'
                }`}
              >
                <HardDrive className="h-3.5 w-3.5" />
                <span>{drive.id.replace(/\\$/, '')}</span>
                {drive.label && (
                  <span className="max-w-[90px] truncate opacity-75">{drive.label}</span>
                )}
                {drive.readOnly && <Lock className="h-3 w-3 opacity-70" />}
              </button>
            );
          })}
        </div>

        {/* Current path breadcrumb & inline New Folder button */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--ssm-border)] px-4 py-2">
          <div className="ssm-scroll flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto text-xs">
            <button
              type="button"
              disabled={!parentPath}
              onClick={() => parentPath && loadDir(parentPath)}
              aria-label="Naik ke folder induk"
              className="mr-1 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-hover)] disabled:opacity-35 sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            {breadcrumbs.map((crumb, idx) => (
              <span key={crumb.path} className="inline-flex shrink-0 items-center">
                {idx > 0 && (
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--ssm-text-muted)]" />
                )}
                <button
                  type="button"
                  onClick={() => loadDir(crumb.path)}
                  className={`max-w-[140px] truncate rounded-md px-1.5 py-1 hover:bg-[var(--ssm-surface-hover)] ${
                    idx === breadcrumbs.length - 1
                      ? 'font-semibold text-[var(--ssm-text)]'
                      : 'text-[var(--ssm-text-secondary)]'
                  }`}
                >
                  {crumb.label}
                </button>
              </span>
            ))}
          </div>

          <button
            type="button"
            disabled={!canCreateFolder}
            onClick={() => {
              setCreatingFolder((prev) => !prev);
              setMkdirError('');
              setNewFolderName('');
            }}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-2.5 py-1 text-xs font-medium text-[var(--ssm-text-secondary)] hover:border-[var(--ssm-accent)] hover:text-[var(--ssm-accent-text)] disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-0"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Folder Baru</span>
          </button>
        </div>

        {/* Inline mkdir form */}
        {creatingFolder && (
          <form
            onSubmit={handleCreateFolder}
            className="border-b border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)]/50 px-4 py-2.5"
          >
            <div className="flex items-center gap-2">
              <input
                type="text"
                autoFocus
                value={newFolderName}
                onChange={(e) => {
                  setNewFolderName(e.target.value);
                  setMkdirError('');
                }}
                placeholder="Nama folder baru..."
                className="h-11 min-w-0 flex-1 rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-2.5 text-xs text-[var(--ssm-text)] focus:border-[var(--ssm-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ssm-accent)] focus-visible:ring-offset-1 sm:h-8"
              />
              <button
                type="submit"
                disabled={mkdirBusy}
                className="min-h-[44px] rounded-md bg-[var(--ssm-accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--ssm-accent-hover)] disabled:opacity-50 dark:text-slate-950 sm:min-h-0"
              >
                {mkdirBusy ? '...' : 'Buat'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatingFolder(false);
                  setMkdirError('');
                }}
                className="min-h-[44px] rounded-md px-2 py-1.5 text-xs text-[var(--ssm-text-muted)] hover:bg-[var(--ssm-surface-hover)] sm:min-h-0"
              >
                Batal
              </button>
            </div>
            {mkdirError && (
              <p className="mt-1.5 text-[11px] text-[var(--ssm-danger)]">{mkdirError}</p>
            )}
          </form>
        )}

        {/* Folder list */}
        <div className="ssm-scroll min-h-[200px] flex-1 overflow-y-auto px-2 py-2">
          {error ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <p className="text-sm text-[var(--ssm-danger)]">{error}</p>
              <button
                type="button"
                onClick={() => loadDir(destPath)}
                className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-[var(--ssm-accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--ssm-accent-hover)] dark:text-slate-950 sm:min-h-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Coba Lagi
              </button>
            </div>
          ) : loading ? (
            <div className="space-y-1.5 p-2">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-9 rounded-md bg-[var(--ssm-surface-subtle)]"
                />
              ))}
            </div>
          ) : folders.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-xs text-[var(--ssm-text-muted)]">
              <Folder className="mb-2 h-8 w-8 opacity-50" />
              <p>Tidak ada subfolder di dalam folder ini.</p>
            </div>
          ) : (
            <ul className="space-y-0.5">
              {folders.map((folder) => {
                const isSourceFolder = items.some(
                  (it) => it.isDir && isSameOrDescendant(folder.path, it.path),
                );
                const disabled = isSourceFolder;
                return (
                  <li key={folder.path}>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => loadDir(folder.path)}
                      className="flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-[var(--ssm-surface-hover)] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-0"
                    >
                      <Folder className="h-4.5 w-4.5 shrink-0 fill-current text-[var(--ssm-text-secondary)]" />
                      <span className="min-w-0 flex-1 truncate font-medium text-[var(--ssm-text)]">
                        {folder.name}
                      </span>
                      {folder.isProtected && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-[var(--ssm-danger-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ssm-danger)]">
                          <Lock className="h-2.5 w-2.5" />
                          Dilindungi
                        </span>
                      )}
                      {folder.isSystem && !folder.isProtected && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-[var(--ssm-warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ssm-warning)]">
                          <ShieldAlert className="h-2.5 w-2.5" />
                          Sistem
                        </span>
                      )}
                      <ChevronRight className="h-4 w-4 shrink-0 text-[var(--ssm-text-muted)]" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Status banner */}
        {(invalidReason || (dirMeta.isSystem && !dirMeta.isProtected)) && (
          <div
            className={`mx-4 mb-2 flex items-center gap-2 rounded-md px-3 py-2 text-xs ${
              invalidReason
                ? 'bg-[var(--ssm-danger-soft)] text-[var(--ssm-danger)]'
                : 'bg-[var(--ssm-warning-soft)] text-[var(--ssm-warning)]'
            }`}
          >
            {invalidReason ? (
              <Lock className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>
              {invalidReason ||
                'Folder sistem Windows: konfirmasi tambahan akan diminta saat menyimpan.'}
            </span>
          </div>
        )}

        {/* Footer: conflict selector + actions */}
        <div className="flex flex-col gap-3 border-t border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)]/50 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex items-center gap-2 text-xs text-[var(--ssm-text-secondary)]">
            <span className="shrink-0">Jika bentrok:</span>
            <select
              value={conflict}
              onChange={(e) => setConflict(e.target.value)}
              className="min-h-[44px] rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ssm-text)] focus:border-[var(--ssm-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ssm-accent)] focus-visible:ring-offset-1 sm:min-h-0"
            >
              {CONFLICT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[44px] rounded-md px-4 py-2 text-sm font-medium text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] sm:min-h-0"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={Boolean(invalidReason) || submitting || loading}
              onClick={handleSubmit}
              className="min-h-[44px] rounded-md bg-[var(--ssm-accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--ssm-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-950 sm:min-h-0"
            >
              {submitting
                ? 'Memproses...'
                : mode === 'move'
                  ? 'Pindah ke Sini'
                  : 'Salin ke Sini'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
