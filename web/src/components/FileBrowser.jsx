import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Eye,
  File,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Film,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Image,
  Info,
  Link2,
  MoreVertical,
  Music,
  Presentation,
  RefreshCw,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  buildBreadcrumbs,
  formatBytes,
  formatDateId,
  getFileCategory,
  getFileTypeLabel,
  isPreviewable,
} from '../lib/format.js';

function ItemIcon({ item, className = 'h-5 w-5' }) {
  const category = getFileCategory(item?.ext, item?.isDir);
  const iconCls = 'h-4 w-4';
  const wrapBase =
    'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg';

  switch (category) {
    case 'folder':
      return <Folder className={`${className} fill-[#93b4f8] text-[#5e8ef3] dark:fill-[#4c75d4]/80 dark:text-[#7da3f7]`} />;
    case 'image':
      return (
        <span className={`${wrapBase} bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300`}>
          <Image className={iconCls} aria-hidden="true" />
        </span>
      );
    case 'video':
      return (
        <span className={`${wrapBase} bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-300`}>
          <Film className={iconCls} aria-hidden="true" />
        </span>
      );
    case 'audio':
      return (
        <span className={`${wrapBase} bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300`}>
          <Music className={iconCls} aria-hidden="true" />
        </span>
      );
    case 'pdf':
    case 'document':
      return (
        <span className={`${wrapBase} bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300`}>
          <FileText className={iconCls} aria-hidden="true" />
        </span>
      );
    case 'spreadsheet':
      return (
        <span className={`${wrapBase} bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300`}>
          <FileSpreadsheet className={iconCls} aria-hidden="true" />
        </span>
      );
    case 'presentation':
      return (
        <span className={`${wrapBase} bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300`}>
          <Presentation className={iconCls} aria-hidden="true" />
        </span>
      );
    case 'archive':
      return (
        <span className={`${wrapBase} bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300`}>
          <Archive className={iconCls} aria-hidden="true" />
        </span>
      );
    case 'text':
      return (
        <span className={`${wrapBase} bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300`}>
          <FileCode2 className={iconCls} aria-hidden="true" />
        </span>
      );
    default:
      return (
        <span className={`${wrapBase} bg-pink-50 text-pink-600 dark:bg-pink-500/15 dark:text-pink-300`}>
          <File className={iconCls} aria-hidden="true" />
        </span>
      );
  }
}

async function readAllDirectoryEntries(dirReader) {
  const entries = [];
  while (true) {
    const batch = await new Promise((resolve, reject) => {
      dirReader.readEntries(resolve, reject);
    });
    if (!batch || batch.length === 0) break;
    entries.push(...batch);
  }
  return entries;
}

async function collectEntryFiles(entry, prefix = '') {
  if (entry.isFile) {
    const file = await new Promise((resolve, reject) => {
      entry.file(resolve, reject);
    });
    const relPath = prefix ? `${prefix}/${file.name}` : file.name;
    return [{ file, relativePath: relPath }];
  }
  if (entry.isDirectory) {
    const reader = entry.createReader();
    const children = await readAllDirectoryEntries(reader);
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    const collected = [];
    for (const child of children) {
      const sub = await collectEntryFiles(child, nextPrefix);
      collected.push(...sub);
    }
    return collected;
  }
  return [];
}

async function extractDroppedFiles(dataTransfer) {
  const items = Array.from(dataTransfer.items || []);
  const entries = items
    .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
    .filter(Boolean);

  if (entries.length > 0) {
    const collected = [];
    for (const entry of entries) {
      const part = await collectEntryFiles(entry);
      collected.push(...part);
    }
    return collected;
  }

  return Array.from(dataTransfer.files || []).map((file) => ({
    file,
    relativePath: file.webkitRelativePath || file.name,
  }));
}

function ItemActionMenu({
  item,
  isReadOnly,
  isSearchMode,
  onClose,
  onOpen,
  onOpenParent,
  onDownload,
  onToggleFavorite,
  onRename,
  onMove,
  onCopy,
  onInfo,
  onDelete,
  anchorRect,
}) {
  const menuRef = useRef(null);

  useEffect(() => {
    const handleClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        onClose();
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    const handleScroll = () => onClose();
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [onClose]);

  const style = useMemo(() => {
    if (!anchorRect) return { top: 0, left: 0 };
    const menuWidth = 208;
    const menuHeight = 320;
    let left = anchorRect.right - menuWidth;
    if (left < 8) left = 8;
    if (left + menuWidth > window.innerWidth - 8) {
      left = window.innerWidth - menuWidth - 8;
    }
    let top = anchorRect.bottom + 4;
    if (top + menuHeight > window.innerHeight - 8 && anchorRect.top > menuHeight) {
      top = Math.max(8, anchorRect.top - menuHeight - 4);
    }
    return { top, left };
  }, [anchorRect]);

  const disabledMutate = isReadOnly || item.isProtected;

  const act = (fn) => {
    onClose();
    fn?.(item);
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      style={style}
      onClick={(e) => e.stopPropagation()}
      className="ssm-fade-in fixed z-50 w-52 rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] py-1.5 shadow-[var(--ssm-shadow-lg)]"
    >
      <button
        type="button"
        role="menuitem"
        onClick={() => act(onOpen)}
        className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-[var(--ssm-text)] hover:bg-[var(--ssm-surface-hover)] sm:min-h-0"
      >
        {item.isDir ? (
          <>
            <FolderOpen className="h-4 w-4 text-[var(--ssm-text-secondary)]" />
            <span>Buka Folder</span>
          </>
        ) : (
          <>
            <Eye className="h-4 w-4 text-[var(--ssm-text-secondary)]" />
            <span>{isPreviewable(item.ext) ? 'Pratinjau' : 'Buka'}</span>
          </>
        )}
      </button>

      {isSearchMode && item.parentPath && (
        <button
          type="button"
          role="menuitem"
          onClick={() => act(onOpenParent)}
          className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-[var(--ssm-text)] hover:bg-[var(--ssm-surface-hover)] sm:min-h-0"
        >
          <Folder className="h-4 w-4 text-[var(--ssm-text-secondary)]" />
          <span>Buka Lokasi Folder</span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        onClick={() => act(onDownload)}
        className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-[var(--ssm-text)] hover:bg-[var(--ssm-surface-hover)] sm:min-h-0"
      >
        <Download className="h-4 w-4 text-[var(--ssm-text-secondary)]" />
        <span>{item.isDir ? 'Unduh ZIP' : 'Unduh'}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => act(onToggleFavorite)}
        className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-[var(--ssm-text)] hover:bg-[var(--ssm-surface-hover)] sm:min-h-0"
      >
        <Star
          className={`h-4 w-4 ${
            item.isFavorite
              ? 'fill-[var(--ssm-warning)] text-[var(--ssm-warning)]'
              : 'text-[var(--ssm-text-secondary)]'
          }`}
        />
        <span>{item.isFavorite ? 'Hapus dari Favorit' : 'Tambah ke Favorit'}</span>
      </button>

      <div className="my-1 border-t border-[var(--ssm-border)]" />

      <button
        type="button"
        role="menuitem"
        disabled={disabledMutate}
        onClick={() => act(onRename)}
        className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-[var(--ssm-text)] hover:bg-[var(--ssm-surface-hover)] disabled:opacity-45 sm:min-h-0"
      >
        <Edit3 className="h-4 w-4 text-[var(--ssm-text-secondary)]" />
        <span>Ganti Nama</span>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={disabledMutate}
        onClick={() => act(onMove)}
        className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-[var(--ssm-text)] hover:bg-[var(--ssm-surface-hover)] disabled:opacity-45 sm:min-h-0"
      >
        <FolderInput className="h-4 w-4 text-[var(--ssm-text-secondary)]" />
        <span>Pindah</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => act(onCopy)}
        className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-[var(--ssm-text)] hover:bg-[var(--ssm-surface-hover)] sm:min-h-0"
      >
        <Copy className="h-4 w-4 text-[var(--ssm-text-secondary)]" />
        <span>Salin</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => act(onInfo)}
        className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-[var(--ssm-text)] hover:bg-[var(--ssm-surface-hover)] sm:min-h-0"
      >
        <Info className="h-4 w-4 text-[var(--ssm-text-secondary)]" />
        <span>Detail</span>
      </button>

      <div className="my-1 border-t border-[var(--ssm-border)]" />

      <button
        type="button"
        role="menuitem"
        disabled={disabledMutate}
        onClick={() => act(onDelete)}
        className="flex min-h-[44px] w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-[var(--ssm-danger)] hover:bg-[var(--ssm-danger-soft)] disabled:opacity-45 sm:min-h-0"
      >
        <Trash2 className="h-4 w-4" />
        <span>Hapus</span>
      </button>
    </div>
  );
}

function StatusBadges({ item }) {
  if (!item.isSystem && !item.isProtected && !item.isSymlink) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {item.isProtected && (
        <span
          title="Folder aplikasi yang dilindungi"
          className="inline-flex items-center rounded-sm bg-[var(--ssm-danger-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ssm-danger)]"
        >
          Dilindungi
        </span>
      )}
      {item.isSystem && !item.isProtected && (
        <span
          title="Path sistem Windows"
          className="inline-flex items-center rounded-sm bg-[var(--ssm-warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ssm-warning)]"
        >
          Sistem
        </span>
      )}
      {item.isSymlink && (
        <span className="inline-flex items-center rounded-sm bg-[var(--ssm-surface-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ssm-text-secondary)]">
          Link
        </span>
      )}
    </span>
  );
}

function SortHeader({ label, sortKey, currentSort, currentDir, onSort, className = '' }) {
  const active = currentSort === sortKey;
  return (
    <th scope="col" className={`px-3 py-2.5 text-left text-xs font-semibold ${className}`}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 rounded-sm px-1 py-0.5 transition-colors hover:text-[var(--ssm-text)] ${
          active ? 'text-[var(--ssm-text)]' : 'text-[var(--ssm-text-muted)]'
        }`}
      >
        <span>{label}</span>
        {active &&
          (currentDir === 'asc' ? (
            <ArrowUp className="h-3.5 w-3.5 text-[var(--ssm-accent)]" />
          ) : (
            <ArrowDown className="h-3.5 w-3.5 text-[var(--ssm-accent)]" />
          ))}
      </button>
    </th>
  );
}

export default function FileBrowser({
  path = '',
  items = [],
  skipped = 0,
  isSystem = false,
  isProtected = false,
  isReadOnly = false,
  loading = false,
  error = '',
  viewMode = 'list',
  sort = 'name',
  dir = 'asc',
  onSortChange,
  onNavigateDrives,
  onNavigatePath,
  onRetry,
  selectedPaths,
  onSelectionChange,
  onOpenItem,
  onDownloadItem,
  onDownloadSelected,
  onToggleFavorite,
  onRenameItem,
  onMoveItems,
  onCopyItems,
  onDeleteItems,
  onShowInfo,
  onNewFolder,
  onUploadFiles,
  onDropUpload,
  onCopyShareLink,
  // Search mode props
  isSearchMode = false,
  searchQuery = '',
  searchRoot = '',
  searchTruncated = false,
  onClearSearch,
}) {
  const [menuState, setMenuState] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const dragCounterRef = useRef(0);
  const lastClickedIndexRef = useRef(-1);

  const breadcrumbs = useMemo(() => buildBreadcrumbs(path), [path]);
  const selectedItems = useMemo(
    () => items.filter((item) => selectedPaths.has(item.path)),
    [items, selectedPaths],
  );
  const allSelected = items.length > 0 && selectedPaths.size === items.length;
  const someSelected = selectedPaths.size > 0 && !allSelected;
  const canMutateSelected =
    selectedItems.length > 0 && !isReadOnly && selectedItems.every((it) => !it.isProtected);

  const folderEntries = useMemo(
    () =>
      items
        .map((item, index) => ({ item, index }))
        .filter((entry) => entry.item.isDir),
    [items],
  );
  const fileEntries = useMemo(
    () =>
      items
        .map((item, index) => ({ item, index }))
        .filter((entry) => !entry.item.isDir),
    [items],
  );

  useEffect(() => {
    lastClickedIndexRef.current = -1;
    setMenuState(null);
  }, [path, isSearchMode, searchQuery]);

  const handleToggleAll = () => {
    if (allSelected) {
      onSelectionChange(new Set());
    } else {
      onSelectionChange(new Set(items.map((it) => it.path)));
    }
  };

  const handleItemSelect = (item, index, e) => {
    e?.stopPropagation?.();
    const next = new Set(selectedPaths);

    if (e?.shiftKey && lastClickedIndexRef.current >= 0) {
      const start = Math.min(lastClickedIndexRef.current, index);
      const end = Math.max(lastClickedIndexRef.current, index);
      const range = items.slice(start, end + 1);
      if (!e.ctrlKey && !e.metaKey) next.clear();
      for (const entry of range) next.add(entry.path);
    } else if (e?.ctrlKey || e?.metaKey || e?.type === 'change' || e?.isCheckbox) {
      if (next.has(item.path)) {
        next.delete(item.path);
      } else {
        next.add(item.path);
      }
      lastClickedIndexRef.current = index;
    } else {
      next.clear();
      next.add(item.path);
      lastClickedIndexRef.current = index;
    }

    onSelectionChange(next);
  };

  const handleOpenMenu = (item, e) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setMenuState((prev) =>
      prev?.item.path === item.path ? null : { item, anchorRect: rect },
    );
  };

  const handleShareClick = async () => {
    const ok = await onCopyShareLink?.(path);
    if (ok !== false) {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    }
  };

  const canDropUpload = !isSearchMode && !isReadOnly && !isProtected && Boolean(path);

  const handleDragEnter = (e) => {
    if (!canDropUpload) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragCounterRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (e) => {
    if (!canDropUpload) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e) => {
    if (!canDropUpload) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragCounterRef.current -= 1;
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      setIsDragging(false);
    }
  };

  const handleDrop = async (e) => {
    if (!canDropUpload) return;
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDragging(false);
    const extracted = await extractDroppedFiles(e.dataTransfer);
    if (extracted.length > 0) {
      onDropUpload?.(extracted);
    }
  };

  const renderGridCard = (item, index) => {
    const isSelected = selectedPaths.has(item.path);
    return (
      <div
        key={item.path}
        role="option"
        aria-selected={isSelected}
        tabIndex={0}
        onClick={(e) => handleItemSelect(item, index, e)}
        onDoubleClick={() => onOpenItem?.(item)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onOpenItem?.(item);
          if (e.key === ' ') {
            e.preventDefault();
            handleItemSelect(item, index, { isCheckbox: true });
          }
        }}
        className={`group relative flex cursor-pointer flex-col rounded-lg border p-3 transition-colors ${
          isSelected
            ? 'border-[var(--ssm-accent)] bg-[var(--ssm-accent-soft)]'
            : 'border-[var(--ssm-border)] bg-[var(--ssm-surface)] hover:border-[var(--ssm-border-strong)] hover:bg-[var(--ssm-surface-hover)]/60'
        }`}
      >
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              aria-label={isSelected ? `Batal pilih ${item.name}` : `Pilih ${item.name}`}
              onClick={(e) => {
                e.stopPropagation();
                handleItemSelect(item, index, {
                  shiftKey: e.shiftKey,
                  ctrlKey: e.ctrlKey,
                  metaKey: e.metaKey,
                  isCheckbox: true,
                });
              }}
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border transition-colors sm:h-5 sm:w-5 ${
                isSelected
                  ? 'border-[var(--ssm-accent)] bg-[var(--ssm-accent)] text-white dark:text-[#111315]'
                  : 'border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] text-transparent opacity-100 sm:opacity-60 sm:group-hover:opacity-100 sm:focus:opacity-100'
              }`}
            >
              <Check className="h-3.5 w-3.5 stroke-[2.5]" />
            </button>
            <ItemIcon item={item} className="h-6 w-6 shrink-0" />
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              aria-label={item.isFavorite ? 'Hapus dari favorit' : 'Tambah ke favorit'}
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite?.(item);
              }}
              className={`flex h-10 w-10 items-center justify-center rounded-md transition-opacity hover:bg-[var(--ssm-surface-subtle)] sm:h-7 sm:w-7 ${
                item.isFavorite
                  ? 'text-[var(--ssm-warning)] opacity-100'
                  : 'text-[var(--ssm-text-muted)] opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100'
              }`}
            >
              <Star className={`h-4 w-4 ${item.isFavorite ? 'fill-[var(--ssm-warning)]' : ''}`} />
            </button>
            <button
              type="button"
              aria-label={`Menu aksi untuk ${item.name}`}
              onClick={(e) => handleOpenMenu(item, e)}
              className="flex h-10 w-10 items-center justify-center rounded-md text-[var(--ssm-text-muted)] hover:bg-[var(--ssm-surface-subtle)] hover:text-[var(--ssm-text)] sm:h-7 sm:w-7"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenItem?.(item);
          }}
          title={item.name}
          className="truncate text-left text-[13px] font-medium text-[var(--ssm-text)] hover:text-[var(--ssm-accent-text)] hover:underline"
        >
          {item.name}
        </button>

        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--ssm-text-muted)] tabular-nums">
          <span className="truncate">
            {isSearchMode && item.parentPath
              ? item.parentPath
              : item.isDir
                ? 'Folder'
                : formatBytes(item.size)}
          </span>
          <span className="shrink-0">{getFileTypeLabel(item)}</span>
        </div>

        {(item.isSystem || item.isProtected || item.isSymlink) && (
          <div className="mt-2">
            <StatusBadges item={item} />
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="relative flex min-h-full flex-col"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Drag & drop overlay */}
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[var(--ssm-accent)]/12 p-6 backdrop-blur-[2px]">
          <div className="flex flex-col items-center rounded-lg border-2 border-dashed border-[var(--ssm-accent)] bg-[var(--ssm-surface)] px-10 py-10 text-center shadow-[var(--ssm-shadow-lg)]">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-lg bg-[var(--ssm-accent-soft)] text-[var(--ssm-accent)]">
              <Upload className="h-7 w-7" />
            </div>
            <p className="text-base font-semibold text-[var(--ssm-text)]">
              Lepas file atau folder untuk mengunggah
            </p>
            <p className="mt-1 text-sm text-[var(--ssm-text-secondary)]">
              Tujuan: <span className="text-xs font-medium tabular-nums">{path}</span>
            </p>
          </div>
        </div>
      )}

      {/* Header: Breadcrumb or Search Header */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        {isSearchMode ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h1 className="text-base font-semibold text-[var(--ssm-text)]">
              Hasil pencarian &ldquo;{searchQuery}&rdquo;
            </h1>
            {searchRoot && (
              <span className="truncate rounded-sm bg-[var(--ssm-surface-subtle)] px-2 py-0.5 text-xs text-[var(--ssm-text-secondary)] tabular-nums">
                di {searchRoot}
              </span>
            )}
            <span className="text-xs text-[var(--ssm-text-muted)] tabular-nums">
              ({items.length} item{searchTruncated ? '+' : ''})
            </span>
            <button
              type="button"
              onClick={onClearSearch}
              className="ml-1 inline-flex min-h-[40px] items-center gap-1 rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-2.5 py-1 text-xs font-medium text-[var(--ssm-text-secondary)] hover:border-[var(--ssm-accent)] hover:text-[var(--ssm-text)] sm:min-h-0"
            >
              <X className="h-3.5 w-3.5" />
              Tutup pencarian
            </button>
          </div>
        ) : (
          <nav
            aria-label="Lokasi folder"
            className="ssm-scroll flex min-w-0 items-center gap-0.5 overflow-x-auto pb-0.5 text-sm"
          >
            <button
              type="button"
              onClick={onNavigateDrives}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-[var(--ssm-text-secondary)] transition-colors hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] sm:min-h-0"
            >
              <HardDrive className="h-4 w-4" />
              <span className="hidden sm:inline">Semua drive</span>
            </button>

            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <span key={crumb.path} className="inline-flex shrink-0 items-center">
                  <ChevronRight className="h-4 w-4 text-[var(--ssm-text-muted)]" aria-hidden="true" />
                  <button
                    type="button"
                    aria-current={isLast ? 'page' : undefined}
                    onClick={() => onNavigatePath?.(crumb.path)}
                    className={`min-h-[40px] max-w-[200px] truncate rounded-md px-2 py-1.5 transition-colors sm:min-h-0 ${
                      isLast
                        ? 'font-semibold text-[var(--ssm-text)] hover:bg-[var(--ssm-surface-hover)]'
                        : 'text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)]'
                    }`}
                  >
                    {crumb.label}
                  </button>
                </span>
              );
            })}
          </nav>
        )}

        {/* Right breadcrumb badges + copy link */}
        {!isSearchMode && (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {isProtected && (
              <span className="inline-flex items-center rounded-sm bg-[var(--ssm-danger-soft)] px-2 py-1 text-xs font-medium text-[var(--ssm-danger)]">
                Dilindungi
              </span>
            )}
            {isSystem && !isProtected && (
              <span className="inline-flex items-center rounded-sm bg-[var(--ssm-warning-soft)] px-2 py-1 text-xs font-medium text-[var(--ssm-warning)]">
                Sistem
              </span>
            )}
            {isReadOnly && (
              <span className="inline-flex items-center rounded-sm bg-[var(--ssm-surface-subtle)] px-2 py-1 text-xs font-medium text-[var(--ssm-text-secondary)]">
                Read-only
              </span>
            )}
            <button
              type="button"
              onClick={handleShareClick}
              title="Salin tautan folder ini"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-2.5 py-1 text-xs font-medium text-[var(--ssm-text-secondary)] transition-colors hover:border-[var(--ssm-accent)] hover:text-[var(--ssm-accent-text)] sm:min-h-0"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--ssm-success)]" />
                  Tersalin
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Salin tautan</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Warning banners */}
      {!isSearchMode && skipped > 0 && (
        <div
          role="status"
          className="mb-3 flex items-center gap-2 rounded-lg border border-[var(--ssm-warning)]/35 bg-[var(--ssm-warning-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--ssm-warning)]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="tabular-nums">
            {skipped} item dilewati karena tidak dapat diakses oleh izin Windows.
          </span>
        </div>
      )}

      {isSearchMode && searchTruncated && (
        <div
          role="status"
          className="mb-3 flex items-center gap-2 rounded-lg border border-[var(--ssm-warning)]/35 bg-[var(--ssm-warning-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--ssm-warning)]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            Hasil pencarian dibatasi untuk menjaga performa. Persempit kata kunci untuk hasil lebih spesifik.
          </span>
        </div>
      )}

      {/* Selection toolbar */}
      {selectedPaths.size > 0 && (
        <div
          role="toolbar"
          aria-label="Aksi item terpilih"
          className="ssm-fade-in mb-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--ssm-accent)]/35 bg-[var(--ssm-accent-soft)] px-3 py-1.5"
        >
          <button
            type="button"
            onClick={() => onSelectionChange(new Set())}
            aria-label="Batal pilih semua"
            className="flex h-10 w-10 items-center justify-center rounded-md text-[var(--ssm-accent-text)] hover:bg-[var(--ssm-accent)]/15 sm:h-7 sm:w-7"
          >
            <X className="h-4 w-4" />
          </button>
          <span className="mr-2 text-sm font-semibold text-[var(--ssm-accent-text)] tabular-nums">
            {selectedPaths.size} dipilih
          </span>

          <button
            type="button"
            onClick={() => onDownloadSelected?.(selectedItems)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-[var(--ssm-text)] hover:bg-[var(--ssm-surface)]/80 sm:min-h-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {selectedItems.length === 1 && !selectedItems[0].isDir ? 'Unduh' : 'Unduh ZIP'}
            </span>
          </button>

          {selectedItems.length === 1 && (
            <button
              type="button"
              disabled={!canMutateSelected}
              onClick={() => onRenameItem?.(selectedItems[0])}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-[var(--ssm-text)] hover:bg-[var(--ssm-surface)]/80 disabled:opacity-45 sm:min-h-0"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Ganti Nama</span>
            </button>
          )}

          <button
            type="button"
            disabled={!canMutateSelected}
            onClick={() => onMoveItems?.(selectedItems)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-[var(--ssm-text)] hover:bg-[var(--ssm-surface)]/80 disabled:opacity-45 sm:min-h-0"
          >
            <FolderInput className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Pindah</span>
          </button>

          <button
            type="button"
            onClick={() => onCopyItems?.(selectedItems)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-[var(--ssm-text)] hover:bg-[var(--ssm-surface)]/80 sm:min-h-0"
          >
            <Copy className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Salin</span>
          </button>

          <button
            type="button"
            disabled={!canMutateSelected}
            onClick={() => onDeleteItems?.(selectedItems)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-[var(--ssm-danger)] hover:bg-[var(--ssm-danger-soft)] disabled:opacity-45 sm:min-h-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Hapus</span>
          </button>
        </div>
      )}

      {/* Error State */}
      {error && !loading && (
        <div className="mx-auto max-w-lg py-16 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-lg bg-[var(--ssm-danger-soft)] text-[var(--ssm-danger)]">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold text-[var(--ssm-text)]">
            Tidak dapat membuka lokasi ini
          </h2>
          <p className="mt-1 text-sm text-[var(--ssm-text-secondary)]">{error}</p>
          <div className="mt-5 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[var(--ssm-accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--ssm-accent-hover)] sm:min-h-0 dark:text-[#111315]"
            >
              <RefreshCw className="h-4 w-4" />
              Coba Lagi
            </button>
            <button
              type="button"
              onClick={onNavigateDrives}
              className="min-h-[44px] rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-4 py-2 text-sm font-medium text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-hover)] sm:min-h-0"
            >
              Ke Semua drive
            </button>
          </div>
        </div>
      )}

      {/* Loading State */}
      {loading && (
        <div className="overflow-hidden rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-4">
          <div className="space-y-3">
            {[0, 1, 2, 3, 4, 5].map((row) => (
              <div key={row} className="flex items-center gap-3 py-1">
                <div className="h-4 w-4 rounded-sm bg-[var(--ssm-surface-subtle)]" />
                <div className="h-5 w-5 rounded-sm bg-[var(--ssm-surface-subtle)]" />
                <div className="h-4 flex-1 rounded-sm bg-[var(--ssm-surface-subtle)]" />
                <div className="hidden h-4 w-28 rounded-sm bg-[var(--ssm-surface-subtle)] sm:block" />
                <div className="hidden h-4 w-16 rounded-sm bg-[var(--ssm-surface-subtle)] md:block" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && items.length === 0 && (
        <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-6 py-16 text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-lg bg-[var(--ssm-surface-subtle)] text-[var(--ssm-text-muted)]">
            <FolderOpen className="h-7 w-7" />
          </div>
          <p className="text-base font-medium text-[var(--ssm-text)]">
            {isSearchMode ? 'Tidak ada hasil yang cocok' : 'Folder ini kosong'}
          </p>
          <p className="mt-1 max-w-sm text-sm text-[var(--ssm-text-secondary)]">
            {isSearchMode
              ? 'Coba gunakan kata kunci lain atau aktifkan file tersembunyi.'
              : canDropUpload
                ? 'Seret file atau folder ke sini, atau gunakan tombol di bawah.'
                : 'Belum ada file atau folder di lokasi ini.'}
          </p>
          {canDropUpload && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onUploadFiles}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[var(--ssm-accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--ssm-accent-hover)] sm:min-h-0 dark:text-[#111315]"
              >
                <Upload className="h-4 w-4" />
                Upload File
              </button>
              <button
                type="button"
                onClick={onNewFolder}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-4 py-2 text-sm font-medium text-[var(--ssm-text)] hover:bg-[var(--ssm-surface-hover)] sm:min-h-0"
              >
                <FolderPlus className="h-4 w-4" />
                Buat Folder
              </button>
            </div>
          )}
        </div>
      )}

      {/* List View */}
      {!loading && !error && items.length > 0 && viewMode === 'list' && (
        <div className="ssm-fade-in overflow-x-auto rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)]">
          <table className="w-full min-w-[540px] border-collapse">
            <thead>
              <tr className="border-b border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)]">
                <th scope="col" className="w-10 px-3 py-2.5 text-center">
                  <input
                    type="checkbox"
                    aria-label="Pilih semua item"
                    checked={allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someSelected;
                    }}
                    onChange={handleToggleAll}
                    className="h-4 w-4 rounded-sm border-[var(--ssm-border-strong)] accent-[var(--ssm-accent)]"
                  />
                </th>
                <SortHeader
                  label="Nama"
                  sortKey="name"
                  currentSort={sort}
                  currentDir={dir}
                  onSort={onSortChange}
                />
                {isSearchMode && (
                  <th
                    scope="col"
                    className="hidden px-3 py-2.5 text-left text-xs font-semibold text-[var(--ssm-text-muted)] lg:table-cell"
                  >
                    Lokasi
                  </th>
                )}
                <SortHeader
                  label="Diubah"
                  sortKey="mtime"
                  currentSort={sort}
                  currentDir={dir}
                  onSort={onSortChange}
                  className="hidden w-44 sm:table-cell"
                />
                <SortHeader
                  label="Jenis"
                  sortKey="type"
                  currentSort={sort}
                  currentDir={dir}
                  onSort={onSortChange}
                  className="hidden w-24 md:table-cell"
                />
                <SortHeader
                  label="Ukuran"
                  sortKey="size"
                  currentSort={sort}
                  currentDir={dir}
                  onSort={onSortChange}
                  className="w-28"
                />
                <th scope="col" className="w-20 px-2 py-2.5 text-right text-xs font-semibold text-[var(--ssm-text-muted)]">
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ssm-border)]">
              {items.map((item, index) => {
                const isSelected = selectedPaths.has(item.path);
                return (
                  <tr
                    key={item.path}
                    aria-selected={isSelected}
                    onClick={(e) => handleItemSelect(item, index, e)}
                    onDoubleClick={() => onOpenItem?.(item)}
                    className={`group cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[var(--ssm-accent-soft)]'
                        : 'hover:bg-[var(--ssm-surface-hover)]'
                    }`}
                  >
                    <td
                      className="px-3 py-2 text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Pilih ${item.name}`}
                        checked={isSelected}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleItemSelect(item, index, {
                            shiftKey: e.shiftKey,
                            ctrlKey: e.ctrlKey,
                            metaKey: e.metaKey,
                            isCheckbox: true,
                          });
                        }}
                        onChange={() => {}}
                        className="h-4 w-4 rounded-sm border-[var(--ssm-border-strong)] accent-[var(--ssm-accent)]"
                      />
                    </td>
                    <td className="max-w-0 px-3 py-2.5">
                      <div className="flex items-center gap-3">
                        <ItemIcon item={item} className="h-5 w-5 shrink-0" />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenItem?.(item);
                          }}
                          title={item.name}
                          className="min-w-0 truncate text-left text-sm font-medium text-[var(--ssm-text)] hover:text-[var(--ssm-accent-text)] hover:underline"
                        >
                          {item.name}
                        </button>
                        <StatusBadges item={item} />
                      </div>
                    </td>
                    {isSearchMode && (
                      <td className="hidden max-w-[220px] truncate px-3 py-2.5 text-xs text-[var(--ssm-text-muted)] tabular-nums lg:table-cell">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (item.parentPath) onNavigatePath?.(item.parentPath);
                          }}
                          title={item.parentPath}
                          className="truncate hover:text-[var(--ssm-accent-text)] hover:underline"
                        >
                          {item.parentPath || '-'}
                        </button>
                      </td>
                    )}
                    <td className="hidden px-3 py-2.5 text-xs whitespace-nowrap text-[var(--ssm-text-secondary)] tabular-nums sm:table-cell">
                      {formatDateId(item.mtime)}
                    </td>
                    <td className="hidden px-3 py-2.5 text-xs whitespace-nowrap text-[var(--ssm-text-secondary)] md:table-cell">
                      {getFileTypeLabel(item)}
                    </td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap text-[var(--ssm-text-secondary)] tabular-nums">
                      {item.isDir ? '-' : formatBytes(item.size)}
                    </td>
                    <td
                      className="px-2 py-2 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          aria-label={item.isFavorite ? 'Hapus dari favorit' : 'Tambah ke favorit'}
                          onClick={() => onToggleFavorite?.(item)}
                          className={`flex h-10 w-10 items-center justify-center rounded-md transition-opacity hover:bg-[var(--ssm-surface-subtle)] sm:h-7 sm:w-7 ${
                            item.isFavorite
                              ? 'text-[var(--ssm-warning)] opacity-100'
                              : 'text-[var(--ssm-text-muted)] opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100'
                          }`}
                        >
                          <Star
                            className={`h-4 w-4 ${item.isFavorite ? 'fill-[var(--ssm-warning)]' : ''}`}
                          />
                        </button>
                        <button
                          type="button"
                          aria-label={`Menu aksi untuk ${item.name}`}
                          onClick={(e) => handleOpenMenu(item, e)}
                          className="flex h-10 w-10 items-center justify-center rounded-md text-[var(--ssm-text-muted)] hover:bg-[var(--ssm-surface-subtle)] hover:text-[var(--ssm-text)] sm:h-7 sm:w-7"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Grid View */}
      {!loading && !error && items.length > 0 && viewMode === 'grid' && (
        <div className="ssm-fade-in space-y-5" role="listbox" aria-label="Daftar file dan folder">
          {folderEntries.length > 0 && (
            <section>
              <h2 className="mb-2.5 text-xs font-semibold text-[var(--ssm-text-muted)] tabular-nums">
                Folder ({folderEntries.length})
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {folderEntries.map(({ item, index }) => renderGridCard(item, index))}
              </div>
            </section>
          )}

          {fileEntries.length > 0 && (
            <section>
              <h2 className="mb-2.5 text-xs font-semibold text-[var(--ssm-text-muted)] tabular-nums">
                File ({fileEntries.length})
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {fileEntries.map(({ item, index }) => renderGridCard(item, index))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Floating context menu */}
      {menuState && (
        <ItemActionMenu
          item={menuState.item}
          anchorRect={menuState.anchorRect}
          isReadOnly={isReadOnly}
          isSearchMode={isSearchMode}
          onClose={() => setMenuState(null)}
          onOpen={onOpenItem}
          onOpenParent={(it) => it.parentPath && onNavigatePath?.(it.parentPath)}
          onDownload={onDownloadItem}
          onToggleFavorite={onToggleFavorite}
          onRename={onRenameItem}
          onMove={(it) => onMoveItems?.([it])}
          onCopy={(it) => onCopyItems?.([it])}
          onInfo={onShowInfo}
          onDelete={(it) => onDeleteItems?.([it])}
        />
      )}
    </div>
  );
}
