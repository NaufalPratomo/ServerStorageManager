import { useMemo, useState } from 'react';
import { Activity, RefreshCw, Search } from 'lucide-react';
import { formatDateId, getActionLabel } from '../lib/format.js';

const ACTION_BADGE_CLASSES = {
  upload:
    'bg-[var(--ssm-accent-soft)] text-[var(--ssm-accent-text)]',
  download:
    'bg-[var(--ssm-accent-soft)] text-[var(--ssm-accent-text)]',
  download_zip:
    'bg-[var(--ssm-accent-soft)] text-[var(--ssm-accent-text)]',
  mkdir:
    'bg-[var(--ssm-surface-subtle)] text-[var(--ssm-text-secondary)] border border-[var(--ssm-border)]',
  rename:
    'bg-[var(--ssm-surface-subtle)] text-[var(--ssm-text-secondary)] border border-[var(--ssm-border)]',
  move:
    'bg-[var(--ssm-warning-soft)] text-[var(--ssm-warning)]',
  copy:
    'bg-[var(--ssm-surface-subtle)] text-[var(--ssm-text-secondary)] border border-[var(--ssm-border)]',
  trash:
    'bg-[var(--ssm-warning-soft)] text-[var(--ssm-warning)]',
  delete:
    'bg-[var(--ssm-danger-soft)] text-[var(--ssm-danger)]',
  empty_trash:
    'bg-[var(--ssm-danger-soft)] text-[var(--ssm-danger)]',
  restore:
    'bg-[var(--ssm-accent-soft)] text-[var(--ssm-accent-text)]',
};

const DEFAULT_BADGE =
  'bg-[var(--ssm-surface-subtle)] text-[var(--ssm-text-secondary)] border border-[var(--ssm-border)]';

export default function ActivityView({
  items = [],
  loading = false,
  error = '',
  onRetry,
}) {
  const [actionFilter, setActionFilter] = useState('all');
  const [query, setQuery] = useState('');

  const availableActions = useMemo(() => {
    const set = new Set();
    for (const item of items) {
      if (item.action) set.add(item.action);
    }
    return Array.from(set);
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (actionFilter !== 'all' && item.action !== actionFilter) return false;
      if (!q) return true;
      const haystack = `${getActionLabel(item.action)} ${item.path || ''} ${item.detail || ''} ${item.clientIp || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [items, actionFilter, query]);

  return (
    <div className="ssm-fade-in space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-[var(--ssm-border)] pb-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-lg font-semibold text-[var(--ssm-text)]">Aktivitas</h1>
          <p className="mt-0.5 text-xs tabular-nums text-[var(--ssm-text-secondary)]">
            Riwayat terbaru tindakan pada server ({filtered.length} dari {items.length} catatan).
          </p>
        </div>

        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-[44px] shrink-0 items-center self-start gap-1.5 rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-3.5 py-2 text-xs font-medium text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] sm:min-h-0 sm:self-auto"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Muat Ulang
        </button>
      </div>

      {/* Filters */}
      {items.length > 0 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ssm-text-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter path, detail, atau IP klien..."
              aria-label="Filter aktivitas"
              className="h-11 w-full rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] pr-3 pl-9 text-xs text-[var(--ssm-text)] placeholder:text-[var(--ssm-text-muted)] focus:border-[var(--ssm-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ssm-accent)] focus-visible:ring-offset-1 sm:h-9"
            />
          </div>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            aria-label="Filter jenis aksi"
            className="h-11 rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-3 text-xs font-medium text-[var(--ssm-text)] focus:border-[var(--ssm-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ssm-accent)] focus-visible:ring-offset-1 sm:h-9"
          >
            <option value="all">Semua Aksi</option>
            {availableActions.map((act) => (
              <option key={act} value={act}>
                {getActionLabel(act)}
              </option>
            ))}
          </select>
        </div>
      )}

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
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-11 rounded-md bg-[var(--ssm-surface-subtle)]" />
          ))}
        </div>
      ) : !error && filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-6 py-16 text-center shadow-none">
          <Activity className="mx-auto mb-3 h-9 w-9 text-[var(--ssm-text-muted)]" />
          <p className="text-sm font-medium text-[var(--ssm-text)]">
            {items.length === 0 ? 'Belum ada catatan aktivitas' : 'Tidak ada hasil yang cocok'}
          </p>
          <p className="mt-1 text-xs text-[var(--ssm-text-secondary)]">
            {items.length === 0
              ? 'Semua operasi file seperti unggah, pindah, dan hapus akan dicatat di sini.'
              : 'Coba ubah filter aksi atau kata kunci pencarian.'}
          </p>
        </div>
      ) : !error ? (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-hidden rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] shadow-none md:block">
            <div className="ssm-scroll overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)]/70 font-semibold text-[var(--ssm-text-muted)]">
                    <th className="px-4 py-3">Waktu (WIB)</th>
                    <th className="px-3 py-3">Aksi</th>
                    <th className="px-3 py-3">Path</th>
                    <th className="px-3 py-3">Detail</th>
                    <th className="px-4 py-3 text-right">IP Klien</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ssm-border)]">
                  {filtered.map((item) => (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-[var(--ssm-surface-hover)]"
                    >
                      <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-[var(--ssm-text-secondary)]">
                        {formatDateId(item.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${
                            ACTION_BADGE_CLASSES[item.action] || DEFAULT_BADGE
                          }`}
                        >
                          {getActionLabel(item.action)}
                        </span>
                      </td>
                      <td
                        className="max-w-[260px] truncate px-3 py-2.5 text-[11px] tabular-nums text-[var(--ssm-text)]"
                        title={item.path || '-'}
                      >
                        {item.path || '-'}
                      </td>
                      <td
                        className="max-w-[260px] truncate px-3 py-2.5 text-[var(--ssm-text-secondary)]"
                        title={item.detail || '-'}
                      >
                        {item.detail || '-'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right text-[11px] tabular-nums text-[var(--ssm-text-muted)]">
                        {item.clientIp || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile cards */}
          <div className="space-y-2 md:hidden">
            {filtered.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-3.5 shadow-none"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${
                      ACTION_BADGE_CLASSES[item.action] || DEFAULT_BADGE
                    }`}
                  >
                    {getActionLabel(item.action)}
                  </span>
                  <span className="text-[10px] tabular-nums text-[var(--ssm-text-muted)]">
                    {item.clientIp || '-'}
                  </span>
                </div>
                {item.path && (
                  <p className="mt-2 truncate text-[11px] tabular-nums text-[var(--ssm-text)]">
                    {item.path}
                  </p>
                )}
                {item.detail && (
                  <p className="mt-1 text-xs text-[var(--ssm-text-secondary)]">{item.detail}</p>
                )}
                <p className="mt-1.5 text-[10px] tabular-nums text-[var(--ssm-text-muted)]">
                  {formatDateId(item.createdAt)}
                </p>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
