import fs from 'node:fs/promises';
import path from 'node:path';

export const TRASH_DIR_NAME = '.ssm-trash';

const DEVICE_PREFIX_RE = /^(?:\\\\[.?]\\|\/\/[.?]\/)/;
const UNC_PREFIX_RE = /^(?:\\\\|\/\/)/;
const BARE_DRIVE_RE = /^[A-Za-z]:$/;
const DRIVE_ABS_RE = /^[A-Za-z]:[\\/]/;
const INVALID_NAME_CHARS_RE = /[<>:"/\\|?*\x00-\x1f]/;
const INVALID_PATH_SEGMENT_CHARS_RE = /[<>"|?*\x00-\x1f:]/;
const TRAILING_DOT_OR_SPACE_RE = /[. ]$/;

const RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

const OS_SYSTEM_DIRS = [
  'windows',
  'program files',
  'program files (x86)',
  'programdata',
  'system volume information',
  '$recycle.bin',
  'recovery',
];

const ALL_DRIVE_SYSTEM_DIRS = ['system volume information', '$recycle.bin'];

export class PathError extends Error {
  /**
   * @param {string} message
   * @param {number} [status=400]
   */
  constructor(message, status = 400) {
    super(message);
    this.name = 'PathError';
    this.status = status;
  }
}

function isSameOrChild(targetLower, baseLower) {
  if (baseLower.endsWith('\\')) {
    return targetLower === baseLower || targetLower.startsWith(baseLower);
  }
  return targetLower === baseLower || targetLower.startsWith(`${baseLower}\\`);
}

/**
 * Validates and normalizes an absolute Windows drive path (e.g. "D:\\folder").
 * @param {string} rawPath
 * @returns {string}
 */
export function normalizeWinPath(rawPath) {
  if (typeof rawPath !== 'string') {
    throw new PathError('Path must be a string', 400);
  }
  if (rawPath.includes('\0')) {
    throw new PathError('Path must not contain null bytes', 400);
  }

  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new PathError('Path is required', 400);
  }
  if (DEVICE_PREFIX_RE.test(trimmed)) {
    throw new PathError('Device or extended Windows paths are not allowed', 400);
  }
  if (UNC_PREFIX_RE.test(trimmed)) {
    throw new PathError('UNC paths without a drive letter are not allowed', 400);
  }
  if (BARE_DRIVE_RE.test(trimmed)) {
    return `${trimmed[0].toUpperCase()}:\\`;
  }
  if (!DRIVE_ABS_RE.test(trimmed)) {
    throw new PathError('Path must start with an absolute Windows drive letter', 400);
  }

  const replaced = trimmed.replaceAll('/', '\\');
  let normalized = path.win32.normalize(replaced);
  normalized = `${normalized[0].toUpperCase()}${normalized.slice(1)}`;

  if (normalized.length > 3 && normalized.endsWith('\\')) {
    normalized = normalized.slice(0, -1);
  }
  if (!/^[A-Za-z]:\\/.test(normalized)) {
    throw new PathError('Normalized path is invalid', 400);
  }
  if (INVALID_PATH_SEGMENT_CHARS_RE.test(normalized.slice(3))) {
    throw new PathError('Path contains invalid Windows characters', 400);
  }
  if (normalized.length > 3) {
    for (const seg of normalized.slice(3).split('\\')) {
      if (TRAILING_DOT_OR_SPACE_RE.test(seg)) {
        throw new PathError('Path segments cannot end with a dot or space', 400);
      }
    }
  }

  return normalized;
}

/**
 * Validates a single Windows file or folder name.
 * @param {string} name
 * @returns {string}
 */
export function validateName(name) {
  if (typeof name !== 'string' || name.length === 0) {
    throw new PathError('Name cannot be empty', 400);
  }
  if (name === '.' || name === '..') {
    throw new PathError('Name cannot be "." or ".."', 400);
  }
  if (INVALID_NAME_CHARS_RE.test(name)) {
    throw new PathError('Name contains invalid Windows characters', 400);
  }
  if (TRAILING_DOT_OR_SPACE_RE.test(name)) {
    throw new PathError('Name cannot end with a dot or space', 400);
  }

  const baseName = name.split('.')[0].trimEnd().toUpperCase();
  if (RESERVED_NAMES.has(baseName)) {
    throw new PathError(`"${name}" is a reserved Windows device name`, 400);
  }

  return name;
}

/**
 * Returns the normalized drive root (e.g. "D:\\") for a Windows path.
 * @param {string} p
 * @returns {string}
 */
export function getDriveRoot(p) {
  return normalizeWinPath(p).slice(0, 3);
}

/**
 * Classifies a Windows path for app-root protection, OS system warnings, and internal trash dirs.
 * @param {string} p
 * @param {{ appRoot?: string, systemDrive?: string }} [opts={}]
 */
export function classifyPath(p, opts = {}) {
  const normalized = normalizeWinPath(p);
  const lower = normalized.toLowerCase();
  const driveRoot = normalized.slice(0, 3);
  const isDriveRoot = normalized.length === 3;

  const appRoot = opts.appRoot ? normalizeWinPath(opts.appRoot) : null;
  const isProtected = Boolean(appRoot && isSameOrChild(lower, appRoot.toLowerCase()));

  const trashRootLower = `${driveRoot}${TRASH_DIR_NAME}`.toLowerCase();
  const isTrashInternal = isSameOrChild(lower, trashRootLower);

  const systemDriveLetter = getDriveRoot(
    opts.systemDrive || process.env.SystemDrive || 'C:\\',
  )[0].toUpperCase();
  const isOnSystemDrive = driveRoot[0].toUpperCase() === systemDriveLetter;

  let isSystem = isDriveRoot;
  if (!isSystem) {
    const driveLower = driveRoot.toLowerCase();
    const dirsToCheck = isOnSystemDrive ? OS_SYSTEM_DIRS : ALL_DRIVE_SYSTEM_DIRS;
    for (const dir of dirsToCheck) {
      if (isSameOrChild(lower, `${driveLower}${dir}`)) {
        isSystem = true;
        break;
      }
    }
  }

  return {
    normalized,
    isDriveRoot,
    isProtected,
    isSystem,
    isTrashInternal,
  };
}

async function entryExists(fullPath) {
  try {
    await fs.lstat(fullPath);
    return true;
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}

/**
 * Ensures dirPath exists as a directory without calling fs.mkdir on Windows drive roots
 * or already-existing directories (which can throw EPERM on Windows).
 * @param {string} dirPath
 */
export async function ensureDir(dirPath) {
  try {
    const st = await fs.stat(dirPath);
    if (st.isDirectory()) {
      return;
    }
    throw new PathError('Lokasi tujuan bukan berupa folder.', 400);
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      throw err;
    }
  }
  await fs.mkdir(dirPath, { recursive: true });
}

/**
 * Returns a non-colliding file or folder name inside dirPath (e.g. "file (1).txt").
 * @param {string} dirPath
 * @param {string} fileName
 * @returns {Promise<string>}
 */
export async function resolveUniqueName(dirPath, fileName) {
  validateName(fileName);

  if (!(await entryExists(path.join(dirPath, fileName)))) {
    return fileName;
  }

  const ext = path.win32.extname(fileName);
  const base = ext ? fileName.slice(0, -ext.length) : fileName;

  for (let i = 1; ; i += 1) {
    const candidate = `${base} (${i})${ext}`;
    if (!(await entryExists(path.join(dirPath, candidate)))) {
      return candidate;
    }
  }
}
