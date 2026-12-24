import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { parseCimDriveOutput, createDriveService } from '../src/drives.js';
import {
  computeSize,
  moveToTrash,
  restoreFromTrash,
  deleteTrashPermanently,
  emptyTrash,
} from '../src/trash.js';
import { PathError } from '../src/paths.js';
import { createDb } from '../src/db.js';

describe('parseCimDriveOutput', () => {
  it('parses single-object JSON and maps DriveType fields', () => {
    const json = JSON.stringify({
      DeviceID: 'c:',
      VolumeName: 'OS',
      DriveType: 3,
      Size: 1000,
      FreeSpace: 250,
      FileSystem: 'NTFS',
    });

    const drives = parseCimDriveOutput(json);
    assert.equal(drives.length, 1);
    assert.deepEqual(drives[0], {
      id: 'C:\\',
      letter: 'C',
      name: 'OS',
      type: 'fixed',
      fileSystem: 'NTFS',
      total: 1000,
      free: 250,
      used: 750,
      readOnly: false,
      offline: false,
    });
  });

  it('parses array JSON, strips UTF-8 BOM, maps types 2/3/4/5, and clamps used', () => {
    const payload = [
      {
        DeviceID: 'D:',
        VolumeName: 'Data',
        DriveType: 3,
        Size: 500,
        FreeSpace: 700,
        FileSystem: 'NTFS',
      },
      {
        DeviceID: 'E:',
        VolumeName: 'USB',
        DriveType: 2,
        Size: 100,
        FreeSpace: 40,
        FileSystem: 'FAT32',
      },
      {
        DeviceID: 'Z:',
        VolumeName: 'Share',
        DriveType: 4,
        Size: 2000,
        FreeSpace: 500,
        FileSystem: 'NTFS',
      },
      {
        DeviceID: 'F:',
        VolumeName: null,
        DriveType: 5,
        Size: null,
        FreeSpace: null,
        FileSystem: null,
      },
      {
        DeviceID: 'R:',
        VolumeName: 'RamDisk',
        DriveType: 6,
        Size: 100,
        FreeSpace: 100,
        FileSystem: 'FAT',
      },
    ];

    const drives = parseCimDriveOutput(`\uFEFF  ${JSON.stringify(payload)} \r\n`);
    assert.equal(drives.length, 4);

    const byLetter = new Map(drives.map((d) => [d.letter, d]));
    assert.equal(byLetter.get('D').type, 'fixed');
    assert.equal(byLetter.get('D').used, 0);
    assert.equal(byLetter.get('E').type, 'removable');
    assert.equal(byLetter.get('E').used, 60);
    assert.equal(byLetter.get('Z').type, 'network');
    assert.equal(byLetter.get('Z').readOnly, false);
    assert.equal(byLetter.get('F').type, 'optical');
    assert.equal(byLetter.get('F').readOnly, true);
    assert.equal(byLetter.get('F').name, '');
    assert.equal(byLetter.get('F').fileSystem, '');
    assert.equal(byLetter.get('F').total, 0);
    assert.equal(byLetter.get('F').free, 0);
    assert.equal(byLetter.get('F').used, 0);
    assert.equal(byLetter.has('R'), false);
  });

  it('returns empty array for empty, null, or malformed JSON', () => {
    assert.deepEqual(parseCimDriveOutput(''), []);
    assert.deepEqual(parseCimDriveOutput('   '), []);
    assert.deepEqual(parseCimDriveOutput('null'), []);
    assert.deepEqual(parseCimDriveOutput('{bad json'), []);
  });
});

describe('createDriveService', () => {
  it('caches results for cacheMs and bypasses cache on forceRefresh', async () => {
    let calls = 0;
    const svc = createDriveService({
      cacheMs: 5000,
      execFn: async () => {
        calls += 1;
        return JSON.stringify([
          {
            DeviceID: 'C:',
            VolumeName: `Run-${calls}`,
            DriveType: 3,
            Size: 1000,
            FreeSpace: 400,
            FileSystem: 'NTFS',
          },
        ]);
      },
    });

    const first = await svc.listDrives();
    const second = await svc.listDrives();
    assert.equal(calls, 1);
    assert.equal(first[0].name, 'Run-1');
    assert.equal(second[0].name, 'Run-1');

    const refreshed = await svc.listDrives(true);
    assert.equal(calls, 2);
    assert.equal(refreshed[0].name, 'Run-2');
  });

  it('falls back to probeFn when execFn throws', async () => {
    let probed = false;
    const svc = createDriveService({
      cacheMs: 1000,
      execFn: async () => {
        throw new Error('PowerShell timeout');
      },
      probeFn: async () => {
        probed = true;
        return [
          {
            id: 'D:\\',
            letter: 'D',
            name: '',
            type: 'fixed',
            fileSystem: '',
            total: 2048,
            free: 1024,
            used: 1024,
            readOnly: false,
            offline: false,
          },
        ];
      },
    });

    const drives = await svc.listDrives();
    assert.equal(probed, true);
    assert.equal(drives.length, 1);
    assert.equal(drives[0].id, 'D:\\');

    const info = await svc.getDriveInfo('d:/projects/file.txt');
    assert.equal(info?.letter, 'D');
    assert.equal(await svc.getDriveInfo('E:\\missing'), null);
  });

  it('marks inaccessible network drives offline without throwing', async () => {
    const svc = createDriveService({
      cacheMs: 0,
      execFn: async () =>
        JSON.stringify([
          {
            DeviceID: 'C:',
            VolumeName: 'System',
            DriveType: 3,
            Size: 1000,
            FreeSpace: 500,
            FileSystem: 'NTFS',
          },
          {
            DeviceID: 'Q:',
            VolumeName: 'OfflineShare',
            DriveType: 4,
            Size: 5000,
            FreeSpace: 1000,
            FileSystem: 'NTFS',
          },
        ]),
    });

    const drives = await svc.listDrives();
    const qDrive = drives.find((d) => d.letter === 'Q');
    assert.ok(qDrive);
    assert.equal(qDrive.type, 'network');
    assert.equal(qDrive.offline, true);

    const cDrive = drives.find((d) => d.letter === 'C');
    assert.equal(cDrive.offline, false);
  });

  it('falls back to probeFn when execFn returns empty or malformed output', async () => {
    for (const badOutput of ['', '   ', 'null', '{invalid json', '[]']) {
      let probed = false;
      const svc = createDriveService({
        cacheMs: 0,
        execFn: async () => badOutput,
        probeFn: async () => {
          probed = true;
          return [
            {
              id: 'D:\\',
              letter: 'D',
              name: 'Fallback',
              type: 'fixed',
              fileSystem: 'NTFS',
              total: 100,
              free: 50,
              used: 50,
              readOnly: false,
              offline: false,
            },
          ];
        },
      });

      const drives = await svc.listDrives();
      assert.equal(probed, true, `expected fallback for ${JSON.stringify(badOutput)}`);
      assert.equal(drives[0].name, 'Fallback');
    }
  });

  it('does not let an older in-flight listDrives overwrite a newer forceRefresh cache', async () => {
    let resolveFirst;
    let resolveSecond;
    let call = 0;

    const svc = createDriveService({
      cacheMs: 60000,
      execFn: () => {
        call += 1;
        if (call === 1) {
          return new Promise((resolve) => {
            resolveFirst = resolve;
          });
        }
        return new Promise((resolve) => {
          resolveSecond = resolve;
        });
      },
    });

    const p1 = svc.listDrives();
    const p2 = svc.listDrives(true);

    resolveSecond(
      JSON.stringify([
        {
          DeviceID: 'C:',
          VolumeName: 'New',
          DriveType: 3,
          Size: 100,
          FreeSpace: 50,
          FileSystem: 'NTFS',
        },
      ]),
    );
    const secondRes = await p2;
    assert.equal(secondRes[0].name, 'New');

    resolveFirst(
      JSON.stringify([
        {
          DeviceID: 'C:',
          VolumeName: 'Old',
          DriveType: 3,
          Size: 100,
          FreeSpace: 50,
          FileSystem: 'NTFS',
        },
      ]),
    );
    await p1;

    const cached = await svc.listDrives();
    assert.equal(cached[0].name, 'New');
  });
});

describe('computeSize & trash operations', () => {
  let tmpDir;
  let workDir;
  let trashRoot;
  let appRoot;
  let db;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ssm-trash-'));
    workDir = path.join(tmpDir, 'work');
    trashRoot = path.join(tmpDir, '.ssm-trash');
    appRoot = path.join(tmpDir, 'app');
    await fs.mkdir(workDir, { recursive: true });
    await fs.mkdir(appRoot, { recursive: true });
    db = createDb(':memory:');
  });

  afterEach(async () => {
    db?.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('computeSize returns exact sizes for files, nested dirs, and 0 for missing path', async () => {
    const filePath = path.join(workDir, 'a.bin');
    await fs.writeFile(filePath, Buffer.alloc(128, 1));
    assert.equal(await computeSize(filePath), 128);

    const nested = path.join(workDir, 'dir', 'sub');
    await fs.mkdir(nested, { recursive: true });
    await fs.writeFile(path.join(workDir, 'dir', 'b.txt'), 'hello');
    await fs.writeFile(path.join(nested, 'c.txt'), 'world!!');
    assert.equal(await computeSize(path.join(workDir, 'dir')), 12);

    assert.equal(await computeSize(path.join(workDir, 'does-not-exist')), 0);
  });

  it('moveToTrash moves file and nested folder, records size and originalPath', async () => {
    const filePath = path.join(workDir, 'laporan.txt');
    await fs.writeFile(filePath, '1234567890');

    const fileRec = await moveToTrash(filePath, {
      db,
      appRoot,
      trashRootOverride: trashRoot,
    });

    assert.equal(fileRec.originalPath, path.win32.normalize(filePath));
    assert.equal(fileRec.name, 'laporan.txt');
    assert.equal(fileRec.isDir, false);
    assert.equal(fileRec.size, 10);
    assert.equal(path.dirname(fileRec.trashPath), trashRoot);
    assert.equal(await fs.readFile(fileRec.trashPath, 'utf8'), '1234567890');
    await assert.rejects(() => fs.lstat(filePath), { code: 'ENOENT' });

    const dirPath = path.join(workDir, 'projek');
    await fs.mkdir(path.join(dirPath, 'nested'), { recursive: true });
    await fs.writeFile(path.join(dirPath, 'nested', 'data.bin'), Buffer.alloc(64, 2));

    const dirRec = await moveToTrash(dirPath, {
      db,
      appRoot,
      trashRootOverride: trashRoot,
    });

    assert.equal(dirRec.isDir, true);
    assert.equal(dirRec.size, 64);
    assert.equal(dirRec.name, 'projek');
    await assert.rejects(() => fs.lstat(dirPath), { code: 'ENOENT' });
    const trashedStat = await fs.lstat(path.join(dirRec.trashPath, 'nested', 'data.bin'));
    assert.equal(trashedStat.size, 64);

    assert.equal(db.listTrashItems().length, 2);
  });

  it('moveToTrash rejects isProtected paths, drive roots, and junctions into appRoot', async () => {
    const protectedFile = path.join(appRoot, 'config.json');
    await fs.writeFile(protectedFile, '{}');

    await assert.rejects(
      () => moveToTrash(appRoot, { db, appRoot, trashRootOverride: trashRoot }),
      (err) => err instanceof PathError && err.status === 403,
    );
    await assert.rejects(
      () => moveToTrash(protectedFile, { db, appRoot, trashRootOverride: trashRoot }),
      (err) => err instanceof PathError && err.status === 403,
    );
    await assert.rejects(
      () => moveToTrash('C:\\', { db, appRoot, trashRootOverride: trashRoot }),
      (err) => err instanceof PathError && err.status === 400,
    );

    const junctionPath = path.join(workDir, 'link-to-app');
    let created = false;
    try {
      await fs.symlink(appRoot, junctionPath, 'junction');
      created = true;
    } catch {
      // Skip symlink assertion if OS disallows creating junctions
    }
    if (created) {
      await assert.rejects(
        () => moveToTrash(junctionPath, { db, appRoot, trashRootOverride: trashRoot }),
        (err) => err instanceof PathError && err.status === 403,
      );
    }
  });

  it('moveToTrash rejects ancestors of appRoot (lexical & junction) and .ssm-trash internals', async () => {
    // tmpDir is a strict ancestor of appRoot
    await assert.rejects(
      () => moveToTrash(tmpDir, { db, appRoot, trashRootOverride: trashRoot }),
      (err) => err instanceof PathError && err.status === 403,
    );

    // Junction pointing to a strict ancestor of appRoot
    const parentHolder = path.join(tmpDir, 'holder');
    const nestedApp = path.join(parentHolder, 'app');
    await fs.mkdir(nestedApp, { recursive: true });
    const ancestorLink = path.join(workDir, 'link-to-parent');
    let created = false;
    try {
      await fs.symlink(parentHolder, ancestorLink, 'junction');
      created = true;
    } catch {
      // Skip symlink assertion if OS disallows creating junctions
    }
    if (created) {
      await assert.rejects(
        () => moveToTrash(ancestorLink, { db, appRoot: nestedApp, trashRootOverride: trashRoot }),
        (err) => err instanceof PathError && err.status === 403,
      );
    }

    await assert.rejects(
      () => moveToTrash('D:\\.ssm-trash', { db, appRoot, trashRootOverride: trashRoot }),
      (err) => err instanceof PathError && err.status === 400,
    );
    await assert.rejects(
      () => moveToTrash('D:\\.ssm-trash\\some-id\\file.txt', { db, appRoot, trashRootOverride: trashRoot }),
      (err) => err instanceof PathError && err.status === 400,
    );
  });

  it('moveToTrash rolls back moved file if DB insert fails', async () => {
    const filePath = path.join(workDir, 'rollback.txt');
    await fs.writeFile(filePath, 'keep me');

    const failingDb = {
      addTrashItem() {
        throw new Error('DB write failed');
      },
    };

    await assert.rejects(
      () => moveToTrash(filePath, { db: failingDb, appRoot, trashRootOverride: trashRoot }),
      /DB write failed/,
    );

    assert.equal(await fs.readFile(filePath, 'utf8'), 'keep me');
    const trashedEntries = await fs.readdir(trashRoot);
    assert.equal(trashedEntries.length, 0);
  });

  it('restoreFromTrash checks existing ancestor before mkdir when junction points into appRoot', async () => {
    const junctionPath = path.join(workDir, 'parent-link');
    let created = false;
    try {
      await fs.symlink(appRoot, junctionPath, 'junction');
      created = true;
    } catch {
      // Skip symlink assertion if OS disallows creating junctions
    }
    if (!created) {
      return;
    }

    const srcFile = path.join(workDir, 'victim.txt');
    await fs.writeFile(srcFile, 'data');
    const rec = await moveToTrash(srcFile, { db, appRoot, trashRootOverride: trashRoot });

    // Point a custom DB record's originalPath through the junction into a non-existent subdir
    const targetSub = path.join(junctionPath, 'should-not-exist');
    const fakeDb = {
      getTrashItem: (id) =>
        id === rec.id
          ? { ...rec, originalPath: path.join(targetSub, 'victim.txt') }
          : null,
      deleteTrashItem: (id) => db.deleteTrashItem(id),
    };

    await assert.rejects(
      () => restoreFromTrash(rec.id, { db: fakeDb, appRoot }),
      (err) => err instanceof PathError && err.status === 403,
    );
    await assert.rejects(
      () => fs.lstat(path.join(appRoot, 'should-not-exist')),
      { code: 'ENOENT' },
    );
  });

  it('restoreFromTrash restores to original path, creates missing parents, and auto-renames on conflict', async () => {
    const parent = path.join(workDir, 'a', 'b');
    await fs.mkdir(parent, { recursive: true });
    const filePath = path.join(parent, 'note.txt');
    await fs.writeFile(filePath, 'original');

    const rec = await moveToTrash(filePath, {
      db,
      appRoot,
      trashRootOverride: trashRoot,
    });
    await fs.rm(path.join(workDir, 'a'), { recursive: true, force: true });

    const restored = await restoreFromTrash(rec.id, { db, appRoot });
    assert.equal(restored.renamed, false);
    assert.equal(restored.restoredPath, filePath);
    assert.equal(await fs.readFile(filePath, 'utf8'), 'original');
    assert.equal(db.getTrashItem(rec.id), null);

    // Trash another copy and occupy original path to force auto-rename
    const rec2 = await moveToTrash(filePath, {
      db,
      appRoot,
      trashRootOverride: trashRoot,
    });
    await fs.writeFile(filePath, 'occupying');

    const restored2 = await restoreFromTrash(rec2.id, { db, appRoot });
    assert.equal(restored2.renamed, true);
    assert.equal(restored2.restoredPath, path.join(parent, 'note (1).txt'));
    assert.equal(await fs.readFile(filePath, 'utf8'), 'occupying');
    assert.equal(await fs.readFile(restored2.restoredPath, 'utf8'), 'original');
  });

  it('deleteTrashPermanently deletes disk item and DB record', async () => {
    const filePath = path.join(workDir, 'temp.txt');
    await fs.writeFile(filePath, 'bye');

    const rec = await moveToTrash(filePath, {
      db,
      appRoot,
      trashRootOverride: trashRoot,
    });

    await deleteTrashPermanently(rec.id, { db });
    assert.equal(db.getTrashItem(rec.id), null);
    await assert.rejects(() => fs.lstat(rec.trashPath), { code: 'ENOENT' });

    await assert.rejects(
      () => deleteTrashPermanently('missing-id', { db }),
      (err) => err instanceof PathError && err.status === 404,
    );
  });

  it('emptyTrash deletes all valid items and reports partial errors without aborting', async () => {
    const f1 = path.join(workDir, 'one.txt');
    const f2 = path.join(workDir, 'two.txt');
    await fs.writeFile(f1, '1');
    await fs.writeFile(f2, '2');

    await moveToTrash(f1, { db, appRoot, trashRootOverride: trashRoot });
    await moveToTrash(f2, { db, appRoot, trashRootOverride: trashRoot });

    // Inject a record whose path triggers a deterministic fs.rm failure
    db.addTrashItem({
      id: 'bad-item',
      originalPath: path.join(workDir, 'bad.txt'),
      trashPath: `${path.join(trashRoot, 'bad')}\0invalid`,
      name: 'bad.txt',
      isDir: false,
      size: 1,
      drive: 'C:\\',
      deletedAt: '2026-12-24T03:00:00.000Z',
    });

    const summary = await emptyTrash({ db });
    assert.equal(summary.deleted, 2);
    assert.equal(summary.errors.length, 1);
    assert.equal(summary.errors[0].id, 'bad-item');
    assert.ok(summary.errors[0].message.length > 0);
    assert.equal(db.listTrashItems().length, 1);
  });
});
