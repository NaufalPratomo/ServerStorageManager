import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ZipArchive } from 'archiver';
import busboy from 'busboy';
import { Router } from 'express';

import {
  buildContentDisposition,
  classifyRealpathSafe,
  getClientIp,
  guardMutationPath,
  isSystemConfirmed,
  parseByteRange,
  resolveRealpathBestEffort,
  safeUnlink,
  sendError,
} from '../http.js';
import { copyPathMerge, movePathMerge } from '../jobs.js';
import {
  PathError,
  TRASH_DIR_NAME,
  classifyPath,
  ensureDir,
  getDriveRoot,
  normalizeWinPath,
  resolveUniqueName,
  validateName,
} from '../paths.js';
import { moveToTrash } from '../trash.js';

const VALID_CONFLICTS = new Set(['rename', 'overwrite', 'skip']);
const SKIP_FS_CODES = new Set(['EPERM', 'EACCES', 'ENOENT', 'EBUSY', 'EINVAL', 'UNKNOWN']);
const TRASH_DIR_LOWER = TRASH_DIR_NAME.toLowerCase();

const IMAGE_MIME = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.bmp', 'image/bmp'],
  ['.ico', 'image/x-icon'],
  ['.avif', 'image/avif'],
]);

const VIDEO_MIME = new Map([
  ['.mp4', 'video/mp4'],
  ['.m4v', 'video/mp4'],
  ['.webm', 'video/webm'],
  ['.ogv', 'video/ogg'],
  ['.mov', 'video/quicktime'],
]);

const AUDIO_MIME = new Map([
  ['.mp3', 'audio/mpeg'],
  ['.wav', 'audio/wav'],
  ['.ogg', 'audio/ogg'],
  ['.m4a', 'audio/mp4'],
  ['.flac', 'audio/flac'],
  ['.aac', 'audio/aac'],
  ['.opus', 'audio/opus'],
]);

const TEXT_EXTENSIONS = new Set([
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

function isInternalArtifact(name) {
  const lower = name.toLowerCase();
  return (
    lower === TRASH_DIR_LOWER ||
    lower.startsWith('.ssm-part-') ||
    lower.startsWith('.ssm-tmp-')
  );
}

function isSameOrDescendant(targetPath, basePath) {
  const targetLower = targetPath.toLowerCase();
  const baseLower = basePath.toLowerCase();
  if (baseLower.endsWith('\\')) {
    return targetLower === baseLower || targetLower.startsWith(baseLower);
  }
  return targetLower === baseLower || targetLower.startsWith(`${baseLower}\\`);
}

function validateConflict(value) {
  const conflict = typeof value === 'string' && value.trim() ? value.trim() : 'rename';
  if (!VALID_CONFLICTS.has(conflict)) {
    throw new PathError(`Kebijakan konflik tidak valid: "${conflict}".`, 400);
  }
  return conflict;
}

function validatePathsArray(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new PathError('Daftar path tidak boleh kosong.', 400);
  }
  return value;
}

function parseRelativeUploadPath(rawRelative, fallbackFilename) {
  const source =
    typeof rawRelative === 'string' && rawRelative.trim()
      ? rawRelative.trim()
      : fallbackFilename;

  if (typeof source !== 'string' || !source) {
    throw new PathError('Nama file upload tidak valid.', 400);
  }
  if (source.includes('\0')) {
    throw new PathError('Path upload mengandung karakter null yang tidak diizinkan.', 400);
  }
  if (/^[\\/]/.test(source) || /^[A-Za-z]:/.test(source)) {
    throw new PathError('Path relatif upload tidak boleh absolut.', 400);
  }

  const segments = source.split(/[\\/]/);
  if (segments.some((seg) => seg === '')) {
    throw new PathError('Path relatif upload tidak valid.', 400);
  }
  for (const seg of segments) {
    validateName(seg);
  }
  return segments;
}

function getParentPath(normalized) {
  if (normalized.length <= 3) {
    return null;
  }
  const parent = path.win32.dirname(normalized);
  return parent && parent !== normalized ? parent : null;
}

function streamFileWithRange(req, res, filePath, stat, { contentType, disposition, extraHeaders = {} }) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Accept-Ranges', 'bytes');
  if (contentType) {
    res.setHeader('Content-Type', contentType);
  }
  if (disposition) {
    res.setHeader('Content-Disposition', disposition);
  }
  for (const [key, val] of Object.entries(extraHeaders)) {
    res.setHeader(key, val);
  }

  const totalSize = stat.size;
  const parsedRange = parseByteRange(req.headers.range, totalSize);

  if (parsedRange?.invalid) {
    res.status(416);
    res.setHeader('Content-Range', `bytes */${totalSize}`);
    res.end();
    return;
  }

  let streamOpts;
  if (parsedRange) {
    const { start, end } = parsedRange;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(end - start + 1));
    streamOpts = { start, end };
  } else {
    res.status(200);
    res.setHeader('Content-Length', String(totalSize));
  }

  const rs = fsSync.createReadStream(filePath, streamOpts);
  const cleanup = () => {
    if (!rs.destroyed) {
      rs.destroy();
    }
  };
  res.on('close', () => {
    if (!res.writableEnded) {
      cleanup();
    }
  });
  rs.on('error', (err) => {
    cleanup();
    if (!res.headersSent) {
      sendError(res, err);
    } else if (!res.writableEnded) {
      res.destroy(err);
    }
  });
  rs.pipe(res);
}

async function addDirectoryToZip(archive, dirPath, archivePrefix) {
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch (err) {
    if (SKIP_FS_CODES.has(err?.code)) {
      return;
    }
    throw err;
  }

  if (entries.length === 0) {
    archive.append(Buffer.alloc(0), { name: `${archivePrefix}/` });
    return;
  }

  for (const entry of entries) {
    if (entry.isSymbolicLink() || isInternalArtifact(entry.name)) {
      continue;
    }
    const fullPath = path.win32.join(dirPath, entry.name);
    const entryArchiveName = `${archivePrefix}/${entry.name}`;
    let st;
    try {
      st = await fs.lstat(fullPath);
    } catch (err) {
      if (SKIP_FS_CODES.has(err?.code)) {
        continue;
      }
      throw err;
    }
    if (st.isSymbolicLink()) {
      continue;
    }
    if (st.isDirectory()) {
      await addDirectoryToZip(archive, fullPath, entryArchiveName);
    } else if (st.isFile()) {
      archive.file(fullPath, { name: entryArchiveName });
    }
  }
}

function getUniqueArchiveName(usedNames, baseName) {
  const lower = baseName.toLowerCase();
  if (!usedNames.has(lower)) {
    usedNames.add(lower);
    return baseName;
  }
  const ext = path.win32.extname(baseName);
  const stem = ext ? baseName.slice(0, -ext.length) : baseName;
  for (let i = 1; ; i += 1) {
    const candidate = `${stem} (${i})${ext}`;
    const candidateLower = candidate.toLowerCase();
    if (!usedNames.has(candidateLower)) {
      usedNames.add(candidateLower);
      return candidate;
    }
  }
}

function sortItems(items, sortKey, sortDir) {
  const multiplier = sortDir === 'desc' ? -1 : 1;
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

  return items.sort((a, b) => {
    if (a.isDir !== b.isDir) {
      return a.isDir ? -1 : 1;
    }
    let cmp = 0;
    switch (sortKey) {
      case 'size':
        cmp = a.size - b.size;
        break;
      case 'mtime':
        cmp = a.mtime.localeCompare(b.mtime);
        break;
      case 'type':
        cmp = collator.compare(a.ext, b.ext);
        break;
      case 'name':
      default:
        cmp = collator.compare(a.name, b.name);
        break;
    }
    if (cmp === 0) {
      cmp = collator.compare(a.name, b.name);
    }
    return cmp * multiplier;
  });
}

async function entryExists(targetPath) {
  try {
    return await fs.lstat(targetPath);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export function createFilesRouter({
  config,
  db,
  jobs,
  driveService,
  trashRootOverride,
  systemDrive,
}) {
  const router = Router();
  const classifyOpts = { appRoot: config.appRoot, systemDrive };

  function guardOpts(extra = {}) {
    return {
      appRoot: config.appRoot,
      systemDrive,
      driveService,
      ...extra,
    };
  }

  // GET /api/files?path=<p>&sort=<name|size|mtime|type>&dir=<asc|desc>&showHidden=<0|1>
  router.get('/', async (req, res) => {
    try {
      const rawPath = typeof req.query.path === 'string' ? req.query.path : '';
      const info = classifyPath(rawPath, classifyOpts);
      const sortKey = typeof req.query.sort === 'string' ? req.query.sort.toLowerCase() : 'name';
      const sortDir = req.query.dir === 'desc' ? 'desc' : 'asc';
      const showHidden = req.query.showHidden === '1' || req.query.showHidden === 'true';

      const dirStat = await fs.lstat(info.normalized);
      if (!dirStat.isDirectory()) {
        throw new PathError('Path yang diminta bukan berupa folder.', 400);
      }

      const realDir = await resolveRealpathBestEffort(info.normalized);
      const realInfo = classifyRealpathSafe(realDir, classifyOpts);
      const driveInfo = driveService ? await driveService.getDriveInfo(info.normalized) : null;

      const entries = await fs.readdir(info.normalized, { withFileTypes: true });
      const items = [];
      let skipped = 0;

      for (const entry of entries) {
        const name = entry.name;
        if (isInternalArtifact(name)) {
          continue;
        }
        if (!showHidden && name.startsWith('.')) {
          continue;
        }
        const fullPath = path.win32.join(info.normalized, name);
        let st;
        try {
          st = await fs.lstat(fullPath);
        } catch (err) {
          if (SKIP_FS_CODES.has(err?.code)) {
            skipped += 1;
            continue;
          }
          throw err;
        }

        const isSymlink = st.isSymbolicLink();
        const isDir = !isSymlink && st.isDirectory();
        const itemCls = classifyPath(fullPath, classifyOpts);

        items.push({
          path: fullPath,
          name,
          isDir,
          isSymlink,
          size: isDir ? 0 : st.size,
          mtime: st.mtime.toISOString(),
          ext: isDir ? '' : path.win32.extname(name).toLowerCase(),
          isSystem: itemCls.isSystem,
          isProtected: itemCls.isProtected || Boolean(realInfo?.isProtected),
          isFavorite: db.isFavorite(fullPath),
        });
      }

      sortItems(items, sortKey, sortDir);

      res.json({
        path: info.normalized,
        parentPath: getParentPath(info.normalized),
        isDriveRoot: info.isDriveRoot,
        isSystem: info.isSystem || Boolean(realInfo?.isSystem),
        isProtected: info.isProtected || Boolean(realInfo?.isProtected),
        isReadOnly: Boolean(driveInfo?.readOnly),
        items,
        skipped,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // GET /api/files/info?path=<p>
  router.get('/info', async (req, res) => {
    try {
      const rawPath = typeof req.query.path === 'string' ? req.query.path : '';
      const info = classifyPath(rawPath, classifyOpts);
      const st = await fs.lstat(info.normalized);
      const isSymlink = st.isSymbolicLink();
      const isDir = !isSymlink && st.isDirectory();
      const realPath = await resolveRealpathBestEffort(info.normalized);
      const realInfo = classifyRealpathSafe(realPath, classifyOpts);

      let childCount = null;
      if (isDir) {
        try {
          const children = await fs.readdir(info.normalized);
          childCount = children.filter((name) => !isInternalArtifact(name)).length;
        } catch {
          childCount = null;
        }
      }

      const name = info.isDriveRoot ? info.normalized : path.win32.basename(info.normalized);

      res.json({
        path: info.normalized,
        name,
        parentPath: getParentPath(info.normalized),
        isDir,
        isSymlink,
        size: isDir ? 0 : st.size,
        mtime: st.mtime.toISOString(),
        birthtime: st.birthtime.toISOString(),
        ext: isDir ? '' : path.win32.extname(name).toLowerCase(),
        isSystem: info.isSystem || Boolean(realInfo?.isSystem),
        isProtected: info.isProtected || Boolean(realInfo?.isProtected),
        isFavorite: db.isFavorite(info.normalized),
        childCount,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // POST /api/files/folder -> { parentPath, name, confirmSystem? }
  router.post('/folder', async (req, res) => {
    try {
      const confirmSystem = isSystemConfirmed(req.body?.confirmSystem);
      const name = validateName(req.body?.name);
      const parent = await guardMutationPath(
        req.body?.parentPath,
        guardOpts({ confirmSystem, allowDriveRoot: true }),
      );

      const newPath = path.win32.join(parent.normalized, name);
      await guardMutationPath(newPath, guardOpts({ confirmSystem, allowDriveRoot: false }));

      await fs.mkdir(newPath, { recursive: false });
      db.logActivity({
        action: 'mkdir',
        path: newPath,
        detail: `Buat folder "${name}"`,
        clientIp: getClientIp(req),
      });
      db.touchRecent({
        path: newPath,
        name,
        isDir: true,
        lastAction: 'mkdir',
      });

      res.status(201).json({ path: newPath, name, isDir: true });
    } catch (err) {
      sendError(res, err);
    }
  });

  // POST /api/files/upload?targetPath=<p>&conflict=<rename|overwrite|skip>&confirmSystem=<0|1>
  router.post('/upload', async (req, res) => {
    let targetInfo;
    let conflict;
    const confirmSystem = isSystemConfirmed(req.query.confirmSystem);

    try {
      conflict = validateConflict(req.query.conflict);
      const rawTarget = typeof req.query.targetPath === 'string' ? req.query.targetPath : '';
      targetInfo = await guardMutationPath(
        rawTarget,
        guardOpts({ confirmSystem, allowDriveRoot: true }),
      );
      const st = await fs.lstat(targetInfo.normalized);
      if (!st.isDirectory()) {
        throw new PathError('Lokasi tujuan upload bukan berupa folder.', 400);
      }
    } catch (err) {
      sendError(res, err);
      return;
    }

    const activeTempFiles = new Set();
    const activeWriteStreams = new Set();
    const relativePathQueue = [];
    const uploaded = [];
    const skipped = [];
    const errors = [];
    const writeTasks = [];
    let aborted = false;
    let responseSent = false;

    const cleanupTempFiles = async () => {
      aborted = true;
      for (const ws of activeWriteStreams) {
        if (!ws.destroyed) {
          ws.destroy();
        }
      }
      const files = Array.from(activeTempFiles);
      activeTempFiles.clear();
      await Promise.all(files.map((fp) => safeUnlink(fp)));
    };

    const onAborted = () => {
      void cleanupTempFiles();
    };
    const onResClose = () => {
      if (!res.writableEnded) {
        void cleanupTempFiles();
      }
    };

    req.on('aborted', onAborted);
    res.on('close', onResClose);

    let bb;
    try {
      bb = busboy({ headers: req.headers, defParamCharset: 'utf8' });
    } catch (err) {
      req.off('aborted', onAborted);
      res.off('close', onResClose);
      sendError(res, new PathError(`Header multipart tidak valid: ${err.message}`, 400));
      return;
    }

    const sendFinalResponse = async () => {
      if (responseSent) {
        return;
      }
      responseSent = true;
      await Promise.allSettled(writeTasks);
      req.off('aborted', onAborted);
      res.off('close', onResClose);

      if (aborted || res.destroyed || res.writableEnded) {
        await cleanupTempFiles();
        return;
      }

      if (uploaded.length > 0) {
        db.logActivity({
          action: 'upload',
          path: targetInfo.normalized,
          detail: `${uploaded.length} file diunggah, ${skipped.length} dilewati, ${errors.length} gagal`,
          clientIp: getClientIp(req),
        });
      }

      res.json({ uploaded, skipped, errors });
    };

    bb.on('field', (fieldName, value) => {
      if (fieldName === 'relativePath') {
        relativePathQueue.push(value);
      }
    });

    bb.on('file', (_fieldName, fileStream, info) => {
      const relRaw = relativePathQueue.length > 0 ? relativePathQueue.shift() : undefined;

      if (aborted) {
        fileStream.resume();
        return;
      }

      let segments;
      try {
        segments = parseRelativeUploadPath(relRaw, info.filename);
      } catch (err) {
        errors.push({
          name: relRaw || info.filename || 'unknown',
          error: err.message,
        });
        fileStream.resume();
        return;
      }

      const task = (async () => {
        const destSubDir =
          segments.length > 1
            ? path.win32.join(targetInfo.normalized, ...segments.slice(0, -1))
            : targetInfo.normalized;
        const originalName = segments[segments.length - 1];
        const candidatePath = path.win32.join(destSubDir, originalName);

        try {
          await guardMutationPath(
            destSubDir,
            guardOpts({ confirmSystem, allowDriveRoot: true, checkReadOnly: false }),
          );
          await ensureDir(destSubDir);
          await guardMutationPath(
            destSubDir,
            guardOpts({ confirmSystem, allowDriveRoot: true, checkReadOnly: false }),
          );

          const existingStat = await entryExists(candidatePath);
          let finalName = originalName;
          let finalPath = candidatePath;

          if (existingStat) {
            if (conflict === 'skip') {
              skipped.push({ path: candidatePath, name: originalName, reason: 'exists' });
              fileStream.resume();
              return;
            }
            if (conflict === 'overwrite') {
              if (existingStat.isDirectory()) {
                errors.push({
                  name: segments.join('/'),
                  error: 'Tujuan sudah ada dan berupa folder.',
                });
                fileStream.resume();
                return;
              }
            } else {
              finalName = await resolveUniqueName(destSubDir, originalName);
              finalPath = path.win32.join(destSubDir, finalName);
            }
          }

          await guardMutationPath(
            finalPath,
            guardOpts({ confirmSystem, allowDriveRoot: false, checkReadOnly: false }),
          );

          if (aborted) {
            fileStream.resume();
            return;
          }

          const tempPath = path.win32.join(destSubDir, `.ssm-part-${crypto.randomUUID()}`);
          activeTempFiles.add(tempPath);
          const ws = fsSync.createWriteStream(tempPath, { flags: 'wx' });
          activeWriteStreams.add(ws);

          let bytesWritten = 0;
          fileStream.on('data', (chunk) => {
            bytesWritten += chunk.length;
          });

          try {
            await new Promise((resolve, reject) => {
              let settled = false;
              const fail = (err) => {
                if (settled) return;
                settled = true;
                ws.destroy();
                fileStream.resume();
                reject(err);
              };

              fileStream.on('error', fail);
              ws.on('error', fail);
              ws.on('close', () => {
                if (!settled) {
                  fail(new Error('Stream upload ditutup sebelum selesai.'));
                }
              });
              ws.on('finish', () => {
                if (settled) return;
                settled = true;
                resolve();
              });
              fileStream.pipe(ws);
            });

            if (aborted) {
              await safeUnlink(tempPath);
              return;
            }

            await fs.rename(tempPath, finalPath);
            activeTempFiles.delete(tempPath);
            uploaded.push({
              path: finalPath,
              name: finalName,
              relativePath: segments.join('/'),
              size: bytesWritten,
              renamed: finalName !== originalName,
            });
            db.touchRecent({
              path: finalPath,
              name: finalName,
              isDir: false,
              lastAction: 'upload',
            });
          } catch (err) {
            activeTempFiles.delete(tempPath);
            await safeUnlink(tempPath);
            throw err;
          } finally {
            activeWriteStreams.delete(ws);
          }
        } catch (err) {
          fileStream.resume();
          if (!aborted) {
            errors.push({
              name: segments.join('/'),
              error: err?.message || String(err),
            });
          }
        }
      })();

      writeTasks.push(task);
    });

    bb.on('error', async (err) => {
      await cleanupTempFiles();
      req.off('aborted', onAborted);
      res.off('close', onResClose);
      if (!responseSent && !res.headersSent) {
        responseSent = true;
        sendError(res, new PathError(`Upload gagal: ${err.message}`, 400));
      }
    });

    bb.on('finish', () => {
      void sendFinalResponse();
    });

    req.pipe(bb);
  });

  // GET /api/files/download?path=<p>
  router.get('/download', async (req, res) => {
    try {
      const rawPath = typeof req.query.path === 'string' ? req.query.path : '';
      const info = classifyPath(rawPath, classifyOpts);
      if (info.isTrashInternal) {
        throw new PathError('Tidak dapat mengunduh file Sampah internal.', 403);
      }
      const st = await fs.lstat(info.normalized);
      if (!st.isFile()) {
        throw new PathError('Hanya file yang dapat diunduh langsung.', 400);
      }

      const fileName = path.win32.basename(info.normalized);
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
      if (!rangeHeader || /^bytes=0-/i.test(rangeHeader)) {
        db.logActivity({
          action: 'download',
          path: info.normalized,
          detail: fileName,
          clientIp: getClientIp(req),
        });
        db.touchRecent({
          path: info.normalized,
          name: fileName,
          isDir: false,
          lastAction: 'download',
        });
      }
      streamFileWithRange(req, res, info.normalized, st, {
        contentType: 'application/octet-stream',
        disposition: buildContentDisposition('attachment', fileName),
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // POST /api/files/download-zip -> { paths: [...] }
  router.post('/download-zip', async (req, res) => {
    let items;
    try {
      const rawPaths = validatePathsArray(req.body?.paths);
      items = [];
      for (const rawPath of rawPaths) {
        const info = classifyPath(rawPath, classifyOpts);
        if (info.isTrashInternal) {
          throw new PathError('Tidak dapat mengunduh folder Sampah internal.', 403);
        }
        const st = await fs.lstat(info.normalized);
        items.push({
          normalized: info.normalized,
          isDir: st.isDirectory(),
          isFile: st.isFile(),
          name: info.isDriveRoot
            ? `Drive_${info.normalized[0]}`
            : path.win32.basename(info.normalized),
        });
      }
    } catch (err) {
      sendError(res, err);
      return;
    }

    const zipName = items.length === 1 ? `${items[0].name}.zip` : 'download.zip';
    db.logActivity({
      action: 'download_zip',
      path: items[0].normalized,
      detail: items.length === 1 ? items[0].name : `${items.length} item (${zipName})`,
      clientIp: getClientIp(req),
    });
    res.status(200);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', buildContentDisposition('attachment', zipName));
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const archive = new ZipArchive({ zlib: { level: 5 } });
    const onClose = () => {
      if (!res.writableEnded) {
        archive.abort();
      }
    };
    res.on('close', onClose);

    archive.on('warning', (err) => {
      if (!SKIP_FS_CODES.has(err?.code)) {
        archive.emit('error', err);
      }
    });
    archive.on('error', (err) => {
      if (!res.writableEnded) {
        res.destroy(err);
      }
    });

    archive.pipe(res);

    try {
      const usedNames = new Set();
      for (const item of items) {
        const entryName = getUniqueArchiveName(usedNames, item.name);
        if (item.isDir) {
          await addDirectoryToZip(archive, item.normalized, entryName);
        } else if (item.isFile) {
          archive.file(item.normalized, { name: entryName });
        }
      }
      await archive.finalize();
    } catch (err) {
      if (!res.writableEnded) {
        res.destroy(err);
      }
    } finally {
      res.off('close', onClose);
    }
  });

  // GET /api/files/preview?path=<p>
  router.get('/preview', async (req, res) => {
    try {
      const rawPath = typeof req.query.path === 'string' ? req.query.path : '';
      const info = classifyPath(rawPath, classifyOpts);
      const st = await fs.lstat(info.normalized);
      if (!st.isFile()) {
        throw new PathError('Hanya file yang dapat dipratinjau.', 400);
      }

      const fileName = path.win32.basename(info.normalized);
      const ext = path.win32.extname(fileName).toLowerCase();

      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (ext === '.svg') {
        streamFileWithRange(req, res, info.normalized, st, {
          contentType: 'image/svg+xml',
          disposition: buildContentDisposition('inline', fileName),
          extraHeaders: {
            'Content-Security-Policy': "default-src 'none'; sandbox",
          },
        });
        return;
      }

      if (IMAGE_MIME.has(ext)) {
        streamFileWithRange(req, res, info.normalized, st, {
          contentType: IMAGE_MIME.get(ext),
          disposition: buildContentDisposition('inline', fileName),
        });
        return;
      }

      if (VIDEO_MIME.has(ext)) {
        streamFileWithRange(req, res, info.normalized, st, {
          contentType: VIDEO_MIME.get(ext),
          disposition: buildContentDisposition('inline', fileName),
        });
        return;
      }

      if (AUDIO_MIME.has(ext)) {
        streamFileWithRange(req, res, info.normalized, st, {
          contentType: AUDIO_MIME.get(ext),
          disposition: buildContentDisposition('inline', fileName),
        });
        return;
      }

      if (ext === '.pdf') {
        streamFileWithRange(req, res, info.normalized, st, {
          contentType: 'application/pdf',
          disposition: buildContentDisposition('inline', fileName),
        });
        return;
      }

      const textKey = ext || fileName.toLowerCase();
      if (TEXT_EXTENSIONS.has(textKey)) {
        const maxBytes = config.maxTextPreviewBytes || 2 * 1024 * 1024;
        const truncated = st.size > maxBytes;
        const length = truncated ? maxBytes : st.size;

        res.status(200);
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Content-Disposition', buildContentDisposition('inline', fileName));
        res.setHeader('Content-Length', String(length));
        if (truncated) {
          res.setHeader('X-Preview-Truncated', '1');
          res.setHeader('X-Original-Size', String(st.size));
        }

        if (length === 0) {
          res.end();
          return;
        }

        const rs = fsSync.createReadStream(
          info.normalized,
          truncated ? { start: 0, end: maxBytes - 1 } : undefined,
        );
        res.on('close', () => {
          if (!res.writableEnded && !rs.destroyed) {
            rs.destroy();
          }
        });
        rs.on('error', (err) => {
          if (!res.headersSent) {
            sendError(res, err);
          } else if (!res.writableEnded) {
            res.destroy(err);
          }
        });
        rs.pipe(res);
        return;
      }

      res.status(415).json({
        error: 'Format file tidak mendukung pratinjau langsung. Silakan unduh file.',
        fallbackDownload: true,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // POST /api/files/rename -> { path, newName, confirmSystem? }
  router.post('/rename', async (req, res) => {
    try {
      const confirmSystem = isSystemConfirmed(req.body?.confirmSystem);
      const newName = validateName(req.body?.newName);
      const target = await guardMutationPath(
        req.body?.path,
        guardOpts({ confirmSystem, allowDriveRoot: false, blockAppAncestor: true }),
      );

      const parentDir = path.win32.dirname(target.normalized);
      const newPath = path.win32.join(parentDir, newName);
      await guardMutationPath(
        newPath,
        guardOpts({ confirmSystem, allowDriveRoot: false, blockAppAncestor: true }),
      );

      const st = await fs.lstat(target.normalized);
      const isCaseOnly = target.normalized.toLowerCase() === newPath.toLowerCase();
      if (!isCaseOnly && (await entryExists(newPath))) {
        throw new PathError('File atau folder dengan nama tersebut sudah ada.', 409);
      }

      await fs.rename(target.normalized, newPath);
      db.logActivity({
        action: 'rename',
        path: newPath,
        detail: `${path.win32.basename(target.normalized)} -> ${newName}`,
        clientIp: getClientIp(req),
      });
      db.touchRecent({
        path: newPath,
        name: newName,
        isDir: st.isDirectory(),
        lastAction: 'rename',
      });

      res.json({ path: newPath, oldPath: target.normalized, name: newName });
    } catch (err) {
      sendError(res, err);
    }
  });

  // POST /api/files/move -> { paths: [...], destinationDir, conflict?, confirmSystem?, async? }
  router.post('/move', async (req, res) => {
    try {
      const confirmSystem = isSystemConfirmed(req.body?.confirmSystem);
      const conflict = validateConflict(req.body?.conflict);
      const rawPaths = validatePathsArray(req.body?.paths);
      const dest = await guardMutationPath(
        req.body?.destinationDir,
        guardOpts({ confirmSystem, allowDriveRoot: true }),
      );

      const destStat = await fs.lstat(dest.normalized);
      if (!destStat.isDirectory()) {
        throw new PathError('Folder tujuan tidak valid.', 400);
      }

      const destDrive = getDriveRoot(dest.normalized).toUpperCase();
      const sources = [];
      let needsJob = Boolean(req.body?.async) || rawPaths.length > 1;

      for (const rawPath of rawPaths) {
        const src = await guardMutationPath(
          rawPath,
          guardOpts({ confirmSystem, allowDriveRoot: false, blockAppAncestor: true }),
        );
        const srcStat = await fs.lstat(src.normalized);
        if (srcStat.isSymbolicLink() || (!srcStat.isFile() && !srcStat.isDirectory())) {
          throw new PathError(
            'Tidak dapat memindahkan pintasan sistem (symlink/junction).',
            400,
          );
        }
        if (srcStat.isDirectory() && isSameOrDescendant(dest.normalized, src.normalized)) {
          throw new PathError('Tidak dapat memindahkan folder ke dalam dirinya sendiri.', 400);
        }
        if (srcStat.isDirectory() || getDriveRoot(src.normalized).toUpperCase() !== destDrive) {
          needsJob = true;
        }
        sources.push(src.normalized);
      }

      const clientIp = getClientIp(req);

      if (!needsJob && sources.length === 1) {
        const out = await movePathMerge(sources[0], dest.normalized, { conflict });
        db.logActivity({
          action: 'move',
          path: dest.normalized,
          detail: `${sources[0]} -> ${out.targetPath}`,
          clientIp,
        });
        res.json({
          mode: 'sync',
          results: [{ src: sources[0], ...out }],
        });
        return;
      }

      const job = jobs.createJob(
        'move',
        `Pindah ${sources.length} item ke ${dest.normalized}`,
        async ({ signal, update }) => {
          update({ totalItems: sources.length, doneItems: 0 });
          const results = [];
          for (let i = 0; i < sources.length; i += 1) {
            const src = sources[i];
            const out = await movePathMerge(src, dest.normalized, {
              conflict,
              signal,
              onProgress: (p) => update({ doneBytes: p.doneBytes, currentPath: p.currentPath }),
            });
            results.push({ src, ...out });
            update({ doneItems: i + 1, currentPath: out.targetPath });
          }
          db.logActivity({
            action: 'move',
            path: dest.normalized,
            detail: `${results.length} item dipindahkan`,
            clientIp,
          });
          return { results };
        },
      );

      res.status(202).json({ mode: 'job', job });
    } catch (err) {
      sendError(res, err);
    }
  });

  // POST /api/files/copy -> { paths: [...], destinationDir, conflict?, confirmSystem? }
  router.post('/copy', async (req, res) => {
    try {
      const confirmSystem = isSystemConfirmed(req.body?.confirmSystem);
      const conflict = validateConflict(req.body?.conflict);
      const rawPaths = validatePathsArray(req.body?.paths);
      const dest = await guardMutationPath(
        req.body?.destinationDir,
        guardOpts({ confirmSystem, allowDriveRoot: true }),
      );

      const destStat = await fs.lstat(dest.normalized);
      if (!destStat.isDirectory()) {
        throw new PathError('Folder tujuan tidak valid.', 400);
      }

      const sources = [];
      for (const rawPath of rawPaths) {
        const src =
          conflict === 'overwrite'
            ? await guardMutationPath(
                rawPath,
                guardOpts({
                  confirmSystem,
                  allowDriveRoot: false,
                  blockAppAncestor: true,
                  checkReadOnly: false,
                }),
              )
            : classifyPath(rawPath, classifyOpts);

        if (src.isTrashInternal) {
          throw new PathError('Tidak dapat menyalin folder Sampah internal.', 403);
        }
        const srcStat = await fs.lstat(src.normalized);
        if (srcStat.isSymbolicLink() || (!srcStat.isFile() && !srcStat.isDirectory())) {
          throw new PathError(
            'Tidak dapat menyalin pintasan sistem (symlink/junction).',
            400,
          );
        }
        if (srcStat.isDirectory() && isSameOrDescendant(dest.normalized, src.normalized)) {
          throw new PathError('Tidak dapat menyalin folder ke dalam dirinya sendiri.', 400);
        }
        sources.push(src.normalized);
      }

      const clientIp = getClientIp(req);
      const job = jobs.createJob(
        'copy',
        `Salin ${sources.length} item ke ${dest.normalized}`,
        async ({ signal, update }) => {
          update({ totalItems: sources.length, doneItems: 0 });
          const results = [];
          for (let i = 0; i < sources.length; i += 1) {
            const src = sources[i];
            const out = await copyPathMerge(src, dest.normalized, {
              conflict,
              signal,
              onProgress: (p) => update({ doneBytes: p.doneBytes, currentPath: p.currentPath }),
            });
            results.push({ src, ...out });
            update({ doneItems: i + 1, currentPath: out.targetPath });
          }
          db.logActivity({
            action: 'copy',
            path: dest.normalized,
            detail: `${results.length} item disalin`,
            clientIp,
          });
          return { results };
        },
      );

      res.status(202).json({ mode: 'job', job });
    } catch (err) {
      sendError(res, err);
    }
  });

  // POST /api/files/delete -> { paths: [...], permanent?: boolean, confirmSystem?: boolean }
  router.post('/delete', async (req, res) => {
    try {
      const confirmSystem = isSystemConfirmed(req.body?.confirmSystem);
      const permanent = Boolean(req.body?.permanent);
      const rawPaths = validatePathsArray(req.body?.paths);

      const targets = [];
      let hasDir = false;
      for (const rawPath of rawPaths) {
        const info = await guardMutationPath(
          rawPath,
          guardOpts({ confirmSystem, allowDriveRoot: false, blockAppAncestor: true }),
        );
        const st = await fs.lstat(info.normalized);
        if (st.isDirectory()) {
          hasDir = true;
        }
        targets.push(info.normalized);
      }

      const clientIp = getClientIp(req);

      if (!permanent) {
        const results = [];
        const errors = [];
        for (const target of targets) {
          try {
            const trashed = await moveToTrash(target, {
              db,
              appRoot: config.appRoot,
              trashRootOverride,
              systemDrive,
            });
            results.push(trashed);
          } catch (err) {
            errors.push({ path: target, error: err?.message || String(err) });
          }
        }
        if (results.length > 0) {
          db.logActivity({
            action: 'trash',
            path: targets[0],
            detail: `${results.length} item dipindahkan ke Sampah`,
            clientIp,
          });
        }
        res.json({ mode: 'sync', results, errors });
        return;
      }

      if (targets.length === 1 && !hasDir) {
        await fs.rm(targets[0], { force: true });
        db.logActivity({
          action: 'delete',
          path: targets[0],
          detail: 'Hapus permanen 1 file',
          clientIp,
        });
        res.json({ mode: 'sync', results: [{ path: targets[0], deleted: true }], errors: [] });
        return;
      }

      const job = jobs.createJob(
        'delete',
        `Hapus permanen ${targets.length} item`,
        async ({ signal, update }) => {
          update({ totalItems: targets.length, doneItems: 0 });
          const results = [];
          for (let i = 0; i < targets.length; i += 1) {
            if (signal.aborted) {
              const err = new Error('Operation aborted');
              err.name = 'AbortError';
              err.code = 'ABORT_ERR';
              throw err;
            }
            const target = targets[i];
            await guardMutationPath(
              target,
              guardOpts({ confirmSystem, allowDriveRoot: false, blockAppAncestor: true }),
            );
            await fs.rm(target, { recursive: true, force: true });
            results.push({ path: target, deleted: true });
            update({ doneItems: i + 1, currentPath: target });
          }
          db.logActivity({
            action: 'delete',
            path: targets[0],
            detail: `Hapus permanen ${results.length} item`,
            clientIp,
          });
          return { results };
        },
      );

      res.status(202).json({ mode: 'job', job });
    } catch (err) {
      sendError(res, err);
    }
  });

  return router;
}
