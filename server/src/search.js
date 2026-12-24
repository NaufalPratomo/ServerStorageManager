import fs from 'node:fs/promises';
import path from 'node:path';

import { TRASH_DIR_NAME, classifyPath, normalizeWinPath } from './paths.js';

const TRASH_DIR_LOWER = TRASH_DIR_NAME.toLowerCase();

/**
 * Bounded, abortable BFS file/folder search under root.
 * Resolves with `{ results, truncated: true }` when aborted early or when matches exceed `maxResults`.
 * @param {{
 *   root: string,
 *   query: string,
 *   maxResults?: number,
 *   maxDepth?: number,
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

    const { dirPath, depth } = queue[queueIndex];
    queueIndex += 1;

    let entries;
    try {
      entries = await fs.readdir(dirPath, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (signal?.aborted) {
        truncated = true;
        break;
      }

      const name = entry.name;
      if (name.toLowerCase() === TRASH_DIR_LOWER) {
        continue;
      }
      if (!showHidden && name.startsWith('.')) {
        continue;
      }

      const fullPath = path.win32.join(dirPath, name);
      const isSymLink = entry.isSymbolicLink();

      if (name.toLowerCase().includes(q)) {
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

      if (!isSymLink && entry.isDirectory() && depth < depthLimit) {
        queue.push({ dirPath: fullPath, depth: depth + 1 });
      }
    }

    if (truncated) {
      break;
    }
  }

  return { results, truncated };
}
