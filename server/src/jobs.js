import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { PathError, ensureDir, normalizeWinPath, resolveUniqueName } from './paths.js';

const VALID_CONFLICTS = new Set(['rename', 'overwrite', 'skip']);
const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled']);
const PROGRESS_MIN_BYTES = 1024 * 1024;
const PROGRESS_MIN_MS = 100;

function createAbortError(message = 'Operation aborted') {
  const err = new Error(message);
  err.name = 'AbortError';
  err.code = 'ABORT_ERR';
  return err;
}

function isAbortError(err) {
  return Boolean(err && (err.name === 'AbortError' || err.code === 'ABORT_ERR'));
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

function isSameOrDescendant(targetPath, basePath) {
  const targetLower = targetPath.toLowerCase();
  const baseLower = basePath.toLowerCase();
  if (baseLower.endsWith('\\')) {
    return targetLower === baseLower || targetLower.startsWith(baseLower);
  }
  return targetLower === baseLower || targetLower.startsWith(`${baseLower}\\`);
}

function validateConflict(conflict) {
  const value = conflict ?? 'rename';
  if (!VALID_CONFLICTS.has(value)) {
    throw new PathError(`Invalid conflict policy: "${value}"`, 400);
  }
  return value;
}

async function lstatOrNull(targetPath) {
  try {
    return await fs.lstat(targetPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

async function safeUnlink(filePath) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await fs.unlink(filePath);
      return;
    } catch (err) {
      if (!err || err.code === 'ENOENT') {
        return;
      }
      if (attempt === 0 && (err.code === 'EBUSY' || err.code === 'EPERM')) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        continue;
      }
      return;
    }
  }
}

async function measureEntry(entryPath, stat) {
  if (stat.isFile()) {
    return { count: 1, bytes: stat.size };
  }
  if (!stat.isDirectory()) {
    return { count: 0, bytes: 0 };
  }

  let count = 0;
  let bytes = 0;
  const stack = [entryPath];
  while (stack.length > 0) {
    const dir = stack.pop();
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        continue;
      }
      const fullPath = path.win32.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile()) {
        try {
          const s = await fs.lstat(fullPath);
          count += 1;
          bytes += s.size;
        } catch {
          // Ignore unreadable entries while counting moved directory stats
        }
      }
    }
  }
  return { count, bytes };
}

function emitProgress(onProgress, state, currentPath) {
  if (typeof onProgress === 'function') {
    onProgress({
      doneItems: state.count,
      doneBytes: state.bytes,
      currentPath,
    });
  }
}

async function copyFileStream(srcFile, destFile, { signal, onProgress, state }) {
  throwIfAborted(signal);
  if (srcFile.toLowerCase() === destFile.toLowerCase()) {
    throw new PathError('Cannot overwrite a file with itself', 400);
  }

  const tempPath = path.win32.join(
    path.win32.dirname(destFile),
    `.ssm-tmp-${crypto.randomUUID()}`,
  );

  const rs = fsSync.createReadStream(srcFile);
  const ws = fsSync.createWriteStream(tempPath, { flags: 'wx' });
  let lastEmitBytes = 0;
  let lastEmitTime = 0;
  const progressStream = new Transform({
    transform(chunk, _enc, cb) {
      state.bytes += chunk.length;
      const now = Date.now();
      if (state.bytes - lastEmitBytes >= PROGRESS_MIN_BYTES || now - lastEmitTime >= PROGRESS_MIN_MS) {
        lastEmitBytes = state.bytes;
        lastEmitTime = now;
        emitProgress(onProgress, state, srcFile);
      }
      cb(null, chunk);
    },
  });

  try {
    await pipeline(rs, progressStream, ws, { signal });
    throwIfAborted(signal);
    await fs.rename(tempPath, destFile);
    state.count += 1;
    emitProgress(onProgress, state, destFile);
  } catch (err) {
    await safeUnlink(tempPath);
    throw err;
  }
}

async function copyEntryToTarget(srcPath, srcStat, targetPath, { conflict, signal, onProgress, state }) {
  throwIfAborted(signal);
  const destStat = await lstatOrNull(targetPath);

  if (srcStat.isFile()) {
    if (destStat) {
      if (destStat.isDirectory()) {
        if (conflict === 'skip') {
          return false;
        }
        throw new PathError('Destination exists and is a directory', 409);
      }
      if (conflict === 'skip') {
        return false;
      }
    }
    await copyFileStream(srcPath, targetPath, { signal, onProgress, state });
    return true;
  }

  if (srcStat.isDirectory()) {
    if (destStat && !destStat.isDirectory()) {
      if (conflict === 'skip') {
        return false;
      }
      throw new PathError('Destination exists and is a file', 409);
    }

    await fs.mkdir(targetPath, { recursive: true });
    const entries = await fs.readdir(srcPath, { withFileTypes: true });
    let allCopied = true;

    for (const entry of entries) {
      throwIfAborted(signal);
      if (entry.isSymbolicLink()) {
        allCopied = false;
        continue;
      }
      const childSrc = path.win32.join(srcPath, entry.name);
      const childDest = path.win32.join(targetPath, entry.name);
      const childStat = await lstatOrNull(childSrc);
      if (!childStat || childStat.isSymbolicLink()) {
        allCopied = false;
        continue;
      }
      const copied = await copyEntryToTarget(childSrc, childStat, childDest, {
        conflict,
        signal,
        onProgress,
        state,
      });
      if (!copied) {
        allCopied = false;
      }
    }

    return allCopied;
  }

  return false;
}

/**
 * Copies a file or folder into destDir using streaming I/O and non-destructive folder merging.
 * @param {string} src
 * @param {string} destDir
 * @param {{ conflict?: 'rename'|'overwrite'|'skip', signal?: AbortSignal, onProgress?: Function }} [opts={}]
 * @returns {Promise<{ count: number, bytes: number, targetPath: string }>}
 */
export async function copyPathMerge(src, destDir, opts = {}) {
  const conflict = validateConflict(opts.conflict);
  const { signal, onProgress } = opts;
  throwIfAborted(signal);

  const normSrc = normalizeWinPath(src);
  const normDestDir = normalizeWinPath(destDir);
  const srcStat = await fs.lstat(normSrc);

  if (srcStat.isSymbolicLink() || (!srcStat.isFile() && !srcStat.isDirectory())) {
    throw new PathError('Tidak dapat menyalin pintasan sistem (symlink/junction).', 400);
  }

  if (srcStat.isDirectory() && isSameOrDescendant(normDestDir, normSrc)) {
    throw new PathError('Cannot copy a folder into itself or one of its descendants', 400);
  }

  await ensureDir(normDestDir);

  const baseName = path.win32.basename(normSrc);
  const destCandidate = path.win32.join(normDestDir, baseName);
  const destExists = (await lstatOrNull(destCandidate)) !== null;

  let targetPath = destCandidate;
  let effectiveConflict = conflict;

  if (destExists && conflict === 'rename') {
    const uniqueName = await resolveUniqueName(normDestDir, baseName);
    targetPath = path.win32.join(normDestDir, uniqueName);
    effectiveConflict = 'overwrite';
  } else if (targetPath.toLowerCase() === normSrc.toLowerCase()) {
    if (conflict === 'skip') {
      return { count: 0, bytes: 0, targetPath };
    }
    throw new PathError('Cannot overwrite a file or folder with itself', 400);
  }

  const state = { count: 0, bytes: 0 };
  await copyEntryToTarget(normSrc, srcStat, targetPath, {
    conflict: effectiveConflict,
    signal,
    onProgress,
    state,
  });

  return { count: state.count, bytes: state.bytes, targetPath };
}

async function moveEntryCrossDevice(srcPath, srcStat, targetPath, { conflict, signal, onProgress, state }) {
  throwIfAborted(signal);
  const destStat = await lstatOrNull(targetPath);

  if (srcStat.isFile()) {
    if (destStat) {
      if (destStat.isDirectory()) {
        if (conflict === 'skip') {
          return false;
        }
        throw new PathError('Destination exists and is a directory', 409);
      }
      if (conflict === 'skip') {
        return false;
      }
    }
    await copyFileStream(srcPath, targetPath, { signal, onProgress, state });
    await fs.unlink(srcPath);
    return true;
  }

  if (srcStat.isDirectory()) {
    if (destStat && !destStat.isDirectory()) {
      if (conflict === 'skip') {
        return false;
      }
      throw new PathError('Destination exists and is a file', 409);
    }

    await fs.mkdir(targetPath, { recursive: true });
    const entries = await fs.readdir(srcPath, { withFileTypes: true });
    let allMoved = true;

    for (const entry of entries) {
      throwIfAborted(signal);
      if (entry.isSymbolicLink()) {
        allMoved = false;
        continue;
      }
      const childSrc = path.win32.join(srcPath, entry.name);
      const childDest = path.win32.join(targetPath, entry.name);
      const childStat = await lstatOrNull(childSrc);
      if (!childStat || childStat.isSymbolicLink()) {
        allMoved = false;
        continue;
      }
      const moved = await moveEntryCrossDevice(childSrc, childStat, childDest, {
        conflict,
        signal,
        onProgress,
        state,
      });
      if (!moved) {
        allMoved = false;
      }
    }

    if (allMoved) {
      await fs.rmdir(srcPath);
    }
    return allMoved;
  }

  return false;
}

async function moveEntryMerge(srcPath, srcStat, targetPath, { conflict, signal, onProgress, renameFn, state }) {
  throwIfAborted(signal);
  const destStat = await lstatOrNull(targetPath);

  if (srcStat.isFile()) {
    if (destStat) {
      if (destStat.isDirectory()) {
        if (conflict === 'skip') {
          return false;
        }
        throw new PathError('Destination exists and is a directory', 409);
      }
      if (conflict === 'skip') {
        return false;
      }
    }
    try {
      await renameFn(srcPath, targetPath);
      state.count += 1;
      state.bytes += srcStat.size;
      emitProgress(onProgress, state, targetPath);
      return true;
    } catch (err) {
      if (err && err.code === 'EXDEV') {
        await copyFileStream(srcPath, targetPath, { signal, onProgress, state });
        await fs.unlink(srcPath);
        return true;
      }
      throw err;
    }
  }

  if (srcStat.isDirectory()) {
    if (destStat && !destStat.isDirectory()) {
      if (conflict === 'skip') {
        return false;
      }
      throw new PathError('Destination exists and is a file', 409);
    }

    if (!destStat) {
      try {
        await renameFn(srcPath, targetPath);
        const stats = await measureEntry(targetPath, srcStat);
        state.count += stats.count;
        state.bytes += stats.bytes;
        emitProgress(onProgress, state, targetPath);
        return true;
      } catch (err) {
        if (err && err.code === 'EXDEV') {
          return moveEntryCrossDevice(srcPath, srcStat, targetPath, {
            conflict,
            signal,
            onProgress,
            state,
          });
        }
        throw err;
      }
    }

    // Destination folder already exists: merge entries without deleting unrelated destination files
    const entries = await fs.readdir(srcPath, { withFileTypes: true });
    let allMoved = true;

    for (const entry of entries) {
      throwIfAborted(signal);
      if (entry.isSymbolicLink()) {
        allMoved = false;
        continue;
      }
      const childSrc = path.win32.join(srcPath, entry.name);
      const childDest = path.win32.join(targetPath, entry.name);
      const childStat = await lstatOrNull(childSrc);
      if (!childStat || childStat.isSymbolicLink()) {
        allMoved = false;
        continue;
      }
      const moved = await moveEntryMerge(childSrc, childStat, childDest, {
        conflict,
        signal,
        onProgress,
        renameFn,
        state,
      });
      if (!moved) {
        allMoved = false;
      }
    }

    if (allMoved) {
      await fs.rmdir(srcPath);
    }
    return allMoved;
  }

  return false;
}

/**
 * Moves a file or folder into destDir using fast rename with EXDEV streaming copy+remove fallback.
 * @param {string} src
 * @param {string} destDir
 * @param {{ conflict?: 'rename'|'overwrite'|'skip', signal?: AbortSignal, onProgress?: Function, renameFn?: Function }} [opts={}]
 * @returns {Promise<{ count: number, bytes: number, targetPath: string }>}
 */
export async function movePathMerge(src, destDir, opts = {}) {
  const conflict = validateConflict(opts.conflict);
  const { signal, onProgress } = opts;
  const renameFn = opts.renameFn || fs.rename;
  throwIfAborted(signal);

  const normSrc = normalizeWinPath(src);
  const normDestDir = normalizeWinPath(destDir);
  const srcStat = await fs.lstat(normSrc);

  if (srcStat.isSymbolicLink() || (!srcStat.isFile() && !srcStat.isDirectory())) {
    throw new PathError('Tidak dapat memindahkan pintasan sistem (symlink/junction).', 400);
  }

  if (srcStat.isDirectory() && isSameOrDescendant(normDestDir, normSrc)) {
    throw new PathError('Cannot move a folder into itself or one of its descendants', 400);
  }

  const baseName = path.win32.basename(normSrc);
  const destCandidate = path.win32.join(normDestDir, baseName);
  if (destCandidate.toLowerCase() === normSrc.toLowerCase()) {
    return { count: 0, bytes: 0, targetPath: normSrc };
  }

  await ensureDir(normDestDir);

  const destExists = (await lstatOrNull(destCandidate)) !== null;

  let targetPath = destCandidate;
  let effectiveConflict = conflict;

  if (destExists && conflict === 'rename') {
    const uniqueName = await resolveUniqueName(normDestDir, baseName);
    targetPath = path.win32.join(normDestDir, uniqueName);
    effectiveConflict = 'overwrite';
  }

  const state = { count: 0, bytes: 0 };
  await moveEntryMerge(normSrc, srcStat, targetPath, {
    conflict: effectiveConflict,
    signal,
    onProgress,
    renameFn,
    state,
  });

  return { count: state.count, bytes: state.bytes, targetPath };
}

function toJobView(job) {
  return {
    id: job.id,
    type: job.type,
    label: job.label,
    status: job.status,
    progress: { ...job.progress },
    result: job.result,
    error: job.error,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

/**
 * Creates an in-memory background job manager with AbortSignal cancellation and bounded history.
 * @param {{ maxHistory?: number }} [opts={}]
 */
export function createJobManager({ maxHistory = 50 } = {}) {
  const historyLimit = Math.max(0, Number.isFinite(maxHistory) ? Math.floor(maxHistory) : 50);
  /** @type {Map<string, any>} */
  const jobs = new Map();
  let finishedSeq = 0;

  function pruneHistory() {
    const finished = [];
    for (const job of jobs.values()) {
      if (TERMINAL_STATUSES.has(job.status)) {
        finished.push(job);
      }
    }
    if (finished.length <= historyLimit) {
      return;
    }
    finished.sort((a, b) => a.finishedSeq - b.finishedSeq);
    const toRemove = finished.length - historyLimit;
    for (let i = 0; i < toRemove; i += 1) {
      jobs.delete(finished[i].id);
    }
  }

  function markFinished(job, status, { result = null, error = null } = {}) {
    if (TERMINAL_STATUSES.has(job.status)) {
      return;
    }
    finishedSeq += 1;
    job.status = status;
    job.result = result;
    job.error = error;
    job.finishedSeq = finishedSeq;
    job.updatedAt = new Date().toISOString();
    pruneHistory();
  }

  function createJob(type, label, runner) {
    const now = new Date().toISOString();
    const job = {
      id: crypto.randomUUID(),
      type,
      label,
      status: 'pending',
      progress: {
        doneItems: 0,
        totalItems: 0,
        doneBytes: 0,
        totalBytes: 0,
        currentPath: '',
      },
      result: null,
      error: null,
      createdAt: now,
      updatedAt: now,
      finishedSeq: 0,
      controller: new AbortController(),
    };

    jobs.set(job.id, job);

    const update = (patch) => {
      if (!patch || TERMINAL_STATUSES.has(job.status)) {
        return;
      }
      if (typeof patch.doneItems === 'number') job.progress.doneItems = patch.doneItems;
      if (typeof patch.totalItems === 'number') job.progress.totalItems = patch.totalItems;
      if (typeof patch.doneBytes === 'number') job.progress.doneBytes = patch.doneBytes;
      if (typeof patch.totalBytes === 'number') job.progress.totalBytes = patch.totalBytes;
      if (typeof patch.currentPath === 'string') job.progress.currentPath = patch.currentPath;
      job.updatedAt = new Date().toISOString();
    };

    queueMicrotask(async () => {
      if (job.status === 'cancelled' || job.controller.signal.aborted) {
        markFinished(job, 'cancelled');
        return;
      }
      job.status = 'running';
      job.updatedAt = new Date().toISOString();

      try {
        const result = await runner({ signal: job.controller.signal, update });
        if (job.controller.signal.aborted || job.status === 'cancelled') {
          markFinished(job, 'cancelled');
        } else {
          markFinished(job, 'completed', { result: result ?? null, error: null });
        }
      } catch (err) {
        if (job.controller.signal.aborted || job.status === 'cancelled' || isAbortError(err)) {
          markFinished(job, 'cancelled');
        } else {
          markFinished(job, 'failed', {
            result: null,
            error: err?.message || String(err),
          });
        }
      }
    });

    return toJobView(job);
  }

  function getJob(id) {
    const job = jobs.get(id);
    return job ? toJobView(job) : null;
  }

  function listJobs() {
    return Array.from(jobs.values()).reverse().map(toJobView);
  }

  function cancelJob(id) {
    const job = jobs.get(id);
    if (!job) {
      return null;
    }
    if (TERMINAL_STATUSES.has(job.status)) {
      return toJobView(job);
    }
    markFinished(job, 'cancelled');
    job.controller.abort(createAbortError('Job cancelled'));
    return toJobView(job);
  }

  return {
    createJob,
    getJob,
    listJobs,
    cancelJob,
  };
}
