const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];

const idNumberFmt = new Intl.NumberFormat('id-ID', {
  maximumFractionDigits: 1,
  minimumFractionDigits: 0,
});

const idDateFmt = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.avif', '.svg']);
const VIDEO_EXTS = new Set(['.mp4', '.m4v', '.webm', '.ogv', '.mov', '.mkv', '.avi']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac', '.opus', '.wma']);
const ARCHIVE_EXTS = new Set(['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz', '.tgz', '.iso']);
const SHEET_EXTS = new Set(['.xls', '.xlsx', '.csv', '.tsv', '.ods']);
const DOC_EXTS = new Set(['.doc', '.docx', '.odt', '.rtf']);
const SLIDE_EXTS = new Set(['.ppt', '.pptx', '.odp']);
const TEXT_EXTS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.log',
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
]);

const PREVIEWABLE_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.ico',
  '.avif',
  '.svg',
  '.mp4',
  '.m4v',
  '.webm',
  '.ogv',
  '.mov',
  '.mp3',
  '.wav',
  '.ogg',
  '.m4a',
  '.flac',
  '.aac',
  '.opus',
  '.pdf',
  ...TEXT_EXTS,
  '.csv',
  '.tsv',
]);

const DRIVE_TYPE_LABELS = {
  fixed: 'Lokal',
  removable: 'USB',
  network: 'Jaringan',
  optical: 'Optik',
};

const ACTION_LABELS = {
  mkdir: 'Buat folder',
  upload: 'Unggah',
  download: 'Unduh',
  download_zip: 'Unduh ZIP',
  rename: 'Ganti nama',
  move: 'Pindah',
  copy: 'Salin',
  trash: 'Ke Sampah',
  delete: 'Hapus permanen',
  restore: 'Pulihkan',
  empty_trash: 'Kosongkan Sampah',
  open: 'Buka',
};

export function formatBytes(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return '0 B';
  if (num < 1024) return `${Math.round(num)} B`;
  const exp = Math.min(Math.floor(Math.log(num) / Math.log(1024)), BYTE_UNITS.length - 1);
  const value = num / 1024 ** exp;
  return `${idNumberFmt.format(value)} ${BYTE_UNITS[exp]}`;
}

export function formatDateId(isoString) {
  if (!isoString) return '-';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '-';
  return `${idDateFmt.format(date).replace(',', '')} WIB`;
}

export function getExtension(name = '') {
  const idx = name.lastIndexOf('.');
  if (idx <= 0 || idx === name.length - 1) return '';
  return name.slice(idx).toLowerCase();
}

export function getFileCategory(ext = '', isDir = false) {
  if (isDir) return 'folder';
  const normalized = ext.startsWith('.') ? ext.toLowerCase() : ext ? `.${ext.toLowerCase()}` : '';
  if (IMAGE_EXTS.has(normalized)) return 'image';
  if (VIDEO_EXTS.has(normalized)) return 'video';
  if (AUDIO_EXTS.has(normalized)) return 'audio';
  if (normalized === '.pdf') return 'pdf';
  if (SHEET_EXTS.has(normalized)) return 'spreadsheet';
  if (DOC_EXTS.has(normalized)) return 'document';
  if (SLIDE_EXTS.has(normalized)) return 'presentation';
  if (ARCHIVE_EXTS.has(normalized)) return 'archive';
  if (TEXT_EXTS.has(normalized)) return 'text';
  return 'other';
}

export function getFileTypeLabel(item) {
  if (item?.isDir) return 'Folder';
  const ext = (item?.ext || getExtension(item?.name || '')).toLowerCase();
  if (!ext) return 'File';
  return ext.slice(1).toUpperCase();
}

export function isPreviewable(ext = '') {
  const normalized = ext.startsWith('.') ? ext.toLowerCase() : ext ? `.${ext.toLowerCase()}` : '';
  return PREVIEWABLE_EXTS.has(normalized);
}

export function getDriveTypeLabel(type) {
  return DRIVE_TYPE_LABELS[type] || 'Lokal';
}

export function getActionLabel(action) {
  return ACTION_LABELS[action] || action || 'Aksi';
}

export function getDriveRoot(winPath = '') {
  const match = /^([A-Za-z]):/.exec(String(winPath).trim());
  return match ? `${match[1].toUpperCase()}:\\` : '';
}

export function joinWinPath(base = '', name = '') {
  const cleanBase = String(base).replace(/[\\/]+$/, '');
  const cleanName = String(name).replace(/^[\\/]+/, '');
  if (!cleanBase) return cleanName;
  if (/^[A-Za-z]:$/.test(cleanBase)) {
    return cleanName ? `${cleanBase}\\${cleanName}` : `${cleanBase}\\`;
  }
  return cleanName ? `${cleanBase}\\${cleanName}` : cleanBase;
}

export function getParentPath(winPath = '') {
  const trimmed = String(winPath).trim().replace(/\//g, '\\');
  if (!trimmed || /^[A-Za-z]:\\?$/.test(trimmed)) return null;
  const noTrailing = trimmed.replace(/\\+$/, '');
  const lastSlash = noTrailing.lastIndexOf('\\');
  if (lastSlash < 0) return null;
  const parent = noTrailing.slice(0, lastSlash);
  return /^[A-Za-z]:$/.test(parent) ? `${parent}\\` : parent;
}

export function buildBreadcrumbs(winPath = '') {
  const trimmed = String(winPath).trim().replace(/\//g, '\\');
  const driveMatch = /^([A-Za-z]:)(?:\\(.*))?$/.exec(trimmed);
  if (!driveMatch) return [];

  const driveLetter = driveMatch[1].toUpperCase();
  const rootPath = `${driveLetter}\\`;
  const crumbs = [{ label: `${driveLetter}`, path: rootPath, isDrive: true }];

  const rest = (driveMatch[2] || '').replace(/\\+$/, '');
  if (!rest) return crumbs;

  const segments = rest.split('\\').filter(Boolean);
  let acc = rootPath;
  for (const segment of segments) {
    acc = joinWinPath(acc, segment);
    crumbs.push({ label: segment, path: acc, isDrive: false });
  }
  return crumbs;
}

export function getCapacityTone(percent) {
  if (percent >= 92) return 'danger';
  if (percent >= 80) return 'warning';
  return 'normal';
}

export function getUsagePercent(used, total) {
  const u = Number(used);
  const t = Number(total);
  if (!Number.isFinite(u) || !Number.isFinite(t) || t <= 0) return 0;
  return Math.max(0, Math.min(100, (u / t) * 100));
}
