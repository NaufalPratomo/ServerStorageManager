import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createJobManager, copyPathMerge, movePathMerge } from '../src/jobs.js';
import { searchFiles } from '../src/search.js';
import { PathError } from '../src/paths.js';

async function exists(p) {
  try {
    await fs.lstat(p);
    return true;
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}

describe('copyPathMerge & movePathMerge', () => {
  let tmpDir;
  let srcRoot;
  let destRoot;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ssm-jobs-'));
    srcRoot = path.join(tmpDir, 'src');
    destRoot = path.join(tmpDir, 'dest');
    await fs.mkdir(srcRoot, { recursive: true });
    await fs.mkdir(destRoot, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('copyPathMerge with folder overwrite merges inner files and preserves unrelated files', async () => {
    const srcFolder = path.join(srcRoot, 'data');
    const destFolder = path.join(destRoot, 'data');
    await fs.mkdir(path.join(srcFolder, 'sub'), { recursive: true });
    await fs.mkdir(path.join(destFolder, 'sub'), { recursive: true });

    await fs.writeFile(path.join(srcFolder, 'shared.txt'), 'new-content');
    await fs.writeFile(path.join(srcFolder, 'added.txt'), 'added');
    await fs.writeFile(path.join(srcFolder, 'sub', 'deep.txt'), 'deep-new');

    await fs.writeFile(path.join(destFolder, 'shared.txt'), 'old-content');
    await fs.writeFile(path.join(destFolder, 'existing-only.txt'), 'keep-me');
    await fs.writeFile(path.join(destFolder, 'sub', 'sub-keep.txt'), 'sub-keep');

    const progressEvents = [];
    const res = await copyPathMerge(srcFolder, destRoot, {
      conflict: 'overwrite',
      onProgress: (p) => progressEvents.push(p),
    });

    assert.equal(res.targetPath, destFolder);
    assert.equal(res.count, 3);
    assert.equal(
      res.bytes,
      Buffer.byteLength('new-content') + Buffer.byteLength('added') + Buffer.byteLength('deep-new'),
    );
    assert.equal(await fs.readFile(path.join(destFolder, 'shared.txt'), 'utf8'), 'new-content');
    assert.equal(await fs.readFile(path.join(destFolder, 'added.txt'), 'utf8'), 'added');
    assert.equal(await fs.readFile(path.join(destFolder, 'existing-only.txt'), 'utf8'), 'keep-me');
    assert.equal(await fs.readFile(path.join(destFolder, 'sub', 'deep.txt'), 'utf8'), 'deep-new');
    assert.equal(await fs.readFile(path.join(destFolder, 'sub', 'sub-keep.txt'), 'utf8'), 'sub-keep');
    assert.ok(progressEvents.length > 0);
    // Source remains intact after copy
    assert.equal(await fs.readFile(path.join(srcFolder, 'shared.txt'), 'utf8'), 'new-content');
  });

  it('copyPathMerge with rename creates unique names for files and folders', async () => {
    const srcFile = path.join(srcRoot, 'report.txt');
    await fs.writeFile(srcFile, 'copy-v2');
    await fs.writeFile(path.join(destRoot, 'report.txt'), 'existing-v1');

    const fileRes = await copyPathMerge(srcFile, destRoot, { conflict: 'rename' });
    assert.equal(fileRes.targetPath, path.join(destRoot, 'report (1).txt'));
    assert.equal(fileRes.count, 1);
    assert.equal(await fs.readFile(path.join(destRoot, 'report.txt'), 'utf8'), 'existing-v1');
    assert.equal(await fs.readFile(fileRes.targetPath, 'utf8'), 'copy-v2');

    const srcDir = path.join(srcRoot, 'bundle');
    await fs.mkdir(srcDir, { recursive: true });
    await fs.writeFile(path.join(srcDir, 'a.txt'), 'alpha');
    await fs.mkdir(path.join(destRoot, 'bundle'), { recursive: true });
    await fs.writeFile(path.join(destRoot, 'bundle', 'orig.txt'), 'orig');

    const dirRes = await copyPathMerge(srcDir, destRoot, { conflict: 'rename' });
    assert.equal(dirRes.targetPath, path.join(destRoot, 'bundle (1)'));
    assert.equal(dirRes.count, 1);
    assert.equal(await fs.readFile(path.join(dirRes.targetPath, 'a.txt'), 'utf8'), 'alpha');
    assert.equal(await fs.readFile(path.join(destRoot, 'bundle', 'orig.txt'), 'utf8'), 'orig');
  });

  it('copyPathMerge with skip leaves existing files untouched and still copies new files in folders', async () => {
    const srcFile = path.join(srcRoot, 'note.txt');
    await fs.writeFile(srcFile, 'new');
    await fs.writeFile(path.join(destRoot, 'note.txt'), 'existing');

    const fileRes = await copyPathMerge(srcFile, destRoot, { conflict: 'skip' });
    assert.equal(fileRes.count, 0);
    assert.equal(fileRes.bytes, 0);
    assert.equal(await fs.readFile(path.join(destRoot, 'note.txt'), 'utf8'), 'existing');

    const srcDir = path.join(srcRoot, 'mix');
    const destDir = path.join(destRoot, 'mix');
    await fs.mkdir(srcDir, { recursive: true });
    await fs.mkdir(destDir, { recursive: true });
    await fs.writeFile(path.join(srcDir, 'same.txt'), 'src-same');
    await fs.writeFile(path.join(srcDir, 'fresh.txt'), 'src-fresh');
    await fs.writeFile(path.join(destDir, 'same.txt'), 'dest-same');

    const dirRes = await copyPathMerge(srcDir, destRoot, { conflict: 'skip' });
    assert.equal(dirRes.count, 1);
    assert.equal(await fs.readFile(path.join(destDir, 'same.txt'), 'utf8'), 'dest-same');
    assert.equal(await fs.readFile(path.join(destDir, 'fresh.txt'), 'utf8'), 'src-fresh');
  });

  it('copyPathMerge rejects copying a folder into itself or a nested descendant (case-insensitive)', async () => {
    const folder = path.join(srcRoot, 'MyFolder');
    const nested = path.join(folder, 'Child', 'Deep');
    await fs.mkdir(nested, { recursive: true });

    await assert.rejects(
      () => copyPathMerge(folder, folder, { conflict: 'rename' }),
      (err) => err instanceof PathError && err.status === 400,
    );
    await assert.rejects(
      () => copyPathMerge(folder, nested.toLowerCase(), { conflict: 'overwrite' }),
      (err) => err instanceof PathError && err.status === 400,
    );
    await assert.rejects(
      () => copyPathMerge(folder.toUpperCase(), nested, { conflict: 'skip' }),
      (err) => err instanceof PathError && err.status === 400,
    );
  });

  it('copyPathMerge cleans up partial file when AbortSignal fires mid-copy without harming existing files', async () => {
    const bigSrc = path.join(srcRoot, 'big.bin');
    // 2 MB file to ensure multiple stream chunks
    await fs.writeFile(bigSrc, Buffer.alloc(2 * 1024 * 1024, 0x41));

    const unrelated = path.join(destRoot, 'unrelated.txt');
    await fs.writeFile(unrelated, 'untouched');

    const controller = new AbortController();
    await assert.rejects(
      () =>
        copyPathMerge(bigSrc, destRoot, {
          conflict: 'overwrite',
          signal: controller.signal,
          onProgress: (p) => {
            if (p.doneBytes > 0) {
              controller.abort();
            }
          },
        }),
      (err) => err && (err.name === 'AbortError' || err.code === 'ABORT_ERR'),
    );

    assert.equal(await exists(path.join(destRoot, 'big.bin')), false);
    const destEntries = await fs.readdir(destRoot);
    assert.deepEqual(destEntries, ['unrelated.txt']);
    assert.equal(await fs.readFile(unrelated, 'utf8'), 'untouched');

    // Also test abort while overwriting an existing target file
    const existingTarget = path.join(destRoot, 'big.bin');
    await fs.writeFile(existingTarget, 'original-safe-data');
    const controller2 = new AbortController();
    await assert.rejects(
      () =>
        copyPathMerge(bigSrc, destRoot, {
          conflict: 'overwrite',
          signal: controller2.signal,
          onProgress: (p) => {
            if (p.doneBytes > 0) {
              controller2.abort();
            }
          },
        }),
      (err) => err && (err.name === 'AbortError' || err.code === 'ABORT_ERR'),
    );

    assert.equal(await fs.readFile(existingTarget, 'utf8'), 'original-safe-data');
    const destEntries2 = (await fs.readdir(destRoot)).sort();
    assert.deepEqual(destEntries2, ['big.bin', 'unrelated.txt']);
  });

  it('movePathMerge uses fast rename on same drive', async () => {
    const srcFile = path.join(srcRoot, 'quick.txt');
    await fs.writeFile(srcFile, 'fast-move');

    let renameCalls = 0;
    const res = await movePathMerge(srcFile, destRoot, {
      conflict: 'rename',
      renameFn: async (from, to) => {
        renameCalls += 1;
        await fs.rename(from, to);
      },
    });

    assert.equal(renameCalls, 1);
    assert.equal(res.targetPath, path.join(destRoot, 'quick.txt'));
    assert.equal(res.count, 1);
    assert.equal(res.bytes, Buffer.byteLength('fast-move'));
    assert.equal(await exists(srcFile), false);
    assert.equal(await fs.readFile(res.targetPath, 'utf8'), 'fast-move');
  });

  it('movePathMerge falls back cleanly on EXDEV and merges folders preserving unrelated files', async () => {
    const exdevFn = async () => {
      const err = new Error('Cross-device link not permitted');
      err.code = 'EXDEV';
      throw err;
    };

    // Single file EXDEV fallback
    const srcFile = path.join(srcRoot, 'cross.txt');
    await fs.writeFile(srcFile, 'cross-data');
    const fileRes = await movePathMerge(srcFile, destRoot, {
      conflict: 'overwrite',
      renameFn: exdevFn,
    });
    assert.equal(fileRes.targetPath, path.join(destRoot, 'cross.txt'));
    assert.equal(await exists(srcFile), false);
    assert.equal(await fs.readFile(fileRes.targetPath, 'utf8'), 'cross-data');

    // Folder merge EXDEV fallback preserving existing-only.txt
    const srcFolder = path.join(srcRoot, 'archive');
    const destFolder = path.join(destRoot, 'archive');
    await fs.mkdir(srcFolder, { recursive: true });
    await fs.mkdir(destFolder, { recursive: true });
    await fs.writeFile(path.join(srcFolder, 'replace.txt'), 'new-val');
    await fs.writeFile(path.join(srcFolder, 'moved.txt'), 'moved-val');
    await fs.writeFile(path.join(destFolder, 'replace.txt'), 'old-val');
    await fs.writeFile(path.join(destFolder, 'existing-only.txt'), 'must-stay');

    const dirRes = await movePathMerge(srcFolder, destRoot, {
      conflict: 'overwrite',
      renameFn: exdevFn,
    });
    assert.equal(dirRes.targetPath, destFolder);
    assert.equal(dirRes.count, 2);
    assert.equal(await exists(srcFolder), false);
    assert.equal(await fs.readFile(path.join(destFolder, 'replace.txt'), 'utf8'), 'new-val');
    assert.equal(await fs.readFile(path.join(destFolder, 'moved.txt'), 'utf8'), 'moved-val');
    assert.equal(await fs.readFile(path.join(destFolder, 'existing-only.txt'), 'utf8'), 'must-stay');
  });

  it('movePathMerge preserves skipped source files during EXDEV folder merge', async () => {
    const exdevFn = async () => {
      const err = new Error('Cross-device link');
      err.code = 'EXDEV';
      throw err;
    };

    const srcFolder = path.join(srcRoot, 'keep');
    const destFolder = path.join(destRoot, 'keep');
    await fs.mkdir(srcFolder, { recursive: true });
    await fs.mkdir(destFolder, { recursive: true });
    await fs.writeFile(path.join(srcFolder, 'collide.txt'), 'from-src');
    await fs.writeFile(path.join(srcFolder, 'unique.txt'), 'only-src');
    await fs.writeFile(path.join(destFolder, 'collide.txt'), 'from-dest');

    const res = await movePathMerge(srcFolder, destRoot, {
      conflict: 'skip',
      renameFn: exdevFn,
    });
    assert.equal(res.count, 1);
    assert.equal(await fs.readFile(path.join(destFolder, 'collide.txt'), 'utf8'), 'from-dest');
    assert.equal(await fs.readFile(path.join(destFolder, 'unique.txt'), 'utf8'), 'only-src');
    // Skipped source file must NOT be deleted
    assert.equal(await fs.readFile(path.join(srcFolder, 'collide.txt'), 'utf8'), 'from-src');
    assert.equal(await exists(path.join(srcFolder, 'unique.txt')), false);
  });

  it('movePathMerge rejects moving a folder into itself or a descendant (case-insensitive)', async () => {
    const folder = path.join(srcRoot, 'ProjectDir');
    const child = path.join(folder, 'SubDir');
    await fs.mkdir(child, { recursive: true });

    await assert.rejects(
      () => movePathMerge(folder, folder, { conflict: 'overwrite' }),
      (err) => err instanceof PathError && err.status === 400,
    );
    await assert.rejects(
      () => movePathMerge(folder.toLowerCase(), child.toUpperCase(), { conflict: 'rename' }),
      (err) => err instanceof PathError && err.status === 400,
    );
  });

  it('movePathMerge into its own parent directory with conflict rename is a no-op', async () => {
    const file = path.join(srcRoot, 'stay.txt');
    await fs.writeFile(file, 'keep-name');
    const folder = path.join(srcRoot, 'StayDir');
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, 'inside.txt'), 'inside');

    let renameCalls = 0;
    const renameFn = async (from, to) => {
      renameCalls += 1;
      await fs.rename(from, to);
    };

    const fileRes = await movePathMerge(file, srcRoot, { conflict: 'rename', renameFn });
    assert.deepEqual(fileRes, { count: 0, bytes: 0, targetPath: file });
    assert.equal(renameCalls, 0);
    assert.equal(await fs.readFile(file, 'utf8'), 'keep-name');

    const dirRes = await movePathMerge(folder, srcRoot.toLowerCase(), { renameFn });
    assert.deepEqual(dirRes, { count: 0, bytes: 0, targetPath: folder });
    assert.equal(renameCalls, 0);
    assert.deepEqual((await fs.readdir(srcRoot)).sort(), ['StayDir', 'stay.txt']);
  });

  it('copyPathMerge and movePathMerge reject symlinks/junctions instead of silently succeeding', async () => {
    const targetDir = path.join(srcRoot, 'real-target');
    const junctionPath = path.join(srcRoot, 'junction-link');
    await fs.mkdir(targetDir, { recursive: true });
    await fs.symlink(targetDir, junctionPath, 'junction');

    await assert.rejects(
      () => copyPathMerge(junctionPath, destRoot),
      (err) => err instanceof PathError && err.status === 400,
    );
    await assert.rejects(
      () => movePathMerge(junctionPath, destRoot),
      (err) => err instanceof PathError && err.status === 400,
    );
    assert.equal(await exists(junctionPath), true);
    assert.equal(await exists(path.join(destRoot, 'junction-link')), false);
  });

  it('movePathMerge cleans up partial file on abort during EXDEV fallback', async () => {
    const bigSrc = path.join(srcRoot, 'exdev-big.bin');
    await fs.writeFile(bigSrc, Buffer.alloc(2 * 1024 * 1024, 0x42));
    const existing = path.join(destRoot, 'exdev-big.bin');
    await fs.writeFile(existing, 'pre-existing');

    const controller = new AbortController();
    await assert.rejects(
      () =>
        movePathMerge(bigSrc, destRoot, {
          conflict: 'overwrite',
          signal: controller.signal,
          renameFn: async () => {
            const err = new Error('EXDEV');
            err.code = 'EXDEV';
            throw err;
          },
          onProgress: (p) => {
            if (p.doneBytes > 0) {
              controller.abort();
            }
          },
        }),
      (err) => err && (err.name === 'AbortError' || err.code === 'ABORT_ERR'),
    );

    assert.equal(await exists(bigSrc), true);
    assert.equal(await fs.readFile(existing, 'utf8'), 'pre-existing');
    assert.deepEqual(await fs.readdir(destRoot), ['exdev-big.bin']);
  });
});

describe('createJobManager', () => {
  it('tracks pending -> running -> completed and updates progress snapshots', async () => {
    const mgr = createJobManager({ maxHistory: 10 });
    let release;
    const gate = new Promise((r) => {
      release = r;
    });

    const initial = mgr.createJob('copy', 'Copy test', async ({ update }) => {
      update({ totalItems: 2, totalBytes: 200, currentPath: 'D:\\a.txt' });
      await gate;
      update({ doneItems: 2, doneBytes: 200, currentPath: 'D:\\b.txt' });
      return { count: 2, bytes: 200 };
    });

    assert.equal(initial.status, 'pending');
    assert.equal(initial.type, 'copy');
    assert.equal(initial.label, 'Copy test');

    // Let microtask start the runner
    await new Promise((r) => setImmediate(r));
    const running = mgr.getJob(initial.id);
    assert.equal(running.status, 'running');
    assert.equal(running.progress.totalItems, 2);
    assert.equal(running.progress.currentPath, 'D:\\a.txt');

    // Mutating returned snapshot must not affect internal state
    running.progress.totalItems = 999;
    assert.equal(mgr.getJob(initial.id).progress.totalItems, 2);

    release();
    await new Promise((r) => setImmediate(r));
    const done = mgr.getJob(initial.id);
    assert.equal(done.status, 'completed');
    assert.deepEqual(done.result, { count: 2, bytes: 200 });
    assert.equal(done.error, null);
    assert.equal(done.progress.doneBytes, 200);
  });

  it('tracks failed jobs with error message', async () => {
    const mgr = createJobManager({ maxHistory: 10 });
    const job = mgr.createJob('delete', 'Fail delete', async () => {
      throw new Error('Disk error');
    });

    await new Promise((r) => setImmediate(r));
    const failed = mgr.getJob(job.id);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.error, 'Disk error');
  });

  it('cancels running and pending jobs and fires AbortSignal', async () => {
    const mgr = createJobManager({ maxHistory: 10 });

    let abortedFlag = false;
    const runningJob = mgr.createJob('move', 'Cancel running', async ({ signal }) => {
      await new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => {
          abortedFlag = true;
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    await new Promise((r) => setImmediate(r));
    assert.equal(mgr.getJob(runningJob.id).status, 'running');

    const cancelled = mgr.cancelJob(runningJob.id);
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(abortedFlag, true);

    await new Promise((r) => setImmediate(r));
    assert.equal(mgr.getJob(runningJob.id).status, 'cancelled');

    // Cancel while still pending
    let pendingRan = false;
    const pendingJob = mgr.createJob('copy', 'Cancel pending', async () => {
      pendingRan = true;
    });
    assert.equal(pendingJob.status, 'pending');
    mgr.cancelJob(pendingJob.id);
    await new Promise((r) => setImmediate(r));
    assert.equal(pendingRan, false);
    assert.equal(mgr.getJob(pendingJob.id).status, 'cancelled');

    assert.equal(mgr.getJob('missing-id'), null);
    assert.equal(mgr.cancelJob('missing-id'), null);
  });

  it('retains only latest maxHistory finished jobs while keeping active jobs', async () => {
    const mgr = createJobManager({ maxHistory: 2 });

    let releaseActive;
    const active = mgr.createJob(
      'copy',
      'Active',
      () => new Promise((r) => { releaseActive = r; }),
    );
    await new Promise((r) => setImmediate(r));

    const j1 = mgr.createJob('copy', 'J1', async () => 1);
    await new Promise((r) => setImmediate(r));
    const j2 = mgr.createJob('copy', 'J2', async () => 2);
    await new Promise((r) => setImmediate(r));
    const j3 = mgr.createJob('copy', 'J3', async () => 3);
    await new Promise((r) => setImmediate(r));

    assert.equal(mgr.getJob(active.id)?.status, 'running');
    assert.equal(mgr.getJob(j1.id), null);
    assert.equal(mgr.getJob(j2.id)?.status, 'completed');
    assert.equal(mgr.getJob(j3.id)?.status, 'completed');
    assert.equal(mgr.listJobs().length, 3);

    releaseActive();
    await new Promise((r) => setImmediate(r));
    assert.equal(mgr.getJob(j2.id), null);
    assert.equal(mgr.getJob(j3.id)?.status, 'completed');
    assert.equal(mgr.getJob(active.id)?.status, 'completed');
    assert.equal(mgr.listJobs().length, 2);
  });
});

describe('searchFiles', () => {
  let tmpDir;
  let root;
  let appRoot;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ssm-search-'));
    root = path.join(tmpDir, 'root');
    appRoot = path.join(root, 'protected-app');
    await fs.mkdir(appRoot, { recursive: true });
    await fs.mkdir(path.join(root, '.ssm-trash', 'id-1'), { recursive: true });
    await fs.mkdir(path.join(root, '.hidden-dir'), { recursive: true });
    await fs.mkdir(path.join(root, 'level1', 'level2', 'level3'), { recursive: true });

    await fs.writeFile(path.join(root, 'Laporan-2026.TXT'), 'hello');
    await fs.writeFile(path.join(root, '.laporan-secret.txt'), 'secret');
    await fs.writeFile(path.join(root, '.ssm-trash', 'id-1', 'laporan-trashed.txt'), 'trash');
    await fs.writeFile(path.join(root, '.hidden-dir', 'laporan-inside-hidden.txt'), 'hidden');
    await fs.writeFile(path.join(root, 'level1', 'laporan-1.txt'), '1');
    await fs.writeFile(path.join(root, 'level1', 'level2', 'laporan-2.txt'), '22');
    await fs.writeFile(path.join(root, 'level1', 'level2', 'level3', 'laporan-3.txt'), '333');
    await fs.writeFile(path.join(appRoot, 'laporan-app.txt'), 'protected');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('matches case-insensitively, skips .ssm-trash always, and skips dotfiles when showHidden is false', async () => {
    const res = await searchFiles({
      root,
      query: 'LAPORAN',
      appRoot,
      showHidden: false,
    });

    const names = res.results.map((r) => r.name).sort();
    assert.deepEqual(names, [
      'Laporan-2026.TXT',
      'laporan-1.txt',
      'laporan-2.txt',
      'laporan-3.txt',
      'laporan-app.txt',
    ]);
    assert.equal(res.truncated, false);

    const top = res.results.find((r) => r.name === 'Laporan-2026.TXT');
    assert.equal(top.parentPath, root);
    assert.equal(top.isDir, false);
    assert.equal(top.size, 5);
    assert.equal(top.ext, '.txt');
    assert.equal(typeof top.mtime, 'string');
    assert.equal(top.isProtected, false);
    assert.equal(typeof top.isSystem, 'boolean');

    const prot = res.results.find((r) => r.name === 'laporan-app.txt');
    assert.equal(prot.isProtected, true);

    const withHidden = await searchFiles({
      root,
      query: 'laporan',
      appRoot,
      showHidden: true,
    });
    const hiddenNames = withHidden.results.map((r) => r.name);
    assert.ok(hiddenNames.includes('.laporan-secret.txt'));
    assert.ok(hiddenNames.includes('laporan-inside-hidden.txt'));
    assert.ok(!hiddenNames.includes('laporan-trashed.txt'));
  });

  it('obeys maxResults and sets truncated flag accurately', async () => {
    const limited = await searchFiles({
      root,
      query: 'laporan',
      maxResults: 2,
      appRoot,
    });
    assert.equal(limited.results.length, 2);
    assert.equal(limited.truncated, true);

    const exact = await searchFiles({
      root,
      query: 'laporan',
      maxResults: 5,
      appRoot,
    });
    assert.equal(exact.results.length, 5);
    assert.equal(exact.truncated, false);
  });

  it('obeys maxDepth', async () => {
    const d0 = await searchFiles({ root, query: 'laporan', maxDepth: 0, appRoot });
    assert.deepEqual(d0.results.map((r) => r.name), ['Laporan-2026.TXT']);

    const d1 = await searchFiles({ root, query: 'laporan', maxDepth: 1, appRoot });
    assert.deepEqual(
      d1.results.map((r) => r.name).sort(),
      ['Laporan-2026.TXT', 'laporan-1.txt', 'laporan-app.txt'],
    );
  });

  it('skips missing/unreadable paths and avoids symlink/junction loops without throwing', async () => {
    const loopPath = path.join(root, 'level1', 'loop-to-root');
    try {
      await fs.symlink(root, loopPath, 'junction');
    } catch {
      // Ignore if environment disallows junction creation
    }

    const res = await searchFiles({
      root,
      query: 'laporan',
      maxDepth: 5,
      appRoot,
    });
    assert.ok(res.results.length >= 5);

    const missing = await searchFiles({
      root: path.join(tmpDir, 'does-not-exist'),
      query: 'anything',
      appRoot,
    });
    assert.deepEqual(missing, { results: [], truncated: false });
  });

  it('stops early when AbortSignal aborts', async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    const res1 = await searchFiles({
      root,
      query: 'laporan',
      signal: preAborted.signal,
      appRoot,
    });
    assert.deepEqual(res1, { results: [], truncated: true });

    // Populate many files and abort mid-search
    const manyDir = path.join(root, 'many');
    await fs.mkdir(manyDir, { recursive: true });
    for (let i = 0; i < 20; i += 1) {
      await fs.mkdir(path.join(manyDir, `dir-${i}`), { recursive: true });
      await fs.writeFile(path.join(manyDir, `dir-${i}`, `item-${i}.txt`), 'x');
    }
    const controller = new AbortController();
    // Schedule abort immediately after starting
    setImmediate(() => controller.abort());
    const res2 = await searchFiles({
      root,
      query: 'item',
      signal: controller.signal,
      appRoot,
    });
    assert.ok(res2.results.length <= 20);
    assert.equal(res2.truncated, true);
  });

  it('skips descending into heavy system/cache dirs unless searched directly', async () => {
    const nodeModules = path.join(root, 'node_modules');
    const recycleDir = path.join(root, '$RECYCLE.BIN');
    await fs.mkdir(nodeModules, { recursive: true });
    await fs.mkdir(recycleDir, { recursive: true });
    await fs.writeFile(path.join(nodeModules, 'laporan-pkg.txt'), 'pkg');
    await fs.writeFile(path.join(recycleDir, 'laporan-recycled.txt'), 'bin');

    const topRes = await searchFiles({ root, query: 'laporan', appRoot });
    const topNames = topRes.results.map((r) => r.name);
    assert.ok(!topNames.includes('laporan-pkg.txt'));
    assert.ok(!topNames.includes('laporan-recycled.txt'));

    // Searching directly inside node_modules still finds files inside it
    const directRes = await searchFiles({ root: nodeModules, query: 'laporan', appRoot });
    assert.deepEqual(directRes.results.map((r) => r.name), ['laporan-pkg.txt']);

    // Searching for the folder name itself still matches it
    const dirNameRes = await searchFiles({ root, query: 'node_modules', appRoot });
    assert.deepEqual(dirNameRes.results.map((r) => r.name), ['node_modules']);
  });
});
