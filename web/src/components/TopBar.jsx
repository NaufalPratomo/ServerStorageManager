import { useEffect, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  FolderPlus,
  FolderUp,
  LayoutGrid,
  List,
  Loader2,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';

export default function TopBar({
  onOpenSidebar,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  onClearSearch,
  searchScopeLabel = '',
  isSearching = false,
  searchDisabled = false,
  canCreateHere = false,
  isReadOnly = false,
  onNewFolder,
  onUploadFiles,
  onUploadFolder,
  showHidden = false,
  onToggleHidden,
  viewMode = 'list',
  onChangeViewMode,
  showViewToggle = true,
  onRefresh,
  isRefreshing = false,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handleClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  const createDisabled = !canCreateHere || isReadOnly;
  const createHint = !canCreateHere
    ? 'Buka folder atau drive terlebih dahulu'
    : isReadOnly
      ? 'Drive ini bersifat hanya-baca (read-only)'
      : '';

  const handleFormSubmit = (e) => {
    e.preventDefault();
    if (!searchDisabled) {
      onSearchSubmit?.(searchQuery);
    }
  };

  const handleAction = (fn) => {
    setMenuOpen(false);
    fn?.();
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-2 border-b border-[var(--ssm-border)] bg-[var(--ssm-surface)] px-3 sm:gap-3 sm:px-6 lg:h-[72px]">
      {/* Mobile menu trigger */}
      <button
        type="button"
        onClick={onOpenSidebar}
        aria-label="Buka menu navigasi"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--ssm-text-secondary)] transition-colors hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] lg:hidden"
      >
        <Menu className="h-5 w-5" />
      </button>

      {/* Search bar (mirrors Cloudo center search box) */}
      <form
        onSubmit={handleFormSubmit}
        role="search"
        className="relative flex min-w-0 flex-1 items-center"
      >
        <span className="pointer-events-none absolute left-3.5 text-[var(--ssm-text-muted)]">
          {isSearching ? (
            <Loader2 className="h-4 w-4 animate-spin text-[var(--ssm-accent)]" />
          ) : (
            <Search className="h-4 w-4" />
          )}
        </span>

        <input
          type="text"
          inputMode="search"
          value={searchQuery}
          disabled={searchDisabled}
          onChange={(e) => onSearchChange?.(e.target.value)}
          placeholder={
            searchScopeLabel
              ? `Cari di ${searchScopeLabel}...`
              : 'Cari file atau folder...'
          }
          aria-label="Cari file atau folder"
          className="h-11 w-full rounded-xl border border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)]/70 pr-10 pl-10 text-sm text-[var(--ssm-text)] placeholder-[var(--ssm-text-muted)] transition-colors focus:border-[var(--ssm-accent)] focus:bg-[var(--ssm-surface)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ssm-accent)] disabled:opacity-60 sm:h-10"
        />

        {searchQuery && (
          <button
            type="button"
            onClick={onClearSearch}
            aria-label="Hapus pencarian"
            className="absolute right-1 flex h-9 w-9 items-center justify-center rounded-lg text-[var(--ssm-text-muted)] transition-colors hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] sm:h-7 sm:w-7"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </form>

      {/* Primary + Baru button (exact Cloudo reference placement) */}
      <div className="relative shrink-0" ref={menuRef}>
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-label="Buat Baru"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className="flex h-11 items-center gap-1.5 rounded-xl bg-[var(--ssm-accent)] px-3.5 text-sm font-medium text-white transition-all hover:bg-[var(--ssm-accent-hover)] active:scale-[0.98] sm:h-10 sm:px-4 dark:text-[#0c1426]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Buat Baru</span>
        </button>

        {menuOpen && (
          <div
            role="menu"
            className="ssm-fade-in absolute top-full right-0 z-40 mt-2 w-52 rounded-xl border border-[var(--ssm-border)] bg-[var(--ssm-surface)] py-1.5 shadow-[var(--ssm-shadow-lg)]"
          >
            <button
              type="button"
              role="menuitem"
              disabled={createDisabled}
              title={createHint}
              onClick={() => handleAction(onNewFolder)}
              className="flex min-h-[44px] w-full items-center gap-3 px-3.5 py-2 text-left text-sm text-[var(--ssm-text)] transition-colors hover:bg-[var(--ssm-surface-hover)] disabled:opacity-45 sm:min-h-0"
            >
              <FolderPlus className="h-4 w-4 text-[var(--ssm-text-secondary)]" />
              <span>Buat Folder</span>
            </button>

            <div className="my-1 border-t border-[var(--ssm-border)]" />

            <button
              type="button"
              role="menuitem"
              disabled={createDisabled}
              title={createHint}
              onClick={() => handleAction(onUploadFiles)}
              className="flex min-h-[44px] w-full items-center gap-3 px-3.5 py-2 text-left text-sm text-[var(--ssm-text)] transition-colors hover:bg-[var(--ssm-surface-hover)] disabled:opacity-45 sm:min-h-0"
            >
              <Upload className="h-4 w-4 text-[var(--ssm-text-secondary)]" />
              <span>Upload File</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={createDisabled}
              title={createHint}
              onClick={() => handleAction(onUploadFolder)}
              className="flex min-h-[44px] w-full items-center gap-3 px-3.5 py-2 text-left text-sm text-[var(--ssm-text)] transition-colors hover:bg-[var(--ssm-surface-hover)] disabled:opacity-45 sm:min-h-0"
            >
              <FolderUp className="h-4 w-4 text-[var(--ssm-text-secondary)]" />
              <span>Upload Folder</span>
            </button>

            {createDisabled && (
              <p className="mt-1 border-t border-[var(--ssm-border)] px-3.5 pt-2 pb-1 text-xs text-[var(--ssm-text-muted)]">
                {createHint}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Compact controls shown below xl (on xl+ they sit cleanly at top of right StoragePanel) */}
      <div className="flex shrink-0 items-center gap-1 xl:hidden">
        <button
          type="button"
          onClick={onToggleHidden}
          aria-pressed={showHidden}
          title={showHidden ? 'Sembunyikan file tersembunyi' : 'Tampilkan file tersembunyi'}
          aria-label={showHidden ? 'Sembunyikan file tersembunyi' : 'Tampilkan file tersembunyi'}
          className={`flex h-11 w-11 items-center justify-center rounded-lg transition-colors sm:h-9 sm:w-9 ${
            showHidden
              ? 'bg-[var(--ssm-accent-soft)] text-[var(--ssm-accent-text)]'
              : 'text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)]'
          }`}
        >
          {showHidden ? <Eye className="h-[18px] w-[18px]" /> : <EyeOff className="h-[18px] w-[18px]" />}
        </button>

        {showViewToggle && (
          <button
            type="button"
            onClick={() => onChangeViewMode?.(viewMode === 'list' ? 'grid' : 'list')}
            title={viewMode === 'list' ? 'Tampilan grid' : 'Tampilan daftar'}
            aria-label={viewMode === 'list' ? 'Beralih ke tampilan grid' : 'Beralih ke tampilan daftar'}
            className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--ssm-text-secondary)] transition-colors hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] sm:h-9 sm:w-9"
          >
            {viewMode === 'list' ? (
              <LayoutGrid className="h-[18px] w-[18px]" />
            ) : (
              <List className="h-[18px] w-[18px]" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          title="Muat ulang"
          aria-label="Muat ulang"
          className="hidden h-9 w-9 items-center justify-center rounded-lg text-[var(--ssm-text-secondary)] transition-colors hover:bg-[var(--ssm-surface-hover)] hover:text-[var(--ssm-text)] disabled:opacity-50 sm:flex"
        >
          <RefreshCw className={`h-[18px] w-[18px] ${isRefreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>
    </header>
  );
}
