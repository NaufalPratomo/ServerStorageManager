import fs from 'node:fs/promises';
import path from 'node:path';

import {
  PathError,
  classifyPath,
  normalizeWinPath,
} from './paths.js';

export function getClientIp(req) {
  const raw = req?.ip || req?.socket?.remoteAddress || '';
  return String(raw).replace(/^::ffff:/i, '').trim();
}

export function isSystemConfirmed(value) {
  return value === true || value === 1 || value === '1' || value === 'true';
}

export function clampInt(value, fallback, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  const intVal = Math.floor(num);
  if (intVal < min) return min;
  if (intVal > max) return max;
  return intVal;
}

export function mapFsError(err) {
  if (err?.requiresConfirm) {
    return {
      status: err.status || 409,
      body: {
        error: err.message || 'Tindakan pada folder sistem memerlukan konfirmasi ganda.',
        requiresConfirm: true,
        reason: err.reason || 'system',
        path: err.path || '',
      },
    };
  }

  if (err instanceof PathError || (err?.name === 'PathError' && Number.isInteger(err.status))) {
    return {
      status: err.status,
      body: { error: err.message },
    };
  }

  switch (err?.code) {
    case 'EPERM':
    case 'EACCES':
      return { status: 403, body: { error: 'Akses ditolak oleh izin Windows.' } };
    case 'EBUSY':
      return { status: 423, body: { error: 'File sedang digunakan oleh program lain.' } };
    case 'ENOSPC':
      return { status: 507, body: { error: 'Ruang disk tidak mencukupi.' } };
    case 'ENOENT':
      return { status: 404, body: { error: 'File atau folder tidak ditemukan.' } };
    case 'ENOTDIR':
      return { status: 400, body: { error: 'Lokasi yang dituju bukan berupa folder.' } };
    case 'EISDIR':
      return { status: 400, body: { error: 'Lokasi yang dituju berupa folder, bukan file.' } };
    case 'EEXIST':
      return { status: 409, body: { error: 'File atau folder dengan nama tersebut sudah ada.' } };
    case 'EROFS':
      return { status: 403, body: { error: 'Drive bersifat hanya-baca (read-only).' } };
    case 'EXDEV':
      return { status: 500, body: { error: 'Gagal memindahkan file antar drive.' } };
    default:
      return {
        status: 500,
        body: { error: err?.message || 'Terjadi kesalahan pada server.' },
      };
  }
}

export function sendError(res, err) {
  if (!res || res.headersSent || res.writableEnded) {
    return;
  }
  const { status, body } = mapFsError(err);
  res.status(status).json(body);
}

export function createSystemConfirmError(targetPath) {
  const err = new PathError(
    `Lokasi "${targetPath}" termasuk path sistem Windows. Konfirmasi ulang untuk melanjutkan.`,
    409,
  );
  err.requiresConfirm = true;
  err.reason = 'system';
  err.path = targetPath;
  return err;
}

export function buildContentDisposition(type, filename) {
  const raw = String(filename || 'download');
  const safeAscii = raw.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(raw).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${type}; filename="${safeAscii}"; filename*=UTF-8''${encoded}`;
}

export function parseByteRange(rangeHeader, totalSize) {
  if (!rangeHeader || typeof rangeHeader !== 'string') {
    return null;
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) {
    return { invalid: true };
  }
  if (totalSize === 0) {
    return { invalid: true };
  }

  const [, startStr, endStr] = match;
  if (startStr === '' && endStr === '') {
    return { invalid: true };
  }

  let start;
  let end;
  if (startStr === '') {
    const suffix = Number(endStr);
    if (!Number.isInteger(suffix) || suffix <= 0) {
      return { invalid: true };
    }
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  } else {
    start = Number(startStr);
    end = endStr === '' ? totalSize - 1 : Number(endStr);
    if (!Number.isInteger(start) || !Number.isInteger(end)) {
      return { invalid: true };
    }
    if (start >= totalSize || start > end) {
      return { invalid: true };
    }
    end = Math.min(end, totalSize - 1);
  }

  return { invalid: false, start, end };
}

export function containsAppRoot(candidatePath, appRoot) {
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

export function isSameOrChildPath(targetPath, basePath) {
  if (!targetPath || !basePath) {
    return false;
  }
  let normalizedTarget;
  let normalizedBase;
  try {
    normalizedTarget = normalizeWinPath(targetPath).toLowerCase();
    normalizedBase = normalizeWinPath(basePath).toLowerCase();
  } catch {
    return false;
  }
  if (normalizedTarget === normalizedBase) {
    return true;
  }
  const prefix = normalizedBase.endsWith('\\') ? normalizedBase : `${normalizedBase}\\`;
  return normalizedTarget.startsWith(prefix);
}

export function classifyRealpathSafe(realPath, classifyOpts) {
  if (!realPath) {
    return null;
  }
  try {
    return classifyPath(realPath, classifyOpts);
  } catch {
    return null;
  }
}

export async function resolveRealpathBestEffort(targetPath) {
  if (!targetPath) {
    return null;
  }
  try {
    return await fs.realpath(targetPath);
  } catch {
    return null;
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

export async function findDeepestExistingAncestor(targetPath) {
  let current = path.win32.normalize(targetPath);
  while (true) {
    try {
      if (await pathExists(current)) {
        return current;
      }
    } catch {
      return null;
    }
    const parent = path.win32.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

export async function safeUnlink(filePath) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await fs.unlink(filePath);
      return;
    } catch (err) {
      if (!err || err.code === 'ENOENT') {
        return;
      }
      if (attempt < 2 && (err.code === 'EBUSY' || err.code === 'EPERM')) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        continue;
      }
      return;
    }
  }
}

/**
 * Validates a target path for mutating operations, checking both lexical and realpath
 * resolution against protected appRoot, ancestor-of-appRoot, trash internal, read-only drives,
 * and system path confirmation.
 */
export async function guardMutationPath(rawPath, opts = {}) {
  const {
    appRoot,
    systemDrive,
    driveService,
    confirmSystem = false,
    allowDriveRoot = false,
    blockAppAncestor = false,
    checkReadOnly = true,
  } = opts;

  const classifyOpts = { appRoot, systemDrive };
  const info = classifyPath(rawPath, classifyOpts);

  if (info.isProtected) {
    throw new PathError('Tidak dapat memodifikasi folder aplikasi yang dilindungi.', 403);
  }
  if (info.isTrashInternal) {
    throw new PathError('Tidak dapat memodifikasi folder Sampah internal secara langsung.', 403);
  }
  if (blockAppAncestor && containsAppRoot(info.normalized, appRoot)) {
    throw new PathError('Tidak dapat memodifikasi folder yang berisi folder aplikasi.', 403);
  }
  if (!allowDriveRoot && info.isDriveRoot) {
    throw new PathError('Tidak dapat memodifikasi root drive.', 400);
  }

  let isSystem = info.isSystem;
  const realAppRoot = await resolveRealpathBestEffort(appRoot);
  if (blockAppAncestor && realAppRoot && containsAppRoot(info.normalized, realAppRoot)) {
    throw new PathError('Tidak dapat memodifikasi folder yang berisi folder aplikasi.', 403);
  }

  const directReal = await resolveRealpathBestEffort(info.normalized);
  const existingPath = directReal
    ? info.normalized
    : await findDeepestExistingAncestor(info.normalized);
  const resolved = directReal || (existingPath ? await resolveRealpathBestEffort(existingPath) : null);

  if (existingPath && resolved) {
    const isExactTarget = existingPath.toLowerCase() === info.normalized.toLowerCase();
    const relSuffix = isExactTarget ? '' : path.win32.relative(existingPath, info.normalized);
    const candidateReal = relSuffix ? path.win32.join(resolved, relSuffix) : resolved;

    if (realAppRoot && isSameOrChildPath(candidateReal, realAppRoot)) {
      throw new PathError('Tidak dapat memodifikasi folder aplikasi yang dilindungi.', 403);
    }

    const candidateInfo = classifyRealpathSafe(candidateReal, classifyOpts);
    const existingRealInfo = isExactTarget
      ? candidateInfo
      : classifyRealpathSafe(resolved, classifyOpts);

    if (candidateInfo?.isProtected || existingRealInfo?.isProtected) {
      throw new PathError('Tidak dapat memodifikasi folder aplikasi yang dilindungi.', 403);
    }
    if (candidateInfo?.isTrashInternal || existingRealInfo?.isTrashInternal) {
      throw new PathError('Tidak dapat memodifikasi folder Sampah internal secara langsung.', 403);
    }
    if (
      blockAppAncestor &&
      (containsAppRoot(candidateReal, appRoot) ||
        (realAppRoot && containsAppRoot(candidateReal, realAppRoot)))
    ) {
      throw new PathError('Tidak dapat memodifikasi folder yang berisi folder aplikasi.', 403);
    }
    if (isExactTarget && !allowDriveRoot && candidateInfo?.isDriveRoot) {
      throw new PathError('Tidak dapat memodifikasi root drive.', 400);
    }
    if (
      candidateInfo?.isSystem ||
      (!isExactTarget && existingRealInfo && !existingRealInfo.isDriveRoot && existingRealInfo.isSystem)
    ) {
      isSystem = true;
    }
  }

  if (checkReadOnly && driveService) {
    const driveInfo = await driveService.getDriveInfo(info.normalized);
    if (driveInfo?.readOnly) {
      throw new PathError('Drive bersifat hanya-baca (read-only).', 403);
    }
  }

  if (isSystem && !confirmSystem) {
    throw createSystemConfirmError(info.normalized);
  }

  return {
    ...info,
    isSystem,
  };
}
