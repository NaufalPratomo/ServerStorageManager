import fs from 'node:fs/promises';
import path from 'node:path';

import { TRASH_DIR_NAME, classifyPath, normalizeWinPath } from './paths.js';

const TRASH_DIR_LOWER = TRASH_DIR_NAME.toLowerCase();
const DEFAULT_CONCURRENCY = 12;
const SKIP_DESCEND_DIRS = new Set([
  '$recycle.bin',
  'system volume information',
  'windowsapps',
  'config.msi',
  'node_modules',
]);

async function readDirSafe(dirPath) {
  try {
    return await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return null;
  }
}

/**
 * Bounded, abortable parallel BFS file/folder search under root.
 * Resolves with `{ results, truncated: true }` when aborted early or when matches exceed `maxResults`.
 * Skips descending into heavy system/cache directories (`node_modules`, `$RECYCLE.BIN`, etc.) unless
 * the user explicitly searches inside one of those directories.
 * @param {{
 *   root: string,
 *   query: string,
 *   maxResults?: number,
 *   maxDepth?: number,
 *   concurrency?: number,
 *   appRoot?: string,
 *   systemDrive?: string,
 *   signal?: AbortSignal,
 *   showHidden?: boolean,
 * }} opts
 * @returns {Promise<{ results: Array<object>, truncated: boolean }>}
 */
export async function searchFiles({
  root,
  query,
  maxResults = 200,
  maxDepth = 12,
  concurrency = DEFAULT_CONCURRENCY,
  appRoot,
  systemDrive,
  signal,
  showHidden = false,
}) {
  if (signal?.aborted) {
    return { results: [], truncated: true };
  }

  const rootPath = normalizeWinPath(root);
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (!q) {
    return { results: [], truncated: false };
  }

  const limit = Number.isFinite(maxResults) ? Math.floor(maxResults) : 200;
  if (limit <= 0) {
    return { results: [], truncated: false };
  }

  const depthLimit = Math.max(0, Number.isFinite(maxDepth) ? Math.floor(maxDepth) : 12);
  const batchSize = Math.max(
    1,
    Math.min(32, Number.isFinite(concurrency) ? Math.floor(concurrency) : DEFAULT_CONCURRENCY),
  );
  const results = [];
  let truncated = false;

  /** @type {Array<{ dirPath: string, depth: number }>} */
  const queue = [{ dirPath: rootPath, depth: 0 }];
  let queueIndex = 0;

  while (queueIndex < queue.length) {
    if (signal?.aborted) {
      truncated = true;
      break;
    }

    const batch = queue.slice(queueIndex, queueIndex + batchSize);
    queueIndex += batch.length;

    const batchEntries = await Promise.all(batch.map((item) => readDirSafe(item.dirPath)));

    for (let i = 0; i < batch.length; i += 1) {
      if (signal?.aborted) {
        truncated = true;
        break;
      }

      const entries = batchEntries[i];
      if (!entries) {
        continue;
      }

      const { dirPath, depth } = batch[i];

      for (const entry of entries) {
        if (signal?.aborted) {
          truncated = true;
          break;
        }

        const name = entry.name;
        const lowerName = name.toLowerCase();
        if (lowerName === TRASH_DIR_LOWER) {
          continue;
        }
        if (!showHidden && name.startsWith('.')) {
          continue;
        }

        const fullPath = path.win32.join(dirPath, name);
        const isSymLink = entry.isSymbolicLink();

        if (lowerName.includes(q)) {
          if (results.length >= limit) {
            truncated = true;
            break;
          }

          let stat;
          try {
            stat = await fs.lstat(fullPath);
          } catch {
            continue;
          }

          const isDir = !isSymLink && stat.isDirectory();
          const cls = classifyPath(fullPath, { appRoot, systemDrive });
          results.push({
            path: fullPath,
            name,
            parentPath: dirPath,
            isDir,
            size: isDir ? 0 : stat.size,
            mtime: stat.mtime.toISOString(),
            ext: isDir ? '' : path.win32.extname(name).toLowerCase(),
            isSystem: cls.isSystem,
            isProtected: cls.isProtected,
          });
        }

        if (
          !isSymLink &&
          entry.isDirectory() &&
          depth < depthLimit &&
          !SKIP_DESCEND_DIRS.has(lowerName)
        ) {
          queue.push({ dirPath: fullPath, depth: depth + 1 });
        }
      }

      if (truncated) {
        break;
      }
    }

    if (truncated) {
      break;
    }
  }

  return { results, truncated };
}
