import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Folder,
  File as FileIcon,
  Info,
  RefreshCw,
  Star,
  X,
} from 'lucide-react';
import Sidebar from './components/Sidebar.jsx';
import TopBar from './components/TopBar.jsx';
import DriveGrid from './components/DriveGrid.jsx';
import FileBrowser from './components/FileBrowser.jsx';
import StoragePanel from './components/StoragePanel.jsx';
import UploadDrawer from './components/UploadDrawer.jsx';
import PreviewModal from './components/PreviewModal.jsx';
import MoveCopyModal from './components/MoveCopyModal.jsx';
import ConfirmDialog from './components/ConfirmDialog.jsx';
import TrashView from './components/TrashView.jsx';
import ActivityView from './components/ActivityView.jsx';
import AboutView from './components/AboutView.jsx';
import JobsToast from './components/JobsToast.jsx';
import * as api from './lib/api.js';
import {
  formatBytes,
  formatDateId,
  getActionLabel,
  getDriveRoot,
  getParentPath,
} from './lib/format.js';

function readInitialViewMode() {
  try {
    return localStorage.getItem('ssm-view-mode') === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}

function readPathFromUrl() {
  try {
    const sp = new URLSearchParams(window.location.search);
    return sp.get('path') || '';
  } catch {
    return '';
  }
}

function writePathToUrl(nextPath, replace = false) {
  try {
    const url = new URL(window.location.href);
    if (nextPath) {
      url.searchParams.set('path', nextPath);
    } else {
      url.searchParams.delete('path');
    }
    const target = `${url.pathname}${url.search}${url.hash}`;
    if (replace) {
      window.history.replaceState({ path: nextPath }, '', target);
    } else {
      window.history.pushState({ path: nextPath }, '', target);
    }
  } catch {
    // ignore history errors
  }
}

async function copyTextSafe(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } finally {
      ta.remove();
    }
    return ok;
  }
}

function isEditableTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function formatMutationError(err, fallback = 'Operasi gagal.') {
  if (err?.status === 403) {
    return err.message || 'Akses ditolak: lokasi ini dilindungi atau tidak memiliki izin Windows (EPERM).';
  }
  return err?.message || fallback;
}

function getSystemTypedToken(items, fallbackToken = 'KONFIRMASI') {
  if (Array.isArray(items) && items.length === 1 && items[0]?.name) {
    return items[0].name;
  }
  return fallbackToken;
}

export default function App() {
  const initialUrlPath = useMemo(() => readPathFromUrl(), []);

  // Layout preferences
  const [viewMode, setViewMode] = useState(readInitialViewMode);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showHidden, setShowHidden] = useState(false);

  // Navigation state
  const [activeView, setActiveView] = useState(initialUrlPath ? 'files' : 'drives');
  const [currentPath, setCurrentPath] = useState(initialUrlPath);

  // Drives state
  const [drives, setDrives] = useState([]);
  const [serverInfo, setServerInfo] = useState(null);
  const [drivesLoading, setDrivesLoading] = useState(true);
  const [drivesError, setDrivesError] = useState('');

  // Directory listing state
  const [dirMeta, setDirMeta] = useState({
    parentPath: null,
    isDriveRoot: false,
    isSystem: false,
    isProtected: false,
    isReadOnly: false,
    skipped: 0,
  });
  const [items, setItems] = useState([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [filesError, setFilesError] = useState('');
  const [sort, setSort] = useState('name');
  const [dir, setDir] = useState('asc');
  const [selectedPaths, setSelectedPaths] = useState(() => new Set());

  // Search state
  const [searchInput, setSearchInput] = useState('');
  const [activeSearchQuery, setActiveSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchTruncated, setSearchTruncated] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchRoot, setSearchRoot] = useState('');
  const searchAbortRef = useRef(null);

  // Secondary views data
  const [recentItems, setRecentItems] = useState([]);
  const [favoriteItems, setFavoriteItems] = useState([]);
  const [trashItems, setTrashItems] = useState([]);
  const [activityItems, setActivityItems] = useState([]);
  const [secondaryLoading, setSecondaryLoading] = useState(false);
  const [secondaryError, setSecondaryError] = useState('');

  // Task 6 state (modals/drawers/jobs)
  const [uploadTasks, setUploadTasks] = useState([]);
  const [uploadConflict, setUploadConflict] = useState('rename');
  const [previewItem, setPreviewItem] = useState(null);
  const [moveCopyState, setMoveCopyState] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const [activeJobs, setActiveJobs] = useState([]);

  const uploadSpeedRef = useRef(new Map());
  const uploadAbortRef = useRef(new Map());
  const currentPathRef = useRef(currentPath);
  const activeViewRef = useRef(activeView);
  const activeSearchQueryRef = useRef(activeSearchQuery);

  currentPathRef.current = currentPath;
  activeViewRef.current = activeView;
  activeSearchQueryRef.current = activeSearchQuery;

  // Lightweight inline dialogs for Task 5 (Create Folder / Rename / Detail)
  const [promptDialog, setPromptDialog] = useState(null);
  const [detailDialog, setDetailDialog] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);
  const filesReqSeqRef = useRef(0);
  const secondaryReqSeqRef = useRef(0);

  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute('webkitdirectory', '');
      folderInputRef.current.setAttribute('directory', '');
    }
  }, []);

  // Toast helper
  const showToast = useCallback((message, tone = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  // Theme sync
  // Persist view mode
  useEffect(() => {
    try {
      localStorage.setItem('ssm-view-mode', viewMode);
    } catch {
      // ignore
    }
  }, [viewMode]);

  // Fetch drives
  const loadDrives = useCallback(async (forceRefresh = false) => {
    setDrivesLoading(true);
    setDrivesError('');
    try {
      const data = await api.listDrives(forceRefresh);
      setDrives(Array.isArray(data?.drives) ? data.drives : []);
      setServerInfo(data?.server || null);
    } catch (err) {
      setDrivesError(err.message || 'Gagal memuat daftar drive.');
    } finally {
      setDrivesLoading(false);
    }
  }, []);

  // Fetch directory contents
  const loadFiles = useCallback(
    async (targetPath, opts = {}) => {
      if (!targetPath) return;
      const reqId = ++filesReqSeqRef.current;
      const useSort = opts.sort ?? sort;
      const useDir = opts.dir ?? dir;
      const useHidden = opts.showHidden ?? showHidden;
      setFilesLoading(true);
      setFilesError('');
      try {
        const data = await api.listFiles({
          path: targetPath,
          sort: useSort,
          dir: useDir,
          showHidden: useHidden,
        });
        if (reqId !== filesReqSeqRef.current) return;
        setCurrentPath(data.path);
        if (data.path !== targetPath) {
          writePathToUrl(data.path, true);
        }
        setDirMeta({
          parentPath: data.parentPath ?? null,
          isDriveRoot: Boolean(data.isDriveRoot),
          isSystem: Boolean(data.isSystem),
          isProtected: Boolean(data.isProtected),
          isReadOnly: Boolean(data.isReadOnly),
          skipped: Number(data.skipped || 0),
        });
        setItems(Array.isArray(data.items) ? data.items : []);
        setSelectedPaths(new Set());
      } catch (err) {
        if (reqId !== filesReqSeqRef.current) return;
        setFilesError(err.message || 'Gagal memuat isi folder.');
        setItems([]);
      } finally {
        if (reqId === filesReqSeqRef.current) {
          setFilesLoading(false);
        }
      }
    },
    [sort, dir, showHidden],
  );

  // Fetch trash count quietly for sidebar badge
  const loadTrashSummary = useCallback(async () => {
    try {
      const data = await api.listTrash();
      setTrashItems(Array.isArray(data?.items) ? data.items : []);
    } catch {
      // silent for background badge refresh
    }
  }, []);

  const loadSecondaryView = useCallback(async (view) => {
    const reqId = ++secondaryReqSeqRef.current;
    setSecondaryLoading(true);
    setSecondaryError('');
    try {
      if (view === 'recent') {
        const data = await api.listRecent(50);
        if (reqId !== secondaryReqSeqRef.current) return;
        setRecentItems(Array.isArray(data?.items) ? data.items : []);
      } else if (view === 'favorites') {
        const data = await api.listFavorites();
        if (reqId !== secondaryReqSeqRef.current) return;
        setFavoriteItems(Array.isArray(data?.items) ? data.items : []);
      } else if (view === 'trash') {
        const data = await api.listTrash();
        if (reqId !== secondaryReqSeqRef.current) return;
        setTrashItems(Array.isArray(data?.items) ? data.items : []);
      } else if (view === 'activity') {
        const data = await api.listActivity(150);
        if (reqId !== secondaryReqSeqRef.current) return;
        setActivityItems(Array.isArray(data?.items) ? data.items : []);
      }
    } catch (err) {
      if (reqId !== secondaryReqSeqRef.current) return;
      setSecondaryError(err.message || 'Gagal memuat data.');
    } finally {
      if (reqId === secondaryReqSeqRef.current) {
        setSecondaryLoading(false);
      }
    }
  }, []);

  // Initial load
  useEffect(() => {
    loadDrives(false);
    loadTrashSummary();
  }, [loadDrives, loadTrashSummary]);

  // Load files whenever currentPath / sort / dir / showHidden changes while in files view
  useEffect(() => {
    if (activeView === 'files' && currentPath) {
      loadFiles(currentPath);
    }
  }, [activeView, currentPath, sort, dir, showHidden, loadFiles]);

  // Load secondary view data on switch
  useEffect(() => {
    if (
      activeView === 'recent' ||
      activeView === 'favorites' ||
      activeView === 'trash' ||
      activeView === 'activity'
    ) {
      loadSecondaryView(activeView);
    }
  }, [activeView, loadSecondaryView]);

  // Sync browser back/forward history
  useEffect(() => {
    const onPopState = () => {
      const nextPath = readPathFromUrl();
      setActiveSearchQuery('');
      setSearchInput('');
      if (nextPath) {
        setCurrentPath(nextPath);
        setActiveView('files');
      } else {
        setCurrentPath('');
        setActiveView('drives');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Navigation helpers
  const navigateToPath = useCallback((targetPath, { replace = false } = {}) => {
    if (!targetPath) return;
    searchAbortRef.current?.abort();
    setActiveSearchQuery('');
    setSearchError('');
    setSelectedPaths(new Set());
    setCurrentPath(targetPath);
    setActiveView('files');
    writePathToUrl(targetPath, replace);
  }, []);

  const navigateToView = useCallback((view) => {
    filesReqSeqRef.current += 1;
    searchAbortRef.current?.abort();
    setActiveSearchQuery('');
    setSearchError('');
    setSelectedPaths(new Set());
    if (view === 'drives') {
      setCurrentPath('');
      writePathToUrl('');
    }
    setActiveView(view);
  }, []);

  const handleSelectDrive = useCallback(
    (drive) => {
      if (!drive || drive.offline) return;
      navigateToPath(drive.id);
    },
    [navigateToPath],
  );

  // Search scope: current folder when browsing, or first online drive
  const resolvedSearchRoot = useMemo(() => {
    if (activeView === 'files' && currentPath) return currentPath;
    if (activeView === 'search' && searchRoot) return searchRoot;
    const firstOnline = drives.find((d) => !d.offline);
    return firstOnline ? firstOnline.id : '';
  }, [activeView, currentPath, searchRoot, drives]);

  const searchRootReadOnly = useMemo(() => {
    if (!searchRoot) return false;
    const root = getDriveRoot(searchRoot).toUpperCase();
    const match = drives.find((d) => d.id.toUpperCase() === root);
    return Boolean(match?.readOnly);
  }, [searchRoot, drives]);

  const runSearch = useCallback(
    async (query, opts = {}) => {
      const q = String(query || '').trim();
      if (!q) {
        setActiveSearchQuery('');
        if (activeView === 'search') {
          setActiveView(currentPath ? 'files' : 'drives');
        }
        return;
      }
      const root = resolvedSearchRoot;
      if (!root) {
        showToast('Tidak ada drive aktif untuk dicari.', 'warning');
        return;
      }
      const useHidden = opts.showHidden ?? showHidden;

      filesReqSeqRef.current += 1;
      searchAbortRef.current?.abort();
      const ac = new AbortController();
      searchAbortRef.current = ac;

      setSearchRoot(root);
      setActiveSearchQuery(q);
      setActiveView('search');
      setSearchLoading(true);
      setSearchError('');
      setSelectedPaths(new Set());

      try {
        const data = await api.searchFiles({
          root,
          q,
          maxResults: 200,
          showHidden: useHidden,
          signal: ac.signal,
        });
        if (!ac.signal.aborted) {
          setSearchResults(Array.isArray(data?.results) ? data.results : []);
          setSearchTruncated(Boolean(data?.truncated));
        }
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setSearchError(err.message || 'Pencarian gagal.');
          setSearchResults([]);
        }
      } finally {
        if (!ac.signal.aborted) {
          setSearchLoading(false);
        }
      }
    },
    [activeView, currentPath, resolvedSearchRoot, showHidden, showToast],
  );

  const handleToggleHidden = useCallback(() => {
    const next = !showHidden;
    setShowHidden(next);
    if (activeView === 'search' && activeSearchQuery) {
      runSearch(activeSearchQuery, { showHidden: next });
    }
  }, [showHidden, activeView, activeSearchQuery, runSearch]);

  const handleClearSearch = useCallback(() => {
    searchAbortRef.current?.abort();
    setSearchInput('');
    setActiveSearchQuery('');
    setSearchResults([]);
    setSearchError('');
    setSearchTruncated(false);
    setSelectedPaths(new Set());
    if (activeView === 'search') {
      setActiveView(currentPath ? 'files' : 'drives');
    }
  }, [activeView, currentPath]);

  // Sort toggle
  const handleSortChange = useCallback(
    (key) => {
      if (sort === key) {
        setDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      } else {
        setSort(key);
        setDir(key === 'mtime' || key === 'size' ? 'desc' : 'asc');
      }
    },
    [sort],
  );

  // Refresh current view
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await loadDrives(true);
      if (activeView === 'files' && currentPath) {
        await loadFiles(currentPath);
      } else if (activeView === 'search' && activeSearchQuery) {
        await runSearch(activeSearchQuery);
      } else if (
        activeView === 'recent' ||
        activeView === 'favorites' ||
        activeView === 'trash' ||
        activeView === 'activity'
      ) {
        await loadSecondaryView(activeView);
      }
    } finally {
      setIsRefreshing(false);
    }
  }, [activeView, currentPath, activeSearchQuery, loadDrives, loadFiles, runSearch, loadSecondaryView]);

  // Keyboard shortcuts: Escape, Ctrl+A, Backspace
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (promptDialog) {
          setPromptDialog(null);
          return;
        }
        if (detailDialog) {
          setDetailDialog(null);
          return;
        }
        if (confirmState) {
          setConfirmState(null);
          return;
        }
        if (moveCopyState) {
          setMoveCopyState(null);
          return;
        }
        if (previewItem) {
          setPreviewItem(null);
          return;
        }
        if (sidebarOpen) {
          setSidebarOpen(false);
          return;
        }
        if (selectedPaths.size > 0) {
          setSelectedPaths(new Set());
          return;
        }
        if (activeView === 'search') {
          handleClearSearch();
        }
        return;
      }

      if (isEditableTarget(e.target)) return;
      if (promptDialog || detailDialog || confirmState || previewItem || moveCopyState) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        if (activeView === 'files' || activeView === 'search') {
          const list = activeView === 'search' ? searchResults : items;
          if (list.length > 0) {
            e.preventDefault();
            setSelectedPaths(new Set(list.map((it) => it.path)));
          }
        }
        return;
      }

      if (e.key === 'Backspace' && activeView === 'files') {
        e.preventDefault();
        const parent = dirMeta.parentPath ?? getParentPath(currentPath);
        if (parent) {
          navigateToPath(parent);
        } else {
          navigateToView('drives');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeView,
    currentPath,
    dirMeta.parentPath,
    items,
    searchResults,
    selectedPaths,
    promptDialog,
    detailDialog,
    confirmState,
    previewItem,
    moveCopyState,
    sidebarOpen,
    handleClearSearch,
    navigateToPath,
    navigateToView,
  ]);

  // Share deep link
  const handleCopyShareLink = useCallback(
    async (targetPath, successMsg = 'Tautan folder disalin ke clipboard.') => {
      const url = `${window.location.origin}/?path=${encodeURIComponent(targetPath)}`;
      const ok = await copyTextSafe(url);
      if (ok) {
        showToast(successMsg, 'success');
      } else {
        showToast('Gagal menyalin tautan.', 'error');
      }
      return ok;
    },
    [showToast],
  );

  // Favorite toggle
  const handleToggleFavorite = useCallback(
    async (item) => {
      try {
        if (item.isFavorite) {
          await api.removeFavorite(item.path);
          showToast(`"${item.name}" dihapus dari Favorit.`, 'info');
        } else {
          await api.addFavorite({
            path: item.path,
            name: item.name,
            isDir: Boolean(item.isDir),
          });
          showToast(`"${item.name}" ditambahkan ke Favorit.`, 'success');
        }
        setItems((prev) =>
          prev.map((it) =>
            it.path === item.path ? { ...it, isFavorite: !item.isFavorite } : it,
          ),
        );
        setSearchResults((prev) =>
          prev.map((it) =>
            it.path === item.path ? { ...it, isFavorite: !item.isFavorite } : it,
          ),
        );
        if (activeView === 'favorites') {
          loadSecondaryView('favorites');
        }
      } catch (err) {
        showToast(err.message || 'Gagal memperbarui Favorit.', 'error');
      }
    },
    [activeView, loadSecondaryView, showToast],
  );

  // Item open (folder navigates, file sets previewItem hook for Task 6 PreviewModal)
  const handleOpenItem = useCallback(
    (item) => {
      if (item.isDir) {
        navigateToPath(item.path);
      } else {
        setPreviewItem(item);
      }
    },
    [navigateToPath],
  );

  // Downloads
  const handleDownloadItem = useCallback(
    async (item) => {
      try {
        if (item.isDir) {
          showToast(`Menyiapkan ZIP untuk "${item.name}"...`, 'info');
          await api.downloadZip([item.path]);
        } else {
          api.triggerSingleDownload(item.path);
        }
      } catch (err) {
        showToast(err.message || 'Gagal mengunduh item.', 'error');
      }
    },
    [showToast],
  );

  const handleDownloadSelected = useCallback(
    async (selectedItems) => {
      if (!selectedItems.length) return;
      if (selectedItems.length === 1) {
        await handleDownloadItem(selectedItems[0]);
        return;
      }
      try {
        showToast(`Menyiapkan ZIP untuk ${selectedItems.length} item...`, 'info');
        await api.downloadZip(selectedItems.map((it) => it.path));
      } catch (err) {
        showToast(err.message || 'Gagal membuat arsip ZIP.', 'error');
      }
    },
    [handleDownloadItem, showToast],
  );

  // Detail info dialog
  const handleShowInfo = useCallback(
    async (item) => {
      try {
        const info = await api.getFileInfo(item.path);
        setDetailDialog(info);
      } catch (err) {
        showToast(err.message || 'Gagal memuat detail item.', 'error');
      }
    },
    [showToast],
  );

  // Upload flow (tracks tasks in uploadTasks state for UploadDrawer)
  const handleUploadEntries = useCallback(
    async (entries, { confirmSystem = false, conflict, targetPathOverride } = {}) => {
      const targetPath = targetPathOverride || currentPathRef.current;
      if (!targetPath || !entries?.length) return;
      const useConflict = conflict || uploadConflict || 'rename';
      const normalizedEntries = entries.map((entry) => {
        if (entry instanceof File) {
          return { file: entry, relativePath: entry.webkitRelativePath || entry.name };
        }
        return {
          file: entry.file,
          relativePath: entry.relativePath || entry.file?.webkitRelativePath || entry.file?.name || '',
        };
      });
      const expectedTotal = normalizedEntries.reduce(
        (sum, e) => sum + (Number(e.file?.size) || 0),
        0,
      );
      const taskId = `up-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const label =
        normalizedEntries.length === 1
          ? normalizedEntries[0]?.file?.name || '1 file'
          : `${normalizedEntries.length} file`;

      uploadSpeedRef.current.set(taskId, {
        lastLoaded: 0,
        lastAt: Date.now(),
        speedBps: 0,
      });

      const { promise, abort } = api.uploadFilesWithProgress({
        targetPath,
        files: normalizedEntries,
        conflict: useConflict,
        confirmSystem,
        onProgress: ({ loaded, total, percent }) => {
          const tracker = uploadSpeedRef.current.get(taskId);
          const now = Date.now();
          let speedBps = tracker?.speedBps || 0;
          if (tracker) {
            const dt = (now - tracker.lastAt) / 1000;
            if (dt >= 0.25) {
              const inst = Math.max(0, (loaded - tracker.lastLoaded) / dt);
              speedBps = tracker.speedBps > 0 ? tracker.speedBps * 0.55 + inst * 0.45 : inst;
              tracker.lastLoaded = loaded;
              tracker.lastAt = now;
              tracker.speedBps = speedBps;
            }
          }
          const finalTotal = total || expectedTotal;
          const finalPercent =
            finalTotal > 0 ? Math.min(100, Math.round((loaded / finalTotal) * 100)) : percent;
          setUploadTasks((prev) =>
            prev.map((t) =>
              t.id === taskId
                ? { ...t, loaded, total: finalTotal, percent: finalPercent, speedBps }
                : t,
            ),
          );
        },
      });

      uploadAbortRef.current.set(taskId, abort);

      setUploadTasks((prev) => [
        {
          id: taskId,
          label,
          targetPath,
          conflict: useConflict,
          percent: 0,
          loaded: 0,
          total: expectedTotal,
          speedBps: 0,
          status: 'uploading',
          uploadedCount: 0,
          skippedCount: 0,
          errorCount: 0,
          errors: [],
          error: '',
        },
        ...prev,
      ]);

      try {
        const res = await promise;
        uploadSpeedRef.current.delete(taskId);
        uploadAbortRef.current.delete(taskId);
        const okCount = res?.uploaded?.length || 0;
        const skipCount = res?.skipped?.length || 0;
        const errList = Array.isArray(res?.errors) ? res.errors : [];
        const errCount = errList.length;

        setUploadTasks((prev) =>
          prev.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: errCount > 0 && okCount === 0 ? 'error' : 'done',
                  percent: 100,
                  speedBps: 0,
                  uploadedCount: okCount,
                  skippedCount: skipCount,
                  errorCount: errCount,
                  errors: errList,
                }
              : t,
          ),
        );

        if (okCount > 0) {
          showToast(
            `${okCount} file berhasil diunggah${skipCount ? `, ${skipCount} dilewati` : ''}${errCount ? `, ${errCount} gagal` : ''}.`,
            errCount > 0 ? 'warning' : 'success',
          );
          if (
            activeViewRef.current === 'files' &&
            currentPathRef.current &&
            currentPathRef.current.toLowerCase() === targetPath.toLowerCase()
          ) {
            await loadFiles(currentPathRef.current);
          }
        } else if (skipCount > 0 && errCount === 0) {
          showToast(`${skipCount} file dilewati karena sudah ada.`, 'info');
        } else if (errCount > 0) {
          showToast(errList[0].error || 'Upload gagal.', 'error');
        }
      } catch (err) {
        uploadSpeedRef.current.delete(taskId);
        uploadAbortRef.current.delete(taskId);
        if (err?.name === 'AbortError') {
          setUploadTasks((prev) =>
            prev.map((t) => (t.id === taskId ? { ...t, status: 'cancelled', speedBps: 0 } : t)),
          );
          showToast('Upload dibatalkan.', 'info');
        } else if (err?.requiresConfirm) {
          setUploadTasks((prev) => prev.filter((t) => t.id !== taskId));
          setConfirmState({
            title: 'Konfirmasi Upload ke Folder Sistem',
            message: err.message,
            details: [targetPath],
            confirmLabel: 'Tetap Unggah',
            tone: 'warning',
            onConfirm: async () => {
              setConfirmState(null);
              await handleUploadEntries(normalizedEntries, {
                confirmSystem: true,
                conflict: useConflict,
                targetPathOverride: targetPath,
              });
            },
          });
        } else {
          const msg = formatMutationError(err, 'Gagal mengunggah file.');
          setUploadTasks((prev) =>
            prev.map((t) =>
              t.id === taskId ? { ...t, status: 'error', speedBps: 0, error: msg } : t,
            ),
          );
          showToast(msg, 'error');
        }
      }
    },
    [uploadConflict, loadFiles, showToast],
  );

  const handleCancelUploadTask = useCallback((taskId) => {
    uploadAbortRef.current.get(taskId)?.();
  }, []);

  const handleRemoveUploadTask = useCallback((taskId) => {
    uploadSpeedRef.current.delete(taskId);
    uploadAbortRef.current.delete(taskId);
    setUploadTasks((prev) => prev.filter((t) => t.id !== taskId));
  }, []);

  const handleClearFinishedUploads = useCallback(() => {
    setUploadTasks((prev) => {
      for (const t of prev) {
        if (t.status !== 'uploading') {
          uploadSpeedRef.current.delete(t.id);
          uploadAbortRef.current.delete(t.id);
        }
      }
      return prev.filter((t) => t.status === 'uploading');
    });
  }, []);

  const handleFileInputChange = (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length > 0) {
      handleUploadEntries(
        files.map((file) => ({ file, relativePath: file.webkitRelativePath || file.name })),
      );
    }
  };

  // Create Folder / Rename handlers
  const handleNewFolder = useCallback(() => {
    if (!currentPath || dirMeta.isReadOnly) return;
    setPromptDialog({
      mode: 'mkdir',
      title: 'Buat Folder Baru',
      label: 'Nama folder',
      value: '',
      error: '',
      confirmLabel: 'Buat',
    });
  }, [currentPath, dirMeta.isReadOnly]);

  const handleRenameItem = useCallback((item) => {
    setPromptDialog({
      mode: 'rename',
      title: 'Ganti Nama',
      label: 'Nama baru',
      value: item.name,
      item,
      error: '',
      confirmLabel: 'Simpan',
    });
  }, []);

  const submitPromptDialog = useCallback(
    async (e, confirmSystem = false) => {
      e?.preventDefault?.();
      if (!promptDialog) return;
      const trimmed = promptDialog.value.trim();
      if (!trimmed) {
        setPromptDialog((prev) => (prev ? { ...prev, error: 'Nama tidak boleh kosong.' } : null));
        return;
      }

      try {
        if (promptDialog.mode === 'mkdir') {
          const targetParent = currentPathRef.current;
          await api.createFolder({
            parentPath: targetParent,
            name: trimmed,
            confirmSystem,
          });
          setPromptDialog(null);
          showToast(`Folder "${trimmed}" berhasil dibuat.`, 'success');
          if (
            activeViewRef.current === 'files' &&
            currentPathRef.current.toLowerCase() === targetParent.toLowerCase()
          ) {
            await loadFiles(currentPathRef.current);
          }
        } else if (promptDialog.mode === 'rename' && promptDialog.item) {
          await api.renameItem({
            path: promptDialog.item.path,
            newName: trimmed,
            confirmSystem,
          });
          setPromptDialog(null);
          showToast(`Nama diubah menjadi "${trimmed}".`, 'success');
          if (activeViewRef.current === 'search' && activeSearchQueryRef.current) {
            await runSearch(activeSearchQueryRef.current);
          } else if (activeViewRef.current === 'files' && currentPathRef.current) {
            await loadFiles(currentPathRef.current);
          }
        }
      } catch (err) {
        if (err?.requiresConfirm) {
          const snapshot = promptDialog;
          const targetParent = currentPathRef.current;
          setPromptDialog(null);
          setConfirmState({
            title: 'Konfirmasi Tindakan Sistem',
            message: err.message,
            confirmLabel: 'Lanjutkan',
            tone: 'warning',
            onConfirm: async () => {
              setConfirmState(null);
              try {
                if (snapshot.mode === 'mkdir') {
                  await api.createFolder({
                    parentPath: targetParent,
                    name: trimmed,
                    confirmSystem: true,
                  });
                  showToast(`Folder "${trimmed}" berhasil dibuat.`, 'success');
                  if (
                    activeViewRef.current === 'files' &&
                    currentPathRef.current.toLowerCase() === targetParent.toLowerCase()
                  ) {
                    await loadFiles(currentPathRef.current);
                  }
                } else if (snapshot.mode === 'rename' && snapshot.item) {
                  await api.renameItem({
                    path: snapshot.item.path,
                    newName: trimmed,
                    confirmSystem: true,
                  });
                  showToast(`Nama diubah menjadi "${trimmed}".`, 'success');
                  if (activeViewRef.current === 'search' && activeSearchQueryRef.current) {
                    await runSearch(activeSearchQueryRef.current);
                  } else if (activeViewRef.current === 'files' && currentPathRef.current) {
                    await loadFiles(currentPathRef.current);
                  }
                }
              } catch (retryErr) {
                showToast(formatMutationError(retryErr, 'Tindakan gagal.'), 'error');
              }
            },
          });
        } else if (err?.status === 403) {
          const msg = formatMutationError(err, 'Operasi ditolak.');
          setPromptDialog(null);
          showToast(msg, 'error');
        } else {
          setPromptDialog((prev) =>
            prev ? { ...prev, error: err.message || 'Operasi gagal.' } : null,
          );
        }
      }
    },
    [promptDialog, loadFiles, runSearch, showToast],
  );

  // Move / Copy handlers
  const handleMoveItems = useCallback((targetItems) => {
    setMoveCopyState({ mode: 'move', items: targetItems });
  }, []);

  const handleCopyItems = useCallback((targetItems) => {
    setMoveCopyState({ mode: 'copy', items: targetItems });
  }, []);

  const refreshActiveListing = useCallback(async () => {
    const view = activeViewRef.current;
    const q = activeSearchQueryRef.current;
    const p = currentPathRef.current;
    if (view === 'search' && q) {
      await runSearch(q);
    } else if (view === 'files' && p) {
      await loadFiles(p);
    } else if (view === 'trash') {
      await loadSecondaryView('trash');
    } else if (view === 'activity') {
      await loadSecondaryView('activity');
    }
  }, [runSearch, loadFiles, loadSecondaryView]);

  const handleJobFinished = useCallback(
    async (job) => {
      if (!job) return;
      if (job.status === 'completed') {
        showToast(`${job.label} selesai.`, 'success');
      } else if (job.status === 'failed') {
        showToast(`${job.label} gagal: ${job.error || 'terjadi kesalahan.'}`, 'error');
      } else if (job.status === 'cancelled') {
        showToast(`${job.label} dibatalkan.`, 'info');
      }
      await loadDrives(true);
      await loadTrashSummary();
      await refreshActiveListing();
    },
    [showToast, loadDrives, loadTrashSummary, refreshActiveListing],
  );

  const handleMoveCopyConfirm = useCallback(
    async ({ destinationDir, conflict }) => {
      if (!moveCopyState) return;
      const { mode, items: targetItems } = moveCopyState;
      const paths = targetItems.map((it) => it.path);
      const isMove = mode === 'move';
      const summary =
        targetItems.length === 1
          ? `"${targetItems[0].name}"`
          : `${targetItems.length} item`;

      const execute = async (confirmSystem = false) => {
        try {
          const res = isMove
            ? await api.moveItems({ paths, destinationDir, conflict, confirmSystem })
            : await api.copyItems({ paths, destinationDir, conflict, confirmSystem });

          setMoveCopyState(null);
          if (res?.mode === 'job' && res.job) {
            setActiveJobs((prev) => [res.job, ...prev]);
            showToast(
              `${isMove ? 'Pemindahan' : 'Penyalinan'} ${summary} sedang berjalan di latar belakang.`,
              'info',
            );
          } else {
            showToast(
              `${summary} berhasil ${isMove ? 'dipindahkan' : 'disalin'} ke ${destinationDir}.`,
              'success',
            );
            setSelectedPaths(new Set());
            await refreshActiveListing();
          }
        } catch (err) {
          if (err?.requiresConfirm) {
            setMoveCopyState(null);
            setConfirmState({
              title: isMove
                ? 'Konfirmasi Pindah Path Sistem'
                : 'Konfirmasi Salin ke Folder Sistem',
              message: err.message,
              details: [...paths, `Tujuan: ${destinationDir}`],
              confirmLabel: isMove ? 'Tetap Pindahkan' : 'Tetap Salin',
              tone: 'warning',
              requireTypedText: isMove
                ? getSystemTypedToken(targetItems, 'PINDAH')
                : '',
              onConfirm: async () => {
                setConfirmState(null);
                await execute(true);
              },
            });
          } else {
            showToast(
              formatMutationError(err, `Gagal ${isMove ? 'memindahkan' : 'menyalin'} item.`),
              'error',
            );
          }
        }
      };

      await execute(false);
    },
    [moveCopyState, refreshActiveListing, showToast],
  );

  // Delete (routes through ConfirmDialog with Recycle/Permanent toggle + system typed confirmation)
  const handleDeleteItems = useCallback(
    (targetItems) => {
      if (!targetItems?.length) return;
      const summary =
        targetItems.length === 1
          ? `"${targetItems[0].name}"`
          : `${targetItems.length} item terpilih`;
      const hasSystem = targetItems.some((it) => it.isSystem);
      const systemToken = hasSystem ? getSystemTypedToken(targetItems, 'HAPUS') : '';

      setConfirmState({
        title: hasSystem ? 'Konfirmasi Hapus Path Sistem' : 'Hapus Item?',
        message: hasSystem
          ? `${summary} termasuk path sistem Windows. Pindahkan ke Sampah agar masih dapat dipulihkan, atau pilih hapus permanen.`
          : `${summary} akan dipindahkan ke Sampah dan masih dapat dipulihkan kapan saja.`,
        details: targetItems.map((it) => it.path),
        confirmLabel: 'Pindahkan ke Sampah',
        tone: hasSystem ? 'warning' : 'danger',
        requireTypedText: systemToken,
        toggle: {
          label: 'Mode penghapusan',
          uncheckedLabel: 'Pindah ke Sampah',
          checkedLabel: 'Hapus Permanen',
          defaultChecked: false,
          description: 'Item disimpan di Sampah server dan dapat dipulihkan.',
          checkedDescription: 'Peringatan: item akan dihapus permanen dan tidak dapat dipulihkan.',
          checkedTone: 'danger',
          checkedConfirmLabel: 'Hapus Permanen',
          checkedMessage: `${summary} akan dihapus secara permanen dari server. Tindakan ini tidak dapat dibatalkan.`,
          checkedRequireTypedText: systemToken,
        },
        onConfirm: async ({ toggleChecked }) => {
          const permanent = Boolean(toggleChecked);
          setConfirmState(null);
          const performDelete = async (confirmSystem = false) => {
            try {
              const res = await api.deleteItems({
                paths: targetItems.map((it) => it.path),
                permanent,
                confirmSystem,
              });
              if (res?.mode === 'job' && res.job) {
                setActiveJobs((prev) => [res.job, ...prev]);
                showToast(`Penghapusan permanen ${summary} berjalan di latar belakang.`, 'info');
              } else {
                const errCount = res?.errors?.length || 0;
                if (errCount > 0) {
                  showToast(
                    `${res.results?.length || 0} berhasil, ${errCount} gagal.`,
                    'warning',
                  );
                } else {
                  showToast(
                    permanent
                      ? `${summary} dihapus permanen.`
                      : `${summary} dipindahkan ke Sampah.`,
                    'success',
                  );
                }
              }
              setSelectedPaths(new Set());
              await loadTrashSummary();
              await refreshActiveListing();
            } catch (err) {
              if (err?.requiresConfirm) {
                setConfirmState({
                  title: permanent
                    ? 'Konfirmasi Hapus Permanen Path Sistem'
                    : 'Konfirmasi Hapus Path Sistem',
                  message: err.message,
                  details: targetItems.map((it) => it.path),
                  confirmLabel: permanent ? 'Tetap Hapus Permanen' : 'Tetap Pindahkan',
                  tone: permanent ? 'danger' : 'warning',
                  requireTypedText: getSystemTypedToken(targetItems, 'HAPUS'),
                  onConfirm: async () => {
                    setConfirmState(null);
                    await performDelete(true);
                  },
                });
              } else {
                showToast(formatMutationError(err, 'Gagal menghapus item.'), 'error');
              }
            }
          };
          await performDelete(hasSystem);
        },
      });
    },
    [loadTrashSummary, refreshActiveListing, showToast],
  );

  // Trash actions
  const handleRestoreTrash = useCallback(
    async (item) => {
      try {
        const res = await api.restoreTrash(item.id);
        showToast(
          res?.renamed
            ? `"${item.name}" dipulihkan dengan nama baru ke lokasi asal.`
            : `"${item.name}" berhasil dipulihkan.`,
          'success',
        );
        await loadSecondaryView('trash');
        await loadDrives(true);
      } catch (err) {
        showToast(formatMutationError(err, 'Gagal memulihkan item.'), 'error');
      }
    },
    [loadSecondaryView, loadDrives, showToast],
  );

  const handleDeleteTrashPermanent = useCallback(
    (item) => {
      setConfirmState({
        title: 'Hapus Permanen dari Sampah?',
        message: `"${item.name}" akan dihapus permanen dari server dan tidak dapat dipulihkan.`,
        details: [item.originalPath],
        confirmLabel: 'Hapus Permanen',
        tone: 'danger',
        onConfirm: async () => {
          setConfirmState(null);
          try {
            await api.deleteTrashItem(item.id);
            showToast(`"${item.name}" dihapus permanen.`, 'success');
            await loadSecondaryView('trash');
            await loadDrives(true);
          } catch (err) {
            showToast(formatMutationError(err, 'Gagal menghapus permanen.'), 'error');
          }
        },
      });
    },
    [loadSecondaryView, loadDrives, showToast],
  );

  const handleEmptyTrash = useCallback(
    (list, totalBytes) => {
      setConfirmState({
        title: 'Kosongkan Sampah?',
        message: `Semua ${list.length} item (${formatBytes(totalBytes)}) di Sampah akan dihapus secara permanen. Tindakan ini tidak dapat dibatalkan.`,
        confirmLabel: 'Kosongkan Sampah',
        tone: 'danger',
        onConfirm: async () => {
          setConfirmState(null);
          try {
            const res = await api.emptyTrash();
            const errCount = res?.errors?.length || 0;
            showToast(
              errCount > 0
                ? `${res.deleted || 0} item dihapus, ${errCount} gagal.`
                : 'Sampah berhasil dikosongkan.',
              errCount > 0 ? 'warning' : 'success',
            );
            await loadSecondaryView('trash');
            await loadDrives(true);
          } catch (err) {
            showToast(formatMutationError(err, 'Gagal mengosongkan Sampah.'), 'error');
          }
        },
      });
    },
    [loadSecondaryView, loadDrives, showToast],
  );

  const canCreateHere = activeView === 'files' && Boolean(currentPath) && !dirMeta.isProtected;
  const searchScopeLabel = resolvedSearchRoot || '';
  const showViewToggle = activeView === 'files' || activeView === 'search';

  return (
    <div className="flex h-full overflow-hidden bg-[var(--ssm-bg)] text-[var(--ssm-text)]">
      {/* Hidden native pickers for + Baru menu */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />

      {/* Sidebar */}
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        activeView={activeView}
        onNavigateView={navigateToView}
        drives={drives}
        currentPath={currentPath}
        onSelectDrive={handleSelectDrive}
        trashCount={trashItems.length}
        serverName={serverInfo?.hostname || ''}
      />

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar
          onOpenSidebar={() => setSidebarOpen(true)}
          searchQuery={searchInput}
          onSearchChange={setSearchInput}
          onSearchSubmit={runSearch}
          onClearSearch={handleClearSearch}
          searchScopeLabel={searchScopeLabel}
          isSearching={searchLoading}
          searchDisabled={!resolvedSearchRoot && drives.length === 0}
          canCreateHere={canCreateHere}
          isReadOnly={dirMeta.isReadOnly}
          onNewFolder={handleNewFolder}
          onUploadFiles={() => fileInputRef.current?.click()}
          onUploadFolder={() => folderInputRef.current?.click()}
          showHidden={showHidden}
          onToggleHidden={handleToggleHidden}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          showViewToggle={showViewToggle}
          onRefresh={handleRefresh}
          isRefreshing={isRefreshing}
        />

        <main className="ssm-scroll flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="mx-auto flex min-h-full max-w-[1440px] flex-col">
            {activeView === 'drives' && (
              <DriveGrid
                drives={drives}
                server={serverInfo}
                loading={drivesLoading}
                error={drivesError}
                onRetry={() => loadDrives(true)}
                onSelectDrive={handleSelectDrive}
              />
            )}

            {(activeView === 'files' || activeView === 'search') && (
              <FileBrowser
                path={activeView === 'search' ? searchRoot : currentPath}
                items={activeView === 'search' ? searchResults : items}
                skipped={activeView === 'search' ? 0 : dirMeta.skipped}
                isSystem={activeView === 'search' ? false : dirMeta.isSystem}
                isProtected={activeView === 'search' ? false : dirMeta.isProtected}
                isReadOnly={activeView === 'search' ? searchRootReadOnly : dirMeta.isReadOnly}
                loading={activeView === 'search' ? searchLoading : filesLoading}
                error={activeView === 'search' ? searchError : filesError}
                viewMode={viewMode}
                sort={sort}
                dir={dir}
                onSortChange={handleSortChange}
                onNavigateDrives={() => navigateToView('drives')}
                onNavigatePath={navigateToPath}
                onRetry={() =>
                  activeView === 'search'
                    ? runSearch(activeSearchQuery)
                    : loadFiles(currentPath)
                }
                selectedPaths={selectedPaths}
                onSelectionChange={setSelectedPaths}
                onOpenItem={handleOpenItem}
                onDownloadItem={handleDownloadItem}
                onDownloadSelected={handleDownloadSelected}
                onToggleFavorite={handleToggleFavorite}
                onRenameItem={handleRenameItem}
                onMoveItems={handleMoveItems}
                onCopyItems={handleCopyItems}
                onDeleteItems={handleDeleteItems}
                onShowInfo={handleShowInfo}
                onNewFolder={handleNewFolder}
                onUploadFiles={() => fileInputRef.current?.click()}
                onDropUpload={(extracted) => handleUploadEntries(extracted)}
                onCopyShareLink={handleCopyShareLink}
                isSearchMode={activeView === 'search'}
                searchQuery={activeSearchQuery}
                searchRoot={searchRoot}
                searchTruncated={searchTruncated}
                onClearSearch={handleClearSearch}
              />
            )}

            {activeView === 'recent' && (
              <SimpleListView
                icon={Clock}
                title="Terbaru"
                subtitle="File dan folder yang baru saja diakses atau diubah."
                loading={secondaryLoading}
                error={secondaryError}
                onRetry={() => loadSecondaryView('recent')}
                emptyText="Belum ada aktivitas file terbaru."
                items={recentItems}
                renderMeta={(item) =>
                  `${getActionLabel(item.lastAction)} · ${formatDateId(item.accessedAt)}`
                }
                onOpen={(item) => {
                  if (item.isDir) {
                    navigateToPath(item.path);
                  } else {
                    const parent = getParentPath(item.path);
                    if (parent) navigateToPath(parent);
                    setPreviewItem(item);
                  }
                }}
              />
            )}

            {activeView === 'favorites' && (
              <SimpleListView
                icon={Star}
                title="Favorit"
                subtitle="Akses cepat ke folder dan file yang Anda tandai."
                loading={secondaryLoading}
                error={secondaryError}
                onRetry={() => loadSecondaryView('favorites')}
                emptyText="Belum ada item favorit. Klik ikon bintang pada file atau folder."
                items={favoriteItems}
                renderMeta={(item) => `Ditambahkan ${formatDateId(item.createdAt)}`}
                onOpen={(item) => {
                  if (item.isDir) {
                    navigateToPath(item.path);
                  } else {
                    setPreviewItem(item);
                  }
                }}
                onRemove={async (item) => {
                  try {
                    await api.removeFavorite(item.path);
                    showToast(`"${item.name}" dihapus dari Favorit.`, 'info');
                    await loadSecondaryView('favorites');
                  } catch (err) {
                    showToast(err.message || 'Gagal menghapus dari Favorit.', 'error');
                  }
                }}
              />
            )}

            {activeView === 'trash' && (
              <TrashView
                items={trashItems}
                loading={secondaryLoading}
                error={secondaryError}
                onRetry={() => loadSecondaryView('trash')}
                onRestore={handleRestoreTrash}
                onDeletePermanent={handleDeleteTrashPermanent}
                onEmptyTrash={handleEmptyTrash}
              />
            )}

            {activeView === 'activity' && (
              <ActivityView
                items={activityItems}
                loading={secondaryLoading}
                error={secondaryError}
                onRetry={() => loadSecondaryView('activity')}
              />
            )}

            {activeView === 'about' && (
              <AboutView server={serverInfo} drives={drives} />
            )}
          </div>
        </main>
      </div>

      {/* Right Storage Panel (Cloudo 3-column desktop layout) */}
      <StoragePanel
        drives={drives}
        items={activeView === 'files' ? items : []}
        activeView={activeView}
        onSelectDrive={handleSelectDrive}
        canCreateHere={canCreateHere}
        isReadOnly={dirMeta.isReadOnly}
        onUploadFiles={() => fileInputRef.current?.click()}
        showHidden={showHidden}
        onToggleHidden={handleToggleHidden}
        viewMode={viewMode}
        onChangeViewMode={setViewMode}
        showViewToggle={showViewToggle}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
      />

      {/* Inline Prompt Dialog (Buat Folder / Ganti Nama) */}
      {promptDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ssm-prompt-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          onClick={() => setPromptDialog(null)}
        >
          <form
            onSubmit={submitPromptDialog}
            onClick={(e) => e.stopPropagation()}
            className="ssm-fade-in w-full max-w-md rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-5 shadow-[var(--ssm-shadow-lg)]"
          >
            <h2 id="ssm-prompt-title" className="text-base font-semibold text-[var(--ssm-text)]">
              {promptDialog.title}
            </h2>
            <label
              htmlFor="ssm-prompt-input"
              className="mt-3 block text-xs font-medium text-[var(--ssm-text-secondary)]"
            >
              {promptDialog.label}
            </label>
            <input
              id="ssm-prompt-input"
              type="text"
              autoFocus
              value={promptDialog.value}
              onChange={(e) =>
                setPromptDialog((prev) =>
                  prev ? { ...prev, value: e.target.value, error: '' } : null,
                )
              }
              className="mt-1.5 h-11 w-full rounded-md border border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-3 text-sm text-[var(--ssm-text)] focus:border-[var(--ssm-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ssm-accent)] focus-visible:ring-offset-1 sm:h-10"
            />
            {promptDialog.error && (
              <p className="mt-2 text-xs text-[var(--ssm-danger)]">{promptDialog.error}</p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPromptDialog(null)}
                className="min-h-[44px] rounded-md px-4 py-2 text-sm font-medium text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-hover)] sm:min-h-0"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[44px] rounded-md bg-[var(--ssm-accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--ssm-accent-hover)] dark:text-slate-950 sm:min-h-0"
              >
                {promptDialog.confirmLabel}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Detail Dialog */}
      {detailDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ssm-detail-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          onClick={() => setDetailDialog(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="ssm-fade-in w-full max-w-md rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-5 shadow-[var(--ssm-shadow-lg)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[var(--ssm-accent-soft)] text-[var(--ssm-accent-text)]">
                  <Info className="h-5 w-5" />
                </span>
                <h2
                  id="ssm-detail-title"
                  className="truncate text-base font-semibold text-[var(--ssm-text)]"
                >
                  {detailDialog.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailDialog(null)}
                aria-label="Tutup detail"
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md p-1 text-[var(--ssm-text-muted)] hover:bg-[var(--ssm-surface-hover)] sm:min-h-8 sm:min-w-8"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between gap-4 border-b border-[var(--ssm-border)] pb-2">
                <dt className="text-[var(--ssm-text-muted)]">Jenis</dt>
                <dd className="font-medium text-[var(--ssm-text)]">
                  {detailDialog.isDir ? 'Folder' : detailDialog.ext || 'File'}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-[var(--ssm-border)] pb-2">
                <dt className="text-[var(--ssm-text-muted)]">
                  {detailDialog.isDir ? 'Isi folder' : 'Ukuran'}
                </dt>
                <dd className="font-medium tabular-nums text-[var(--ssm-text)]">
                  {detailDialog.isDir
                    ? detailDialog.childCount !== null
                      ? `${detailDialog.childCount} item`
                      : '-'
                    : formatBytes(detailDialog.size)}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-[var(--ssm-border)] pb-2">
                <dt className="text-[var(--ssm-text-muted)]">Diubah</dt>
                <dd className="tabular-nums text-[var(--ssm-text)]">{formatDateId(detailDialog.mtime)}</dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-[var(--ssm-border)] pb-2">
                <dt className="text-[var(--ssm-text-muted)]">Dibuat</dt>
                <dd className="tabular-nums text-[var(--ssm-text)]">{formatDateId(detailDialog.birthtime)}</dd>
              </div>
              <div>
                <dt className="text-[var(--ssm-text-muted)]">Lokasi</dt>
                <dd className="mt-1 break-all rounded-md bg-[var(--ssm-surface-subtle)] px-2.5 py-1.5 text-xs tabular-nums text-[var(--ssm-text-secondary)]">
                  {detailDialog.path}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      )}

      <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />

      <PreviewModal
        item={previewItem}
        items={
          activeView === 'search'
            ? searchResults
            : activeView === 'files'
              ? items
              : previewItem
                ? [previewItem]
                : []
        }
        onClose={() => setPreviewItem(null)}
        onSelectItem={setPreviewItem}
        onDownload={handleDownloadItem}
        onCopyLink={(filePath) =>
          handleCopyShareLink(
            getParentPath(filePath) || filePath,
            'Tautan lokasi file disalin ke clipboard.',
          )
        }
      />

      {moveCopyState && (
        <MoveCopyModal
          mode={moveCopyState.mode}
          items={moveCopyState.items || []}
          drives={drives}
          initialPath={currentPath}
          onClose={() => setMoveCopyState(null)}
          onConfirm={handleMoveCopyConfirm}
          onRequestSystemConfirm={(cfg) =>
            setConfirmState({
              title: cfg.title,
              message: cfg.message,
              confirmLabel: cfg.confirmLabel || 'Lanjutkan',
              tone: 'warning',
              onConfirm: async () => {
                setConfirmState(null);
                await cfg.onConfirm?.();
              },
            })
          }
        />
      )}

      {/* Floating bottom-right stack for UploadDrawer & JobsToast */}
      <div className="pointer-events-none fixed right-4 bottom-4 z-40 flex flex-col items-end gap-3">
        <JobsToast
          seedJobs={activeJobs}
          onJobFinished={handleJobFinished}
          onError={(msg) => showToast(msg, 'error')}
        />
        <UploadDrawer
          tasks={uploadTasks}
          conflict={uploadConflict}
          onConflictChange={setUploadConflict}
          onCancelTask={handleCancelUploadTask}
          onRemoveTask={handleRemoveUploadTask}
          onClearFinished={handleClearFinishedUploads}
          onUploadFiles={() => fileInputRef.current?.click()}
          onUploadFolder={() => folderInputRef.current?.click()}
          canUpload={canCreateHere && !dirMeta.isReadOnly}
        />
      </div>

      {/* Toasts */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-2 px-4"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`ssm-fade-in flex max-w-md items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium shadow-[var(--ssm-shadow-lg)] ${
                toast.tone === 'error'
                  ? 'border-[var(--ssm-danger)]/40 bg-[var(--ssm-danger)] text-white dark:text-slate-950'
                  : toast.tone === 'success'
                    ? 'border-[var(--ssm-success)]/40 bg-[var(--ssm-success)] text-white dark:text-slate-950'
                    : toast.tone === 'warning'
                      ? 'border-[var(--ssm-warning)]/40 bg-[var(--ssm-warning)] text-white dark:text-slate-950'
                      : 'border-[var(--ssm-border-strong)] bg-[var(--ssm-text)] text-[var(--ssm-surface)]'
              }`}
            >
              {toast.tone === 'error' ? (
                <AlertCircle className="h-4 w-4 shrink-0" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              )}
              <span>{toast.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SimpleListView({
  icon: Icon,
  title,
  subtitle,
  loading,
  error,
  onRetry,
  emptyText,
  items = [],
  renderMeta,
  onOpen,
  onRemove,
}) {
  return (
    <div className="ssm-fade-in space-y-4">
      <div className="border-b border-[var(--ssm-border)] pb-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-lg font-semibold text-[var(--ssm-text)]">{title}</h1>
          {!loading && !error && items.length > 0 && (
            <span className="text-xs tabular-nums text-[var(--ssm-text-muted)]">
              {items.length} item
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs text-[var(--ssm-text-secondary)]">{subtitle}</p>
      </div>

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

      {loading ? (
        <div className="space-y-2 rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-4 shadow-none">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-12 rounded-md bg-[var(--ssm-surface-subtle)]" />
          ))}
        </div>
      ) : !error && items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--ssm-border-strong)] bg-[var(--ssm-surface)] px-6 py-16 text-center shadow-none">
          <Icon className="mx-auto mb-3 h-9 w-9 text-[var(--ssm-text-muted)]" />
          <p className="text-sm text-[var(--ssm-text-secondary)]">{emptyText}</p>
        </div>
      ) : !error ? (
        <div className="divide-y divide-[var(--ssm-border)] overflow-hidden rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] shadow-none">
          {items.map((item, idx) => (
            <div
              key={item.id || `${item.path}-${idx}`}
              className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--ssm-surface-hover)]"
            >
              {item.isDir !== undefined ? (
                item.isDir ? (
                  <Folder className="h-5 w-5 shrink-0 fill-current text-[var(--ssm-text-secondary)]" />
                ) : (
                  <FileIcon className="h-5 w-5 shrink-0 text-[var(--ssm-text-muted)]" />
                )
              ) : (
                <Icon className="h-4 w-4 shrink-0 text-[var(--ssm-text-muted)]" />
              )}
              <div className="min-w-0 flex-1">
                {onOpen ? (
                  <button
                    type="button"
                    onClick={() => onOpen(item)}
                    className="block max-w-full truncate text-left text-sm font-medium text-[var(--ssm-text)] hover:text-[var(--ssm-accent-text)] hover:underline"
                  >
                    {item.name}
                  </button>
                ) : (
                  <p className="truncate text-sm font-medium text-[var(--ssm-text)]">
                    {item.name}
                  </p>
                )}
                <p className="truncate text-[11px] tabular-nums text-[var(--ssm-text-muted)]">
                  {item.path}
                </p>
              </div>
              <span className="hidden shrink-0 text-xs tabular-nums text-[var(--ssm-text-secondary)] sm:inline">
                {renderMeta?.(item)}
              </span>
              {onRemove && (
                <button
                  type="button"
                  onClick={() => onRemove(item)}
                  aria-label={`Hapus ${item.name} dari daftar`}
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md p-1.5 text-[var(--ssm-text-muted)] hover:bg-[var(--ssm-danger-soft)] hover:text-[var(--ssm-danger)] sm:min-h-8 sm:min-w-8"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
