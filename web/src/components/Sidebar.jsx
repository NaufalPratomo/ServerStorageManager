import {
  Activity,
  Clock,
  Disc,
  HardDrive,
  Info,
  Network,
  Star,
  Trash2,
  Usb,
  X,
} from 'lucide-react';
import {
  formatBytes,
  getCapacityTone,
  getDriveRoot,
  getDriveTypeLabel,
  getUsagePercent,
} from '../lib/format.js';

function DriveIcon({ type, className = 'w-4 h-4' }) {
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

function getBarColor(tone) {
  if (tone === 'danger') return 'bg-[var(--ssm-danger)]';
  if (tone === 'warning') return 'bg-[var(--ssm-warning)]';
  return 'bg-[var(--ssm-accent)]';
}

const NAV_ITEMS = [
  { id: 'drives', label: 'Semua drive', icon: HardDrive },
  { id: 'recent', label: 'Terbaru', icon: Clock },
  { id: 'favorites', label: 'Favorit', icon: Star },
  { id: 'trash', label: 'Sampah', icon: Trash2 },
  { id: 'activity', label: 'Aktivitas', icon: Activity },
  { id: 'about', label: 'Tentang', icon: Info },
];

export default function Sidebar({
  open,
  onClose,
  activeView,
  onNavigateView,
  drives = [],
  currentPath = '',
  onSelectDrive,
  trashCount = 0,
  serverName = '',
}) {
  const currentDriveRoot = getDriveRoot(currentPath).toUpperCase();

  const sidebarContent = (
    <aside
      aria-label="Navigasi utama"
      className="flex h-full w-64 flex-col border-r border-[var(--ssm-border)] bg-[var(--ssm-surface)] select-none"
    >
      {/* Brand header aligned with TopBar (Indolakto layout style) */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-[var(--ssm-border)] px-5 lg:h-[72px]">
        <button
          type="button"
          onClick={() => {
            onNavigateView('drives');
            onClose?.();
          }}
          className="flex min-h-[44px] items-center gap-2.5 rounded-lg py-1 pr-2 text-left transition-colors hover:opacity-90 lg:min-h-0"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#3162d4]">
            <svg
              viewBox="0 0 32 32"
              className="h-9 w-9"
              aria-hidden="true"
            >
              <rect width="32" height="32" rx="8" fill="#3162d4" />
              <path
                d="M8 11a2 2 0 0 1 2-2h4.2l2 2H22a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V11z"
                fill="#ffffff"
              />
            </svg>
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block text-[14px] font-bold tracking-tight text-[var(--ssm-text)]">
              Server Storage Manager
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup menu"
          className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--ssm-text-muted)] transition-colors hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Scrollable Navigation (clean Cloudo sidebar) */}
      <div className="ssm-scroll flex-1 overflow-y-auto px-3 pt-4 pb-4">
        <div className="mb-1.5 px-3 text-[11px] font-bold text-[var(--ssm-text-muted)]">
          Navigasi utama
        </div>
        <nav aria-label="Menu utama" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.id === 'drives'
                ? activeView === 'drives'
                : activeView === item.id;

            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  onNavigateView(item.id);
                  onClose?.();
                }}
                className={`group relative flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-all lg:min-h-0 ${
                  isActive
                    ? 'bg-[var(--ssm-accent-soft)] font-semibold text-[var(--ssm-accent-text)]'
                    : 'font-medium text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-subtle)] hover:text-[var(--ssm-text)]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    isActive
                      ? 'text-[var(--ssm-accent)]'
                      : 'text-[var(--ssm-text-muted)] group-hover:text-[var(--ssm-text-secondary)]'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
                {item.id === 'trash' && trashCount > 0 && (
                  <span className="ml-auto rounded-md bg-[var(--ssm-surface-subtle)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--ssm-text-secondary)] tabular-nums">
                    {trashCount > 99 ? '99+' : trashCount}
                  </span>
                )}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1/2 right-0 h-6 w-1 -translate-y-1/2 rounded-l-full bg-[var(--ssm-accent)]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Quick Drives List */}
        {drives.length > 0 && (
          <div className="mt-6">
            <div className="mb-1.5 px-3 text-[11px] font-bold text-[var(--ssm-text-muted)]">
              Drive penyimpanan
            </div>
            <div className="space-y-1">
              {drives.map((drive) => {
                const isActive =
                  activeView === 'files' &&
                  currentDriveRoot === drive.id.toUpperCase();
                const percent = getUsagePercent(drive.used, drive.total);
                const tone = getCapacityTone(percent);
                const displayName = drive.name || getDriveTypeLabel(drive.type);

                return (
                  <button
                    key={drive.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    disabled={drive.offline}
                    onClick={() => {
                      onSelectDrive(drive);
                      onClose?.();
                    }}
                    className={`relative min-h-[44px] w-full rounded-lg px-3 py-2 text-left transition-colors disabled:opacity-50 lg:min-h-0 ${
                      isActive
                        ? 'bg-[var(--ssm-accent-soft)] font-semibold text-[var(--ssm-accent-text)]'
                        : 'text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-subtle)] hover:text-[var(--ssm-text)]'
                    }`}
                  >
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute top-1/2 right-0 h-6 w-1 -translate-y-1/2 rounded-l-full bg-[var(--ssm-accent)]"
                      />
                    )}
                    <div className="flex items-center gap-2.5">
                      <DriveIcon
                        type={drive.type}
                        className={`h-4 w-4 shrink-0 ${
                          isActive
                            ? 'text-[var(--ssm-accent)]'
                            : 'text-[var(--ssm-text-muted)]'
                        }`}
                      />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium tabular-nums">
                        {drive.letter}:{' '}
                        <span className="font-normal opacity-85">{displayName}</span>
                      </span>
                      {drive.offline && (
                        <span className="rounded-sm bg-[var(--ssm-surface-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ssm-text-muted)]">
                          Offline
                        </span>
                      )}
                    </div>

                    {!drive.offline && drive.total > 0 && (
                      <div className="mt-1.5 pl-6.5">
                        <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--ssm-border)]">
                          <div
                            className={`h-full rounded-full transition-all ${getBarColor(tone)}`}
                            style={{ width: `${percent > 0 ? Math.max(2, Math.round(percent)) : 0}%` }}
                          />
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[10px] text-[var(--ssm-text-muted)] tabular-nums">
                          <span>{formatBytes(drive.used)}</span>
                          <span>{formatBytes(drive.total)}</span>
                        </div>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="shrink-0 border-t border-[var(--ssm-border)] px-4 py-3">
        <div className="flex items-center justify-between text-xs text-[var(--ssm-text-muted)]">
          <span className="truncate font-medium">{serverName || 'Server Lokal'}</span>
          <span className="shrink-0">LAN internal</span>
        </div>
        <button
          type="button"
          onClick={() => {
            onNavigateView('about');
            onClose?.();
          }}
          className="mt-1.5 block cursor-pointer text-[11px] font-medium text-[var(--ssm-text-muted)] transition-colors hover:text-[var(--ssm-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ssm-accent)]"
        >
          Developed by Naufal Pratomo
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <div className="hidden h-full shrink-0 lg:block">{sidebarContent}</div>

      {/* Mobile / tablet drawer */}
      {open && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/45"
            onClick={onClose}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full shadow-[var(--ssm-shadow-lg)]">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
