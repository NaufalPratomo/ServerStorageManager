import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  File,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  Music,
  Presentation,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as api from '../lib/api.js';
import {
  formatBytes,
  formatDateId,
  getExtension,
  getFileCategory,
  getFileTypeLabel,
} from '../lib/format.js';

const NATIVE_VIDEO_EXTS = new Set(['.mp4', '.m4v', '.webm', '.ogv', '.mov']);
const NATIVE_AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac', '.opus']);
const TEXT_PREVIEW_EXTS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.log',
  '.csv',
  '.tsv',
  '.json',
  '.jsonc',
  '.xml',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
  '.cfg',
  '.conf',
  '.env',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.css',
  '.scss',
  '.less',
  '.sql',
  '.sh',
  '.bash',
  '.bat',
  '.cmd',
  '.ps1',
  '.py',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.c',
  '.cpp',
  '.h',
  '.hpp',
  '.cs',
  '.php',
  '.vue',
  '.svelte',
  '.html',
  '.htm',
  '.xhtml',
  '.gitignore',
  '.gitattributes',
  '.editorconfig',
  '.dockerfile',
]);

function FallbackIcon({ category, className = 'h-12 w-12' }) {
  switch (category) {
    case 'video':
      return <Film className={className} />;
    case 'audio':
      return <Music className={className} />;
    case 'spreadsheet':
      return <FileSpreadsheet className={className} />;
    case 'document':
      return <FileText className={className} />;
    case 'presentation':
      return <Presentation className={className} />;
    case 'archive':
      return <Archive className={className} />;
    case 'text':
      return <FileCode2 className={className} />;
    case 'image':
      return <ImageIcon className={className} />;
    default:
      return <File className={className} />;
  }
}

function getPreviewKind(item) {
  if (!item) return 'fallback';
  const ext = (item.ext || getExtension(item.name || '')).toLowerCase();
  const baseKey = (item.name || '').toLowerCase();
  const category = getFileCategory(ext, item.isDir);
  if (category === 'image') return 'image';
  if (NATIVE_VIDEO_EXTS.has(ext)) return 'video';
  if (NATIVE_AUDIO_EXTS.has(ext)) return 'audio';
  if (ext === '.pdf') return 'pdf';
  if (TEXT_PREVIEW_EXTS.has(ext) || TEXT_PREVIEW_EXTS.has(baseKey)) return 'text';
  return 'fallback';
}

export default function PreviewModal({
  item,
  items = [],
  onClose,
  onSelectItem,
  onDownload,
  onCopyLink,
}) {
  const [zoomed, setZoomed] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedContent, setCopiedContent] = useState(false);
  const [mediaError, setMediaError] = useState('');

  // Text preview state
  const [textState, setTextState] = useState({
    loading: false,
    content: '',
    truncated: false,
    originalSize: 0,
    error: '',
    fallback: false,
  });

  const ext = (item?.ext || getExtension(item?.name || '')).toLowerCase();
  const category = getFileCategory(ext, item?.isDir);
  const kind = useMemo(() => getPreviewKind(item), [item]);
  const previewUrl = item ? api.getPreviewUrl(item.path) : '';

  // Image gallery siblings within current folder
  const imageList = useMemo(() => {
    if (kind !== 'image') return [];
    const list = items.filter(
      (it) => !it.isDir && getFileCategory(it.ext || getExtension(it.name), false) === 'image',
    );
    if (list.length === 0 && item) return [item];
    return list;
  }, [items, kind, item]);

  const currentImgIdx = useMemo(() => {
    if (!item || imageList.length === 0) return -1;
    return imageList.findIndex((it) => it.path === item.path);
  }, [item, imageList]);

  const hasPrev = kind === 'image' && imageList.length > 1 && currentImgIdx > 0;
  const hasNext =
    kind === 'image' && imageList.length > 1 && currentImgIdx >= 0 && currentImgIdx < imageList.length - 1;

  const goPrev = () => {
    if (hasPrev) {
      onSelectItem?.(imageList[currentImgIdx - 1]);
    }
  };

  const goNext = () => {
    if (hasNext) {
      onSelectItem?.(imageList[currentImgIdx + 1]);
    }
  };

  // Reset per-item visual states
  useEffect(() => {
    setZoomed(false);
    setMediaError('');
    setCopiedContent(false);
  }, [item?.path]);

  // Keyboard navigation (Escape, ArrowLeft, ArrowRight)
  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
      } else if (e.key === 'ArrowLeft' && hasPrev) {
        e.preventDefault();
        onSelectItem?.(imageList[currentImgIdx - 1]);
      } else if (e.key === 'ArrowRight' && hasNext) {
        e.preventDefault();
        onSelectItem?.(imageList[currentImgIdx + 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, onClose, hasPrev, hasNext, imageList, currentImgIdx, onSelectItem]);

  // Fetch text preview safely (rendered as plain React text node inside <pre><code>)
  useEffect(() => {
    if (!item || kind !== 'text') {
      setTextState({
        loading: false,
        content: '',
        truncated: false,
        originalSize: 0,
        error: '',
        fallback: false,
      });
      return;
    }

    const ac = new AbortController();
    setTextState({
      loading: true,
      content: '',
      truncated: false,
      originalSize: 0,
      error: '',
      fallback: false,
    });

    (async () => {
      try {
        const res = await fetch(previewUrl, { signal: ac.signal });
        if (res.status === 415) {
          if (!ac.signal.aborted) {
            setTextState({
              loading: false,
              content: '',
              truncated: false,
              originalSize: 0,
              error: '',
              fallback: true,
            });
          }
          return;
        }
        if (!res.ok) {
          let msg = `Gagal memuat pratinjau (HTTP ${res.status}).`;
          try {
            const errJson = await res.json();
            if (errJson?.error) msg = errJson.error;
          } catch {
            // ignore JSON parse errors
          }
          throw new Error(msg);
        }
        const truncated = res.headers.get('X-Preview-Truncated') === '1';
        const originalSize = Number(res.headers.get('X-Original-Size') || item.size || 0);
        const text = await res.text();
        if (!ac.signal.aborted) {
          setTextState({
            loading: false,
            content: text,
            truncated,
            originalSize,
            error: '',
            fallback: false,
          });
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setTextState({
          loading: false,
          content: '',
          truncated: false,
          originalSize: 0,
          error: err.message || 'Gagal membaca isi file.',
          fallback: false,
        });
      }
    })();

    return () => ac.abort();
  }, [item, kind, previewUrl]);

  if (!item) return null;

  const handleCopyLinkClick = async () => {
    const ok = await onCopyLink?.(item.path);
    if (ok !== false) {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    }
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(textState.content);
      setCopiedContent(true);
      setTimeout(() => setCopiedContent(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const showFallback = kind === 'fallback' || textState.fallback || Boolean(mediaError);
  const lineCount = textState.content ? textState.content.split(/\r?\n/).length : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau ${item.name}`}
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/88 text-slate-100 backdrop-blur-xs"
      onClick={onClose}
    >
      {/* Header */}
      <header
        onClick={(e) => e.stopPropagation()}
        className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-slate-900/90 px-3 py-2.5 sm:px-5"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-sm font-semibold text-white sm:text-base" title={item.name}>
              {item.name}
            </h2>
            {kind === 'image' && imageList.length > 1 && currentImgIdx >= 0 && (
              <span className="shrink-0 rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-200">
                {currentImgIdx + 1} / {imageList.length}
              </span>
            )}
          </div>
          <p className="truncate text-[11px] tabular-nums text-slate-300">
            {getFileTypeLabel(item)}
            {item.size !== undefined ? ` · ${formatBytes(item.size)}` : ''}
            {item.mtime ? ` · ${formatDateId(item.mtime)}` : ''}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {kind === 'image' && !mediaError && (
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              title={zoomed ? 'Sesuaikan layar' : 'Perbesar gambar'}
              aria-label={zoomed ? 'Sesuaikan gambar ke layar' : 'Perbesar gambar'}
              className="hidden h-9 items-center gap-1.5 rounded-md bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20 sm:inline-flex"
            >
              {zoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
              <span>{zoomed ? 'Pas' : 'Zoom'}</span>
            </button>
          )}

          {kind === 'text' && !textState.loading && !textState.error && textState.content && (
            <button
              type="button"
              onClick={handleCopyText}
              className="hidden h-9 items-center gap-1.5 rounded-md bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20 sm:inline-flex"
            >
              {copiedContent ? (
                <>
                  <Check className="h-4 w-4 text-emerald-300" />
                  <span>Disalin</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  <span>Salin Isi</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={handleCopyLinkClick}
            title="Salin tautan"
            aria-label="Salin tautan"
            className="inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-md bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/20 sm:h-9 sm:min-w-0"
          >
            {copiedLink ? (
              <>
                <Check className="h-4 w-4 text-emerald-300" />
                <span className="hidden sm:inline">Tersalin</span>
              </>
            ) : (
              <>
                <Link2 className="h-4 w-4" />
                <span className="hidden sm:inline">Salin Tautan</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onDownload?.(item)}
            className="inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-md bg-[var(--ssm-accent)] px-3.5 text-xs font-medium text-white hover:bg-[var(--ssm-accent-hover)] dark:text-slate-950 sm:h-9 sm:min-w-0"
          >
            <Download className="h-4 w-4" />
            <span className="hidden sm:inline">Unduh</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pratinjau"
            className="flex h-11 w-11 items-center justify-center rounded-md bg-white/10 text-white hover:bg-white/20 sm:h-9 sm:w-9"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Body */}
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3 sm:p-6"
        onClick={onClose}
      >
        {/* Prev / Next arrows for images */}
        {hasPrev && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            aria-label="Gambar sebelumnya"
            className="absolute left-2 z-20 flex h-11 w-11 items-center justify-center rounded-md bg-slate-900/75 text-white shadow-lg ring-1 ring-white/15 transition-colors hover:bg-slate-800 sm:left-5"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}
        {hasNext && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            aria-label="Gambar berikutnya"
            className="absolute right-2 z-20 flex h-11 w-11 items-center justify-center rounded-md bg-slate-900/75 text-white shadow-lg ring-1 ring-white/15 transition-colors hover:bg-slate-800 sm:right-5"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}

        {/* Image preview (includes safe <img> rendering for .svg) */}
        {kind === 'image' && !mediaError && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              setZoomed((z) => !z);
            }}
            className={`ssm-scroll max-h-full max-w-full rounded-lg ${
              zoomed
                ? 'overflow-auto'
                : 'flex min-h-[300px] items-center justify-center overflow-hidden'
            }`}
          >
            <img
              key={previewUrl}
              src={previewUrl}
              alt={item.name}
              width={1280}
              height={800}
              onError={() =>
                setMediaError('Gambar tidak dapat dimuat oleh browser. Silakan unduh file.')
              }
              className={`rounded-lg shadow-2xl ${
                zoomed
                  ? 'h-auto w-auto max-h-none max-w-none cursor-zoom-out'
                  : 'h-auto w-auto max-h-[calc(100vh-120px)] max-w-[calc(100vw-48px)] cursor-zoom-in object-contain'
              } ${
                ext === '.png' || ext === '.svg' || ext === '.webp' || ext === '.gif'
                  ? 'bg-[repeating-conic-gradient(#e2e8f0_0%_25%,#f8fafc_0%_50%)] bg-[length:16px_16px] dark:bg-[repeating-conic-gradient(#334155_0%_25%,#1e293b_0%_50%)]'
                  : ''
              }`}
            />
          </div>
        )}

        {/* Video preview */}
        {kind === 'video' && !mediaError && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex aspect-[16/10] max-h-[calc(100vh-120px)] min-h-[300px] w-full max-w-5xl items-center justify-center overflow-hidden rounded-lg bg-black shadow-2xl"
          >
            <video
              key={previewUrl}
              src={previewUrl}
              controls
              playsInline
              preload="metadata"
              onError={() =>
                setMediaError(
                  'Codec video ini tidak didukung langsung oleh browser. Silakan unduh file untuk memutarnya.',
                )
              }
              className="h-full w-full object-contain"
            />
          </div>
        )}

        {/* Audio preview */}
        {kind === 'audio' && !mediaError && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-6 text-center text-[var(--ssm-text)] shadow-2xl"
          >
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-lg bg-[var(--ssm-accent-soft)] text-[var(--ssm-accent-text)]">
              <Music className="h-8 w-8" />
            </div>
            <h3 className="truncate text-base font-semibold">{item.name}</h3>
            <p className="mt-1 text-xs tabular-nums text-[var(--ssm-text-muted)]">
              {getFileTypeLabel(item)} · {formatBytes(item.size)}
            </p>
            <audio
              key={previewUrl}
              src={previewUrl}
              controls
              preload="metadata"
              onError={() =>
                setMediaError('Format audio tidak didukung browser. Silakan unduh file.')
              }
              className="mt-5 w-full"
            />
          </div>
        )}

        {/* PDF preview */}
        {kind === 'pdf' && !mediaError && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="aspect-[16/10] h-full max-h-[calc(100vh-110px)] min-h-[300px] w-full max-w-6xl overflow-hidden rounded-lg border border-white/15 bg-white shadow-2xl"
          >
            <iframe
              key={previewUrl}
              src={previewUrl}
              title={item.name}
              width={1200}
              height={750}
              className="h-full w-full border-0"
            />
          </div>
        )}

        {/* Text / Code / Log / CSV / HTML safe read-only preview */}
        {kind === 'text' && !showFallback && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] text-[var(--ssm-text)] shadow-2xl"
          >
            {textState.truncated && (
              <div
                role="status"
                className="flex shrink-0 items-center gap-2 border-b border-[var(--ssm-warning)]/40 bg-[var(--ssm-warning-soft)] px-4 py-2.5 text-xs text-[var(--ssm-warning)]"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--ssm-warning)]" />
                <span>
                  Pratinjau dipotong karena ukuran file besar (total{' '}
                  {formatBytes(textState.originalSize)}). Unduh file untuk melihat isi lengkap.
                </span>
              </div>
            )}

            <div className="flex shrink-0 items-center justify-between border-b border-[var(--ssm-border)] bg-[var(--ssm-surface-subtle)] px-4 py-2 text-[11px] text-[var(--ssm-text-muted)]">
              <span className="font-medium">Pratinjau Teks (Read-only)</span>
              {!textState.loading && !textState.error && (
                <span className="tabular-nums">
                  {lineCount.toLocaleString('id-ID')} baris · {formatBytes(textState.content.length)}
                </span>
              )}
            </div>

            {textState.loading ? (
              <div className="flex flex-1 items-center justify-center gap-2 text-sm text-[var(--ssm-text-secondary)]">
                <Loader2 className="h-5 w-5 animate-spin text-[var(--ssm-accent)]" />
                <span>Memuat isi file...</span>
              </div>
            ) : textState.error ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                <p className="text-sm text-[var(--ssm-danger)]">{textState.error}</p>
                <button
                  type="button"
                  onClick={() => onDownload?.(item)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-[var(--ssm-accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--ssm-accent-hover)] dark:text-slate-950 sm:min-h-0"
                >
                  <Download className="h-4 w-4" />
                  Unduh File
                </button>
              </div>
            ) : (
              <div className="ssm-scroll flex-1 overflow-auto bg-[var(--ssm-surface)] p-4">
                <pre className="m-0 font-mono text-xs leading-relaxed whitespace-pre text-[var(--ssm-text)] sm:text-[13px]">
                  <code>{textState.content}</code>
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Fallback download card */}
        {showFallback && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="ssm-fade-in w-full max-w-md rounded-lg border border-[var(--ssm-border)] bg-[var(--ssm-surface)] p-7 text-center text-[var(--ssm-text)] shadow-2xl"
          >
            <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-lg bg-[var(--ssm-surface-subtle)] text-[var(--ssm-text-secondary)]">
              <FallbackIcon category={category} className="h-10 w-10" />
            </div>
            <h3 className="break-words text-base font-semibold text-[var(--ssm-text)]">
              {item.name}
            </h3>
            <p className="mt-1 text-xs tabular-nums text-[var(--ssm-text-muted)]">
              {getFileTypeLabel(item)} · {formatBytes(item.size)}
            </p>
            <p className="mt-3 text-sm text-[var(--ssm-text-secondary)]">
              {mediaError ||
                'Format file ini tidak mendukung pratinjau langsung di browser. Silakan unduh untuk membukanya.'}
            </p>
            <div className="mt-5 flex justify-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-md px-4 py-2 text-sm font-medium text-[var(--ssm-text-secondary)] hover:bg-[var(--ssm-surface-hover)] sm:min-h-0"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => onDownload?.(item)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-[var(--ssm-accent)] px-5 py-2 text-sm font-medium text-white hover:bg-[var(--ssm-accent-hover)] dark:text-slate-950 sm:min-h-0"
              >
                <Download className="h-4 w-4" />
                Unduh File
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
