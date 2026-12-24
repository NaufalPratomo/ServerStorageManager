import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  PathError,
  TRASH_DIR_NAME,
  classifyPath,
  ensureDir,
  getDriveRoot,
  normalizeWinPath,
  resolveUniqueName,
} from './paths.js';

const execFileAsync = promisify(execFile);

const SKIP_FS_CODES = new Set(['EPERM', 'EACCES', 'ENOENT', 'EBUSY', 'EINVAL', 'UNKNOWN']);

function shouldSkipFsError(err) {
  return Boolean(err && SKIP_FS_CODES.has(err.code));
}

async function hideTrashDirOnWindows(dirPath) {
  if (process.platform !== 'win32') {
    return;
  }
  try {
    await execFileAsync('attrib', ['+h', dirPath], {
      windowsHide: true,
      timeout: 3000,
    });
  } catch {
    // Best-effort; hiding attribute is non-fatal.
  }
}

async function pathExists(targetPath) {
  try {
    await fs.lstat(targetPath);
    return true;
  } catch (err) {
    if (err?.code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}

async function moveEntry(src, dest) {
  try {
    await fs.rename(src, dest);
    return;
  } catch (err) {
    if (err?.code !== 'EXDEV') {
      throw err;
    }
  }

  try {
    await fs.cp(src, dest, {
      recursive: true,
      preserveTimestamps: true,
      errorOnExist: true,
      force: false,
      verbatimSymlinks: true,
    });
  } catch (err) {
    if (err?.code !== 'ERR_FS_CP_EEXIST') {
      await fs.rm(dest, { recursive: true, force: true }).catch(() => {});
    }
    throw err;
  }

  await fs.rm(src, { recursive: true, force: true });
}

function containsAppRoot(candidatePath, appRoot) {
  if (!appRoot) {
    return false;
  }
  let normalizedCandidate;
  let normalizedApp;
  try {
    normalizedCandidate = normalizeWinPath(candidatePath).toLowerCase();
    normalizedApp = normalizeWinPath(appRoot).toLowerCase();
  } catch {
    return false;
  }
  if (normalizedCandidate === normalizedApp) {
    return true;
  }
  const prefix = normalizedCandidate.endsWith('\\')
    ? normalizedCandidate
    : `${normalizedCandidate}\\`;
  return normalizedApp.startsWith(prefix);
}

async function resolveRealpathBestEffort(targetPath) {
  if (!targetPath) {
    return null;
  }
  try {
    return await fs.realpath(targetPath);
  } catch {
    return null;
  }
}

async function findDeepestExistingAncestor(dirPath) {
  let current = path.win32.normalize(dirPath);
  while (true) {
    if (await pathExists(current)) {
      return current;
    }
    const parent = path.win32.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

async function checkRealpathSafe(
  targetPath,
  classifyOpts,
  { allowDriveRoot = false, blockAppAncestor = false, realAppRoot = null } = {},
) {
  const resolved = await resolveRealpathBestEffort(targetPath);
  if (!resolved) {
    return;
  }

  let check;
  try {
    check = classifyPath(resolved, classifyOpts);
  } catch {
    return;
  }

  if (check.isProtected) {
    throw new PathError('Tidak dapat mengakses folder aplikasi yang dilindungi.', 403);
  }
  if (
    blockAppAncestor &&
    (containsAppRoot(resolved, classifyOpts.appRoot) ||
      (realAppRoot && containsAppRoot(resolved, realAppRoot)))
  ) {
    throw new PathError('Tidak dapat memindahkan folder yang berisi folder aplikasi ke Sampah.', 403);
  }
  if (!allowDriveRoot && check.isDriveRoot) {
    throw new PathError('Tidak dapat memindahkan root drive ke Sampah.', 400);
  }
}

/**
 * Computes file size or recursive directory size, gracefully skipping
 * unreadable/missing/locked entries and not following symlinks or junctions.
 * @param {string} targetPath
 * @returns {Promise<number>}
 */
export async function computeSize(targetPath) {
  let rootStat;
  try {
    rootStat = await fs.lstat(targetPath);
  } catch (err) {
    if (shouldSkipFsError(err)) {
      return 0;
    }
    throw err;
  }

  if (rootStat.isSymbolicLink()) {
    return 0;
  }
  if (!rootStat.isDirectory()) {
    return rootStat.isFile() ? rootStat.size : 0;
  }

  let total = 0;
  const stack = [targetPath];

  while (stack.length > 0) {
    const dir = stack.pop();
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (err) {
      if (shouldSkipFsError(err)) {
        continue;
      }
      throw err;
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        continue;
      }
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile()) {
        try {
          const st = await fs.lstat(fullPath);
          if (st.isFile()) {
            total += st.size;
          }
        } catch (err) {
          if (!shouldSkipFsError(err)) {
            throw err;
          }
        }
      }
    }
  }

  return total;
}

/**
 * Moves a file or directory into the per-drive `.ssm-trash` folder and records metadata in SQLite.
 * @param {string} targetPath
 * @param {{ db: object, appRoot?: string, trashRootOverride?: string, systemDrive?: string }} opts
 */
export async function moveToTrash(targetPath, opts) {
  const classifyOpts = {
    appRoot: opts.appRoot,
    systemDrive: opts.systemDrive,
  };
  const info = classifyPath(targetPath, classifyOpts);

  if (info.isProtected) {
    throw new PathError('Tidak dapat memindahkan folder aplikasi yang dilindungi ke Sampah.', 403);
  }
  if (info.isDriveRoot) {
    throw new PathError('Tidak dapat memindahkan root drive ke Sampah.', 400);
  }
  if (containsAppRoot(info.normalized, opts.appRoot)) {
    throw new PathError('Tidak dapat memindahkan folder yang berisi folder aplikasi ke Sampah.', 403);
  }
  if (info.isTrashInternal) {
    throw new PathError('Tidak dapat memindahkan folder Sampah ke dalam Sampah.', 400);
  }

  const realAppRoot = await resolveRealpathBestEffort(opts.appRoot);
  await checkRealpathSafe(info.normalized, classifyOpts, {
    blockAppAncestor: true,
    realAppRoot,
  });

  const stats = await fs.lstat(info.normalized);
  const isDir = stats.isDirectory();
  const drive = getDriveRoot(info.normalized);
  const trashRoot = opts.trashRootOverride
    ? path.resolve(opts.trashRootOverride)
    : path.join(drive, TRASH_DIR_NAME);

  const existed = await pathExists(trashRoot);
  try {
    await fs.mkdir(trashRoot, { recursive: true });
  } catch (err) {
    if (err?.code === 'EROFS' || err?.code === 'EACCES' || err?.code === 'EPERM') {
      throw new PathError(
        `Tidak dapat membuat folder Sampah (${trashRoot}) karena drive hanya-baca atau izin ditolak. Gunakan hapus permanen.`,
        403,
      );
    }
    throw err;
  }

  if (!existed && path.basename(trashRoot).toLowerCase() === TRASH_DIR_NAME.toLowerCase()) {
    await hideTrashDirOnWindows(trashRoot);
  }

  const id = crypto.randomUUID();
  const trashPath = path.join(trashRoot, id);
  await moveEntry(info.normalized, trashPath);

  try {
    const size = stats.isSymbolicLink() ? 0 : isDir ? await computeSize(trashPath) : stats.size;
    const name = path.win32.basename(info.normalized);

    return opts.db.addTrashItem({
      id,
      originalPath: info.normalized,
      trashPath,
      name,
      isDir,
      size,
      drive,
      deletedAt: new Date().toISOString(),
    });
  } catch (err) {
    await moveEntry(trashPath, info.normalized).catch(() => {});
    throw err;
  }
}

/**
 * Restores a trashed item to its original path (creating missing parents and auto-renaming on collision).
 * @param {string} id
 * @param {{ db: object, appRoot?: string, systemDrive?: string }} opts
 * @returns {Promise<{ restoredPath: string, renamed: boolean }>}
 */
export async function restoreFromTrash(id, opts) {
  const item = opts.db.getTrashItem(id);
  if (!item) {
    throw new PathError('Item tidak ditemukan di Sampah.', 404);
  }

  const classifyOpts = {
    appRoot: opts.appRoot,
    systemDrive: opts.systemDrive,
  };
  const origInfo = classifyPath(item.originalPath, classifyOpts);
  if (origInfo.isProtected) {
    throw new PathError('Tidak dapat memulihkan item ke dalam folder aplikasi yang dilindungi.', 403);
  }
  if (origInfo.isDriveRoot) {
    throw new PathError('Lokasi asal tidak valid untuk dipulihkan.', 400);
  }

  try {
    await fs.lstat(item.trashPath);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      throw new PathError('File fisik di Sampah sudah tidak ditemukan.', 404);
    }
    throw err;
  }

  const parentDir = path.win32.dirname(origInfo.normalized);
  const existingAncestor = await findDeepestExistingAncestor(parentDir);
  if (existingAncestor) {
    await checkRealpathSafe(existingAncestor, classifyOpts, { allowDriveRoot: true });
  }
  await ensureDir(parentDir);
  await checkRealpathSafe(parentDir, classifyOpts, { allowDriveRoot: true });

  const desiredName = path.win32.basename(origInfo.normalized) || item.name;
  const uniqueName = await resolveUniqueName(parentDir, desiredName);
  const renamed = uniqueName.toLowerCase() !== desiredName.toLowerCase();
  const restoredPath = path.win32.join(parentDir, uniqueName);

  await moveEntry(item.trashPath, restoredPath);
  opts.db.deleteTrashItem(id);

  return { restoredPath, renamed };
}

/**
 * Permanently deletes a single trashed item from disk and removes its DB record.
 * @param {string} id
 * @param {{ db: object }} opts
 */
export async function deleteTrashPermanently(id, opts) {
  const item = opts.db.getTrashItem(id);
  if (!item) {
    throw new PathError('Item tidak ditemukan di Sampah.', 404);
  }

  await fs.rm(item.trashPath, { recursive: true, force: true });
  opts.db.deleteTrashItem(id);
}

/**
 * Empties all trash items, returning count of deleted entries and any partial errors.
 * @param {{ db: object }} opts
 * @returns {Promise<{ deleted: number, errors: Array<{ id: string, message: string }> }>}
 */
export async function emptyTrash(opts) {
  const items = opts.db.listTrashItems();
  let deleted = 0;
  const errors = [];

  for (const item of items) {
    try {
      await deleteTrashPermanently(item.id, opts);
      deleted += 1;
    } catch (err) {
      errors.push({
        id: item.id,
        message: err?.message || String(err),
      });
    }
  }

  return { deleted, errors };
}
