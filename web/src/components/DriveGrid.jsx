import { useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Disc,
  HardDrive,
  Network,
  RefreshCw,
  Usb,
} from 'lucide-react';
import {
  formatBytes,
  getCapacityTone,
  getDriveTypeLabel,
  getUsagePercent,
} from '../lib/format.js';

function DriveIcon({ type, className = 'h-5 w-5' }) {
  switch (type) {
    case 'network':
      return <Network className={className} />;
    case 'removable':
      return <Usb className={className} />;
    case 'optical':
      return <Disc className={className} />;
    default:
      return <HardDrive className={className} />;
  }
}

function getToneClasses(tone) {
  if (tone === 'danger') {
    return {
      bar: 'bg-[var(--ssm-danger)]',
      text: 'text-[var(--ssm-danger)]',
      icon: 'text-[var(--ssm-danger)]',
    };
  }
  if (tone === 'warning') {
    return {
      bar: 'bg-[var(--ssm-warning)]',
      text: 'text-[var(--ssm-warning)]',
      icon: 'text-[var(--ssm-warning)]',
    };
  }
  return {
    bar: 'bg-[var(--ssm-accent)]',
    text: 'text-[var(--ssm-accent-text)]',
    icon: 'text-[var(--ssm-accent)]',
  };
}

function DriveBadges({ drive }) {
  const hasTypeTag = drive.type === 'network' || drive.type === 'removable' || drive.type === 'optical';
  if (!hasTypeTag && !drive.readOnly && !drive.offline) return null;
  const typeLabel = getDriveTypeLabel(drive.type);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {hasTypeTag && (
        <span className="rounded-sm bg-[var(--ssm-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--ssm-text-secondary)]">
          {typeLabel}
        </span>
      )}
      {drive.readOnly && (
        <span className="rounded-sm bg-[var(--ssm-warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--ssm-warning)]">
          Read-only
        </span>
      )}
      {drive.offline && (
        <span className="rounded-sm bg-[var(--ssm-surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--ssm-text-muted)]">
          Offline
        </span>
      )}
    </div>
  );
}

export default function DriveGrid({
  drives = [],
  server = null,
  loading = false,
  error = '',
  onRetry,
  onSelectDrive,
}) {
  const [copiedUrl, setCopiedUrl] = useState('');

  const onlineDrives = drives.filter((d) => !d.offline && d.total > 0);
  const totalCapacity = onlineDrives.reduce((sum, d) => sum + (d.total || 0), 0);
  const totalUsed = onlineDrives.reduce((sum, d) => sum + (d.used || 0), 0);
  const totalFree = Math.max(0, totalCapacity - totalUsed);

  const lanUrls =
    server?.ips?.length > 0
      ? server.ips.map((ip) => `http://${ip}:${server.port || 3000}`)
      : server?.port
        ? [`http://localhost:${server.port}`]
        : [];

  const handleCopy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedUrl(text);
      setTimeout(() => setCopiedUrl((prev) => (prev === text ? '' : prev)), 1800);
    } catch {
      // Clipboard API may be unavailable on non-HTTPS LAN origins
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopiedUrl(text);
        setTimeout(() => setCopiedUrl((prev) => (prev === text ? '' : prev)), 1800);
      } finally {
        ta.remove();
      }
    }
  };

  if (error) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-[var(--ssm-danger-soft)] text-[var(--ssm-danger)]">
          <AlertCircle className="h-6 w-6" />
        </div>
        <h2 className="text-base font-semibold text-[var(--ssm-text)]">
          Gagal memuat daftar drive
        </h2>
        <p className="mt-1.5 text-sm text-[var(--ssm-text-secondary)]">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[var(--ssm-accent)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--ssm-accent-hover)] sm:min-h-0 dark:text-[#111315]"
        >
          <RefreshCw className="h-4 w-4" />
          Coba Lagi
        </button>
      </div>
    );
  }

  const totalPercent = totalCapacity > 0 ? getUsagePercent(totalUsed, totalCapacity) : 0;
  const totalTone = getCapacityTone(totalPercent);
  const totalToneCls = getToneClasses(totalTone);

  return (
    <div className="ssm-fade-in space-y-5">
      {/* Page Title & LAN Access (Indolakto header bar rhythm) */}
      {server && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-[var(--ssm-text)]">
                {server.hostname || 'Server Lokal'}
              </h1>
              <span className="rounded-md bg-[var(--ssm-accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--ssm-accent-text)]">
                {server.platform === 'win32' ? 'Windows' : server.platform || 'Host'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[var(--ssm-text-muted)]">
              Ringkasan kapasitas dan akses cepat seluruh drive server
            </p>
          </div>

          {lanUrls.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--ssm-text-muted)]">
                Akses LAN:
              </span>
              {lanUrls.slice(0, 3).map((url) => {
                const isCopied = copiedUrl === url;
                return (
                  <button
                    key={url}
                    type="button"
                    onClick={() => handleCopy(url)}
                    title={`Salin alamat ${url}`}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ssm-text)] tabular-nums transition-colors hover:border-[var(--ssm-accent)] hover:bg-[var(--ssm-accent-soft)] hover:text-[var(--ssm-accent-text)] sm:min-h-0"
                  >
                    <span>{url}</span>
                    {isCopied ? (
                      <Check className="h-3.5 w-3.5 text-[var(--ssm-success)]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-[var(--ssm-text-muted)]" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Unified Storage Overview Card (shown below xl; on xl+ the right StoragePanel shows the live semi-circle gauge) */}
      {drives.length > 0 && (
        <section
          aria-label="Ringkasan kapasitas penyimpanan"
          className="rounded-xl border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-4 sm:p-5 xl:hidden"
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-semibold text-[var(--ssm-text)]">
                    Kapasitas gabungan server
                  </span>
                  <span className="text-xs text-[var(--ssm-text-muted)] tabular-nums">
                    {onlineDrives.length} aktif dari {drives.length} drive
                  </span>
                </div>
                <span className={`text-sm font-semibold tabular-nums ${totalToneCls.text}`}>
                  {Math.round(totalPercent)}% terpakai
                </span>
              </div>
              <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-[var(--ssm-surface-subtle)]">
                <div
                  className={`h-full rounded-full transition-all ${totalToneCls.bar}`}
                  style={{ width: `${totalPercent > 0 ? Math.max(1.5, Math.round(totalPercent)) : 0}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 border-t border-[var(--ssm-border)] pt-3 lg:shrink-0 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
              <div>
                <div className="text-xs text-[var(--ssm-text-muted)]">Terpakai</div>
                <div className="mt-0.5 text-base font-bold text-[var(--ssm-text)] tabular-nums">
                  {formatBytes(totalUsed)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--ssm-text-muted)]">Tersedia</div>
                <div className="mt-0.5 text-base font-bold text-[var(--ssm-success)] tabular-nums">
                  {formatBytes(totalFree)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--ssm-text-muted)]">Total</div>
                <div className="mt-0.5 text-base font-bold text-[var(--ssm-text)] tabular-nums">
                  {formatBytes(totalCapacity)}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Loading Skeleton */}
      {loading && drives.length === 0 ? (
        <div className="space-y-4">
          <div className="h-28 rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-5">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="space-y-2">
                <div className="h-4 w-44 rounded-sm bg-[var(--ssm-surface-subtle)]" />
                <div className="h-3 w-32 rounded-sm bg-[var(--ssm-surface-subtle)]" />
              </div>
              <div className="w-full space-y-2 md:max-w-sm">
                <div className="h-2 w-full rounded-full bg-[var(--ssm-surface-subtle)]" />
                <div className="h-3 w-40 rounded-sm bg-[var(--ssm-surface-subtle)]" />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-40 rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-5"
              >
                <div className="space-y-2">
                  <div className="h-4 w-2/3 rounded-sm bg-[var(--ssm-surface-subtle)]" />
                  <div className="h-3 w-1/3 rounded-sm bg-[var(--ssm-surface-subtle)]" />
                </div>
                <div className="mt-8 h-2 w-full rounded-full bg-[var(--ssm-surface-subtle)]" />
                <div className="mt-3 flex justify-between">
                  <div className="h-3 w-20 rounded-sm bg-[var(--ssm-surface-subtle)]" />
                  <div className="h-3 w-12 rounded-sm bg-[var(--ssm-surface-subtle)]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : drives.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-6 py-14 text-center">
          <HardDrive className="mx-auto mb-3 h-9 w-9 text-[var(--ssm-text-muted)]" />
          <p className="text-sm font-medium text-[var(--ssm-text)]">
            Tidak ada drive yang terdeteksi
          </p>
          <p className="mt-1 text-xs text-[var(--ssm-text-muted)]">
            Klik tombol Muat Ulang untuk memindai ulang penyimpanan server.
          </p>
        </div>
      ) : (
        <section aria-label="Daftar drive">
          <div className="overflow-hidden rounded-xl border border-[var(--ssm-border)] bg-[var(--ssm-surface)]">
            <div className="flex items-center justify-between border-b border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)]/60 px-4 py-3 sm:px-5">
              <h2 className="text-sm font-semibold text-[var(--ssm-text)]">
                Semua drive
              </h2>
              <span className="text-xs text-[var(--ssm-text-muted)] tabular-nums">
                {drives.length} penyimpanan
              </span>
            </div>

            <div className="divide-y divide-[var(--ssm-border)]">
              {drives.map((drive) => {
                const percent = getUsagePercent(drive.used, drive.total);
                const tone = getCapacityTone(percent);
                const toneCls = getToneClasses(tone);
                const label = drive.name || `Drive ${getDriveTypeLabel(drive.type)}`;
                const isOsDrive = String(drive.letter || '').toUpperCase() === 'C';

                return (
                  <button
                    key={drive.id}
                    type="button"
                    disabled={drive.offline}
                    onClick={() => onSelectDrive?.(drive)}
                    className="group w-full px-4 py-4 text-left transition-colors hover:bg-[var(--ssm-surface-hover)] disabled:opacity-60 disabled:hover:bg-transparent sm:px-5"
                  >
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-8">
                      <div className="flex min-w-0 items-start gap-3">
                        <DriveIcon
                          type={drive.type}
                          className={`mt-0.5 h-5 w-5 shrink-0 ${
                            drive.offline ? 'text-[var(--ssm-text-muted)]' : toneCls.icon
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-[15px] font-semibold text-[var(--ssm-text)]">
                              {label}
                            </span>
                            <span className="rounded-sm bg-[var(--ssm-surface-subtle)] px-1.5 py-0.5 text-xs font-semibold text-[var(--ssm-text-secondary)] tabular-nums">
                              {drive.letter}:
                            </span>
                            {isOsDrive && (
                              <span className="rounded-md bg-[var(--ssm-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--ssm-accent-text)]">
                                Sistem operasi
                              </span>
                            )}
                            <DriveBadges drive={drive} />
                          </div>
                          <p className="mt-0.5 truncate text-xs text-[var(--ssm-text-muted)] tabular-nums">
                            {drive.id}
                            {drive.fileSystem ? ` · ${drive.fileSystem}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="w-full md:max-w-sm">
                        {drive.offline ? (
                          <p className="text-xs text-[var(--ssm-text-muted)]">
                            Drive sedang tidak dapat diakses.
                          </p>
                        ) : drive.total > 0 ? (
                          <>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--ssm-surface-subtle)]">
                              <div
                                className={`h-full rounded-full transition-all ${toneCls.bar}`}
                                style={{
                                  width: `${percent > 0 ? Math.max(1.5, Math.round(percent)) : 0}%`,
                                }}
                              />
                            </div>
                            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs tabular-nums">
                              <span className="text-[var(--ssm-text-secondary)]">
                                Terpakai{' '}
                                <strong className="font-semibold text-[var(--ssm-text)]">
                                  {formatBytes(drive.used)}
                                </strong>{' '}
                                / {formatBytes(drive.total)} · Sisa {formatBytes(drive.free)}
                              </span>
                              <span className={`shrink-0 font-semibold ${toneCls.text}`}>
                                {Math.round(percent)}%
                              </span>
                            </div>
                          </>
                        ) : (
                          <p className="text-xs text-[var(--ssm-text-muted)]">
                            Informasi kapasitas tidak tersedia.
                          </p>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
