import { useMemo } from 'react';
import {
  CloudUpload,
  Disc,
  Eye,
  EyeOff,
  File,
  FileText,
  Film,
  HardDrive,
  Image,
  LayoutGrid,
  List,
  Music,
  Network,
  RefreshCw,
  Usb,
} from 'lucide-react';
import {
  formatBytes,
  getDriveTypeLabel,
  getFileCategory,
  getUsagePercent,
} from '../lib/format.js';

function DriveIcon({ type, className = 'h-4 w-4' }) {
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

const DRIVE_BADGE_TONES = [
  'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300',
  'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300',
  'bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-300',
  'bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300',
  'bg-pink-50 text-pink-600 dark:bg-pink-500/15 dark:text-pink-300',
];

const CATEGORY_META = [
  {
    key: 'documents',
    label: 'Dokumen',
    icon: FileText,
    tone: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300',
  },
  {
    key: 'image',
    label: 'Foto',
    icon: Image,
    tone: 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300',
  },
  {
    key: 'video',
    label: 'Video',
    icon: Film,
    tone: 'bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-300',
  },
  {
    key: 'audio',
    label: 'Audio',
    icon: Music,
    tone: 'bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300',
  },
  {
    key: 'other',
    label: 'Lainnya',
    icon: File,
    tone: 'bg-pink-50 text-pink-600 dark:bg-pink-500/15 dark:text-pink-300',
  },
];

function classifyForPanel(item) {
  const cat = getFileCategory(item?.ext, item?.isDir);
  if (cat === 'image' || cat === 'video' || cat === 'audio') return cat;
  if (
    cat === 'pdf' ||
    cat === 'text' ||
    cat === 'office' ||
    cat === 'document' ||
    cat === 'spreadsheet' ||
    cat === 'presentation'
  ) {
    return 'documents';
  }
  return 'other';
}

function SemiGauge({ usedBytes, totalBytes, percent }) {
  const clamped = Math.max(0, Math.min(100, percent || 0));
  const r = 74;
  const circumference = Math.PI * r;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <div className="relative mx-auto w-[210px] pt-2 pb-1">
      <svg
        viewBox="0 0 180 104"
        width="210"
        height="121"
        className="w-full overflow-visible"
        role="img"
        aria-label={`Penggunaan penyimpanan ${Math.round(clamped)} persen`}
      >
        <path
          d="M 16 92 A 74 74 0 0 1 164 92"
          fill="none"
          stroke="var(--ssm-surface-subtle)"
          strokeWidth="16"
          strokeLinecap="round"
        />
        {clamped > 0 && (
          <path
            d="M 16 92 A 74 74 0 0 1 164 92"
            fill="none"
            stroke="var(--ssm-accent)"
            strokeWidth="16"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        )}
      </svg>
      <div className="pointer-events-none absolute inset-x-0 bottom-2 text-center">
        <div className="text-2xl font-bold tracking-tight text-[var(--ssm-accent-text)] tabular-nums">
          {formatBytes(usedBytes)}
        </div>
        <div className="mt-0.5 text-xs text-[var(--ssm-text-muted)] tabular-nums">
          Terpakai dari {formatBytes(totalBytes)}
        </div>
      </div>
    </div>
  );
}

export default function StoragePanel({
  drives = [],
  items = [],
  activeView = 'drives',
  onSelectDrive,
  canCreateHere = false,
  isReadOnly = false,
  onUploadFiles,
  showHidden = false,
  onToggleHidden,
  viewMode = 'list',
  onChangeViewMode,
  showViewToggle = false,
  onRefresh,
  isRefreshing = false,
}) {
  const onlineDrives = useMemo(
    () => drives.filter((d) => !d.offline && d.total > 0),
    [drives],
  );
  const totalCapacity = useMemo(
    () => onlineDrives.reduce((sum, d) => sum + (d.total || 0), 0),
    [onlineDrives],
  );
  const totalUsed = useMemo(
    () => onlineDrives.reduce((sum, d) => sum + (d.used || 0), 0),
    [onlineDrives],
  );
  const totalPercent = totalCapacity > 0 ? getUsagePercent(totalUsed, totalCapacity) : 0;

  const folderBreakdown = useMemo(() => {
    const map = {};
    for (const meta of CATEGORY_META) {
      map[meta.key] = { ...meta, count: 0, bytes: 0 };
    }
    for (const it of items) {
      if (it.isDir) continue;
      const bucket = classifyForPanel(it);
      map[bucket].count += 1;
      map[bucket].bytes += Number(it.size) || 0;
    }
    return CATEGORY_META.map((m) => map[m.key]);
  }, [items]);

  const showFolderCategories = activeView === 'files' && items.some((it) => !it.isDir);
  const uploadDisabled = !canCreateHere || isReadOnly;

  return (
    <aside
      aria-label="Ringkasan penyimpanan"
      className="hidden h-full w-[292px] shrink-0 flex-col border-l border-[var(--ssm-border)] bg-[var(--ssm-surface)] xl:flex"
    >
      {/* Top utility controls (mirrors reference right-top icon row) */}
      <div className="flex h-[72px] shrink-0 items-center justify-end gap-1 border-b border-[var(--ssm-border)] px-5">
        <button
          type="button"
          onClick={onToggleHidden}
          aria-pressed={showHidden}
          title={showHidden ? 'Sembunyikan file tersembunyi' : 'Tampilkan file tersembunyi'}
          aria-label={showHidden ? 'Sembunyikan file tersembunyi' : 'Tampilkan file tersembunyi'}
          className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
            showHidden
              ? 'bg-[var(--ssm-accent-soft)] text-[var(--ssm-accent-text)]'
              : 'text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)]'
          }`}
        >
          {showHidden ? <Eye className="h-[18px] w-[18px]" /> : <EyeOff className="h-[18px] w-[18px]" />}
        </button>

        {showViewToggle && (
          <div
            role="group"
            aria-label="Mode tampilan"
            className="flex items-center rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)] p-0.5"
          >
            <button
              type="button"
              onClick={() => onChangeViewMode?.('list')}
              aria-pressed={viewMode === 'list'}
              title="Tampilan daftar"
              aria-label="Tampilan daftar"
              className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                viewMode === 'list'
                  ? 'bg-[var(--ssm-surface)] text-[var(--ssm-accent)]'
                  : 'text-[var(--ssm-text-muted)] hover:text-[var(--ssm-text)]'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onChangeViewMode?.('grid')}
              aria-pressed={viewMode === 'grid'}
              title="Tampilan grid"
              aria-label="Tampilan grid"
              className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                viewMode === 'grid'
                  ? 'bg-[var(--ssm-surface)] text-[var(--ssm-accent)]'
                  : 'text-[var(--ssm-text-muted)] hover:text-[var(--ssm-text)]'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          title="Muat ulang"
          aria-label="Muat ulang"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--ssm-text-secondary)] transition-colors hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] disabled:opacity-50"
        >
          <RefreshCw className={`h-[18px] w-[18px] ${isRefreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Scrollable storage body */}
      <div className="ssm-scroll flex flex-1 flex-col overflow-y-auto px-5 py-5">
        <h2 className="text-base font-bold text-[var(--ssm-text)]">Penyimpanan</h2>

        <div className="mt-2">
          <SemiGauge
            usedBytes={totalUsed}
            totalBytes={totalCapacity}
            percent={totalPercent}
          />
        </div>

        <div className="mt-5 flex-1 space-y-2.5">
          {showFolderCategories ? (
            <>
              <div className="text-xs font-medium text-[var(--ssm-text-muted)]">
                Kategori di folder ini
              </div>
              {folderBreakdown.map((cat) => {
                const Icon = cat.icon;
                return (
                  <div
                    key={cat.key}
                    className="flex items-center gap-3 rounded-xl px-1.5 py-1.5"
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${cat.tone}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-[var(--ssm-text)]">
                        {cat.label}
                      </div>
                      <div className="text-xs text-[var(--ssm-text-muted)] tabular-nums">
                        {cat.count} file
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-[var(--ssm-accent-text)] tabular-nums">
                      {formatBytes(cat.bytes)}
                    </span>
                  </div>
                );
              })}
            </>
          ) : (
            <>
              <div className="text-xs font-medium text-[var(--ssm-text-muted)]">
                Rincian per drive
              </div>
              {drives.length === 0 ? (
                <p className="text-xs text-[var(--ssm-text-muted)]">
                  Belum ada drive terdeteksi.
                </p>
              ) : (
                drives.map((drive, idx) => {
                  const tone = DRIVE_BADGE_TONES[idx % DRIVE_BADGE_TONES.length];
                  const label = drive.name || getDriveTypeLabel(drive.type);
                  return (
                    <button
                      key={drive.id}
                      type="button"
                      disabled={drive.offline}
                      onClick={() => onSelectDrive?.(drive)}
                      className="flex w-full items-center gap-3 rounded-xl px-1.5 py-1.5 text-left transition-colors hover:bg-[var(--ssm-surface-hover)] disabled:opacity-50"
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tone}`}
                      >
                        <DriveIcon type={drive.type} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-[var(--ssm-text)]">
                          {label} ({drive.letter}:)
                        </div>
                        <div className="text-xs text-[var(--ssm-text-muted)] tabular-nums">
                          {drive.offline
                            ? 'Offline'
                            : `Sisa ${formatBytes(drive.free)}`}
                        </div>
                      </div>
                      {!drive.offline && drive.total > 0 && (
                        <span className="shrink-0 text-xs font-semibold text-[var(--ssm-accent-text)] tabular-nums">
                          {formatBytes(drive.used)}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </>
          )}
        </div>

        {/* Dashed Upload CTA (mirrors reference bottom-right Import Files box) */}
        <button
          type="button"
          disabled={uploadDisabled}
          onClick={onUploadFiles}
          title={
            uploadDisabled
              ? 'Buka folder atau drive yang bisa ditulis untuk upload file'
              : 'Upload file ke folder ini'
          }
          className="mt-5 flex w-full flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-[var(--ssm-border-strong)]/60 bg-[var(--ssm-surface-subtle)]/50 px-4 py-5 text-center transition-colors hover:border-[var(--ssm-accent)] hover:bg-[var(--ssm-accent-soft)]/50 disabled:opacity-50 disabled:hover:border-[var(--ssm-border-strong)]/60 disabled:hover:bg-[var(--ssm-surface-subtle)]/50"
        >
          <CloudUpload
            className="h-6 w-6 text-[var(--ssm-accent)]"
            aria-hidden="true"
          />
          <span className="text-sm font-semibold text-[var(--ssm-text)]">
            Upload File
          </span>
          {uploadDisabled && (
            <span className="text-[11px] text-[var(--ssm-text-muted)]">
              {isReadOnly ? 'Drive hanya-baca' : 'Buka folder dulu'}
            </span>
          )}
        </button>
      </div>
    </aside>
  );
}
