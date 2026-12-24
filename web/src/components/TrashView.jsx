import { useMemo } from 'react';
import {
  File,
  Folder,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { formatBytes, formatDateId } from '../lib/format.js';

export default function TrashView({
  items = [],
  loading = false,
  error = '',
  onRetry,
  onRestore,
  onDeletePermanent,
  onEmptyTrash,
}) {
  const totalBytes = useMemo(
    () => items.reduce((sum, it) => sum + (Number(it.size) || 0), 0),
    [items],
  );

  return (
    <div className="ssm-fade-in space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-[var(--ssm-border)] pb-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-lg font-semibold text-[var(--ssm-text)]">Sampah</h1>
          <p className="mt-0.5 text-xs tabular-nums text-[var(--ssm-text-secondary)]">
            {items.length > 0
              ? `${items.length} item · ${formatBytes(totalBytes)} tersimpan sementara`
              : 'Item yang dihapus sementara dapat dipulihkan ke lokasi asalnya.'}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-3.5 py-2 text-xs font-medium text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] sm:min-h-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Muat Ulang
          </button>
          <button
            type="button"
            disabled={items.length === 0 || loading}
            onClick={() => onEmptyTrash?.(items, totalBytes)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-[var(--ssm-danger)] px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 dark:text-slate-950 sm:min-h-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Kosongkan Sampah
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="rounded-lg border border-[var(--ssm-danger)]/40 bg-[var(--ssm-danger-soft)] p-5 text-center shadow-none">
          <p className="text-sm text-[var(--ssm-danger)]">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-[var(--ssm-accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--ssm-accent-hover)] dark:text-slate-950 sm:min-h-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Coba Lagi
          </button>
        </div>
      )}

      {/* Loading */}
      {loading ? (
        <div className="space-y-2 rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-4 shadow-none">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-14 rounded-md bg-[var(--ssm-surface-subtle)]" />
          ))}
        </div>
      ) : !error && items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-6 py-16 text-center shadow-none">
          <Trash2 className="mx-auto mb-3 h-10 w-10 text-[var(--ssm-text-muted)]" />
          <p className="text-sm font-medium text-[var(--ssm-text)]">Sampah kosong</p>
          <p className="mt-1 text-xs text-[var(--ssm-text-secondary)]">
            File atau folder yang Anda hapus sementara akan muncul di sini.
          </p>
        </div>
      ) : !error ? (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-hidden rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] shadow-none md:block">
            <div className="ssm-scroll overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)]/70 text-xs font-semibold text-[var(--ssm-text-muted)]">
                    <th className="px-4 py-3">Nama &amp; Lokasi asal</th>
                    <th className="px-3 py-3">Drive</th>
                    <th className="px-3 py-3">Ukuran</th>
                    <th className="px-3 py-3">Dihapus</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ssm-border)]">
                  {items.map((item) => (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-[var(--ssm-surface-hover)]"
                    >
                      <td className="max-w-[340px] px-4 py-3">
                        <div className="flex items-start gap-2.5">
                          {item.isDir ? (
                            <Folder className="mt-0.5 h-5 w-5 shrink-0 fill-current text-[var(--ssm-text-secondary)]" />
                          ) : (
                            <File className="mt-0.5 h-5 w-5 shrink-0 text-[var(--ssm-text-muted)]" />
                          )}
                          <div className="min-w-0">
                            <p
                              className="truncate font-medium text-[var(--ssm-text)]"
                              title={item.name}
                            >
                              {item.name}
                            </p>
                            <p
                              className="truncate text-[11px] tabular-nums text-[var(--ssm-text-muted)]"
                              title={item.originalPath}
                            >
                              {item.originalPath}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-1 rounded-md border border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)] px-2 py-0.5 text-xs tabular-nums text-[var(--ssm-text-secondary)]">
                          <HardDrive className="h-3 w-3" />
                          {item.drive || '-'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs tabular-nums text-[var(--ssm-text-secondary)]">
                        {item.isDir ? 'Folder' : formatBytes(item.size)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs tabular-nums text-[var(--ssm-text-secondary)]">
                        {formatDateId(item.deletedAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onRestore?.(item)}
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ssm-text)] hover:border-[var(--ssm-accent)] hover:text-[var(--ssm-accent-text)] sm:min-h-0"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Pulihkan
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeletePermanent?.(item)}
                            title="Hapus permanen"
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-transparent px-3 py-1.5 text-xs font-medium text-[var(--ssm-danger)] hover:bg-[var(--ssm-danger-soft)] sm:min-h-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile / Tablet cards */}
          <div className="space-y-2.5 md:hidden">
            {items.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-3.5 shadow-none"
              >
                <div className="flex items-start gap-2.5">
                  {item.isDir ? (
                    <Folder className="mt-0.5 h-5 w-5 shrink-0 fill-current text-[var(--ssm-text-secondary)]" />
                  ) : (
                    <File className="mt-0.5 h-5 w-5 shrink-0 text-[var(--ssm-text-muted)]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[var(--ssm-text)]">
                      {item.name}
                    </p>
                    <p className="truncate text-[11px] tabular-nums text-[var(--ssm-text-muted)]">
                      {item.originalPath}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums text-[var(--ssm-text-secondary)]">
                      <span className="rounded-sm bg-[var(--ssm-surface-subtle)] px-1.5 py-0.5">
                        {item.drive || '-'}
                      </span>
                      <span>{item.isDir ? 'Folder' : formatBytes(item.size)}</span>
                      <span>{formatDateId(item.deletedAt)}</span>
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex justify-end gap-2 border-t border-[var(--ssm-border)] pt-2.5">
                  <button
                    type="button"
                    onClick={() => onRestore?.(item)}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ssm-text)] hover:border-[var(--ssm-accent)] sm:min-h-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Pulihkan
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePermanent?.(item)}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-md bg-[var(--ssm-danger-soft)] px-3 py-1.5 text-xs font-medium text-[var(--ssm-danger)] sm:min-h-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus Permanen
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
