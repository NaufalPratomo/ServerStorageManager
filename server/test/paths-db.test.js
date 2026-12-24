import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { loadConfig } from '../src/config.js';
import {
  PathError,
  normalizeWinPath,
  validateName,
  getDriveRoot,
  classifyPath,
  resolveUniqueName,
  ensureDir,
} from '../src/paths.js';
import { createDb } from '../src/db.js';

describe('loadConfig', () => {
  let tmpDir;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ssm-cfg-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('loads defaults when config.json is absent', () => {
    const cfg = loadConfig(tmpDir);
    assert.equal(cfg.host, '0.0.0.0');
    assert.equal(cfg.port, 3000);
    assert.equal(cfg.maxSearchResults, 500);
    assert.equal(cfg.maxTextPreviewBytes, 2097152);
    assert.equal(cfg.driveCacheMs, 15000);
    assert.equal(cfg.appRoot, path.resolve(tmpDir));
    assert.equal(cfg.dataDir, path.join(path.resolve(tmpDir), 'data'));
    assert.equal(cfg.dbPath, path.join(path.resolve(tmpDir), 'data', 'ssm.db'));
    assert.equal(cfg.publicDir, path.join(path.resolve(tmpDir), 'public'));
  });

  it('merges config.json and detects web/dist fallback vs public/', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'config.json'),
      JSON.stringify({ port: 9090, maxSearchResults: 250 }),
      'utf8',
    );
    const webDist = path.join(tmpDir, 'web', 'dist');
    await fs.mkdir(webDist, { recursive: true });

    let cfg = loadConfig(tmpDir);
    assert.equal(cfg.port, 9090);
    assert.equal(cfg.maxSearchResults, 250);
    assert.equal(cfg.host, '0.0.0.0');
    assert.equal(cfg.publicDir, webDist);

    const portablePublic = path.join(tmpDir, 'public');
    await fs.mkdir(portablePublic, { recursive: true });
    cfg = loadConfig(tmpDir);
    assert.equal(cfg.publicDir, portablePublic);
  });

  it('ignores blank or whitespace-only SSM_* env vars and non-object config.json arrays', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'config.json'),
      JSON.stringify({ port: 9090, maxSearchResults: 250, driveCacheMs: 5000 }),
      'utf8',
    );

    const prev = {
      SSM_PORT: process.env.SSM_PORT,
      SSM_MAX_SEARCH_RESULTS: process.env.SSM_MAX_SEARCH_RESULTS,
      SSM_DRIVE_CACHE_MS: process.env.SSM_DRIVE_CACHE_MS,
      SSM_HOST: process.env.SSM_HOST,
    };
    try {
      process.env.SSM_PORT = '   ';
      process.env.SSM_MAX_SEARCH_RESULTS = '';
      process.env.SSM_DRIVE_CACHE_MS = '\t';
      process.env.SSM_HOST = '  ';
      const cfg = loadConfig(tmpDir);
      assert.equal(cfg.port, 9090);
      assert.equal(cfg.maxSearchResults, 250);
      assert.equal(cfg.driveCacheMs, 5000);
      assert.equal(cfg.host, '0.0.0.0');
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }

    await fs.writeFile(path.join(tmpDir, 'config.json'), JSON.stringify([1, 2, 3]), 'utf8');
    const fallbackCfg = loadConfig(tmpDir);
    assert.equal(fallbackCfg.port, 3000);
  });
});

describe('normalizeWinPath & getDriveRoot', () => {
  it('normalizes valid Windows paths and bare drive letters', () => {
    assert.equal(normalizeWinPath('d:/folder/../data'), 'D:\\data');
    assert.equal(normalizeWinPath('c:'), 'C:\\');
    assert.equal(normalizeWinPath('C:'), 'C:\\');
    assert.equal(normalizeWinPath('e:/'), 'E:\\');
    assert.equal(normalizeWinPath('D:\\Data\\Sub\\'), 'D:\\Data\\Sub');
    assert.equal(getDriveRoot('d:/folder/file.txt'), 'D:\\');
    assert.equal(getDriveRoot('c:'), 'C:\\');
  });

  it('rejects null bytes, device paths, empty, and missing drive letters with PathError(400)', () => {
    const invalidInputs = [
      '',
      '   ',
      null,
      undefined,
      'D:\\file\0.txt',
      '\\\\.\\C:',
      '\\\\.\\PhysicalDrive0',
      '\\\\?\\Volume{abc}',
      '\\\\?\\C:\\Windows',
      '//./C:',
      '//?/Volume{abc}',
      '\\\\server\\share\\file.txt',
      'folder/sub',
      '../outside',
      '/etc/passwd',
      '\\Windows\\System32',
      'd:relative\\path',
      'D:\\bad<name>.txt',
      'D:\\bad:stream.txt',
      'C:\\ssm.\\data\\ssm.db',
      'C:\\ssm \\config.json',
      'C:\\Windows.\\System32',
      'D:\\.ssm-trash.\\abc',
    ];

    for (const bad of invalidInputs) {
      assert.throws(
        () => normalizeWinPath(bad),
        (err) => err instanceof PathError && err.status === 400,
        `expected PathError(400) for ${JSON.stringify(bad)}`,
      );
    }
  });
});

describe('classifyPath', () => {
  const opts = { appRoot: 'C:\\ssm', systemDrive: 'C:' };

  it('flags appRoot and nested paths as isProtected without prefix false positives', () => {
    const rootRes = classifyPath('c:\\ssm', opts);
    assert.equal(rootRes.isProtected, true);

    const nestedRes = classifyPath('c:\\ssm\\data\\ssm.db', opts);
    assert.equal(nestedRes.isProtected, true);

    const siblingRes = classifyPath('c:\\ssm2\\file.txt', opts);
    assert.equal(siblingRes.isProtected, false);
    assert.equal(siblingRes.isSystem, false);
    assert.equal(siblingRes.isTrashInternal, false);
  });

  it('flags OS system paths, all-drive system dirs, and drive roots as isSystem', () => {
    const systemPaths = [
      'C:\\',
      'C:\\Windows',
      'C:\\Windows\\System32',
      'C:\\Program Files',
      'C:\\Program Files (x86)',
      'C:\\ProgramData',
      'C:\\Recovery',
      'D:\\System Volume Information',
      'D:\\$Recycle.Bin',
      'D:\\',
    ];

    for (const p of systemPaths) {
      const res = classifyPath(p, opts);
      assert.equal(res.isSystem, true, `expected isSystem=true for ${p}`);
    }

    assert.equal(classifyPath('C:\\', opts).isDriveRoot, true);
    assert.equal(classifyPath('D:\\', opts).isDriveRoot, true);
    assert.equal(classifyPath('C:\\Windows', opts).isDriveRoot, false);
    assert.equal(classifyPath('D:\\Windows', opts).isSystem, false);
  });

  it('flags .ssm-trash and children as isTrashInternal', () => {
    assert.equal(classifyPath('D:\\.ssm-trash', opts).isTrashInternal, true);
    assert.equal(classifyPath('D:\\.SSM-TRASH\\abc-123\\file.txt', opts).isTrashInternal, true);
    assert.equal(classifyPath('D:\\.ssm-trash-other\\file.txt', opts).isTrashInternal, false);
  });

  it('leaves normal user paths unmarked', () => {
    const res = classifyPath('D:\\DataKantor\\laporan #1 (final).pdf', opts);
    assert.equal(res.normalized, 'D:\\DataKantor\\laporan #1 (final).pdf');
    assert.equal(res.isDriveRoot, false);
    assert.equal(res.isProtected, false);
    assert.equal(res.isSystem, false);
    assert.equal(res.isTrashInternal, false);
  });
});

describe('validateName', () => {
  it('rejects empty, dot segments, illegal chars, trailing dot/space, and reserved names', () => {
    const invalid = [
      '',
      '.',
      '..',
      'a/b',
      'a\\b',
      'a:b',
      'a<b>c',
      'a"b',
      'a|b',
      'a?b',
      'a*b',
      'file.',
      'file ',
      'CON',
      'con',
      'PRN',
      'AUX',
      'NUL',
      'nul.txt',
      'COM1.log',
      'COM9',
      'LPT1',
      'LPT9.tar.gz',
    ];

    for (const bad of invalid) {
      assert.throws(
        () => validateName(bad),
        (err) => err instanceof PathError && err.status === 400,
        `expected PathError(400) for ${JSON.stringify(bad)}`,
      );
    }
  });

  it('accepts spaces, Unicode, #, &, and %', () => {
    assert.equal(
      validateName('Laporan 2026 & Rekap #1 (100%).pdf'),
      'Laporan 2026 & Rekap #1 (100%).pdf',
    );
    assert.equal(validateName('Dokumen Keuangan — Q4'), 'Dokumen Keuangan — Q4');
  });
});

describe('resolveUniqueName', () => {
  let tmpDir;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ssm-uniq-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('returns original name when unused and appends (1), (2) when colliding', async () => {
    assert.equal(await resolveUniqueName(tmpDir, 'file.txt'), 'file.txt');

    await fs.writeFile(path.join(tmpDir, 'file.txt'), 'a');
    assert.equal(await resolveUniqueName(tmpDir, 'file.txt'), 'file (1).txt');

    await fs.writeFile(path.join(tmpDir, 'file (1).txt'), 'b');
    assert.equal(await resolveUniqueName(tmpDir, 'file.txt'), 'file (2).txt');
  });

  it('handles folders without extensions', async () => {
    assert.equal(await resolveUniqueName(tmpDir, 'Backup'), 'Backup');

    await fs.mkdir(path.join(tmpDir, 'Backup'));
    assert.equal(await resolveUniqueName(tmpDir, 'Backup'), 'Backup (1)');

    await fs.mkdir(path.join(tmpDir, 'Backup (1)'));
    assert.equal(await resolveUniqueName(tmpDir, 'Backup'), 'Backup (2)');
  });
});

describe('createDb', () => {
  let tmpDir;
  let store;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ssm-db-'));
    const dbPath = path.join(tmpDir, 'nested', 'data', 'ssm.db');
    store = createDb(dbPath);
  });

  afterEach(async () => {
    store?.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('creates parent directories and all 4 required tables', () => {
    const rows = store.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r) => r.name);

    assert.ok(rows.includes('favorites'));
    assert.ok(rows.includes('trash_items'));
    assert.ok(rows.includes('activity_logs'));
    assert.ok(rows.includes('recent_items'));
  });

  it('supports favorites CRUD with case-insensitive Windows deduplication preserving display path', () => {
    store.addFavorite({ path: 'D:\\Docs\\Report.pdf', name: 'Report.pdf', isDir: false });
    store.addFavorite({ path: 'd:\\docs\\report.pdf', name: 'Report.pdf', isDir: false });

    const list = store.listFavorites();
    assert.equal(list.length, 1);
    assert.equal(list[0].path, 'D:\\Docs\\Report.pdf');
    assert.equal(list[0].isDir, false);
    assert.equal(store.isFavorite('D:\\DOCS\\REPORT.PDF'), true);
    assert.equal(store.isFavorite('D:\\Other\\file.txt'), false);

    store.removeFavorite('d:\\docs\\report.pdf');
    assert.equal(store.listFavorites().length, 0);
    assert.equal(store.isFavorite('D:\\Docs\\Report.pdf'), false);
  });

  it('supports trash_items CRUD and ordering', () => {
    store.addTrashItem({
      id: 't1',
      originalPath: 'D:\\A.txt',
      trashPath: 'D:\\.ssm-trash\\t1',
      name: 'A.txt',
      isDir: false,
      size: 120,
      drive: 'D:\\',
      deletedAt: '2026-12-24T01:00:00.000Z',
    });
    store.addTrashItem({
      id: 't2',
      originalPath: 'D:\\B',
      trashPath: 'D:\\.ssm-trash\\t2',
      name: 'B',
      isDir: true,
      size: 0,
      drive: 'D:\\',
      deletedAt: '2026-12-24T02:00:00.000Z',
    });

    const items = store.listTrashItems();
    assert.equal(items.length, 2);
    assert.equal(items[0].id, 't2');
    assert.equal(items[1].id, 't1');

    assert.equal(store.getTrashItem('t1').originalPath, 'D:\\A.txt');
    assert.equal(store.getTrashItem('missing'), null);

    store.deleteTrashItem('t2');
    assert.equal(store.listTrashItems().length, 1);

    store.clearTrashItems();
    assert.equal(store.listTrashItems().length, 0);
  });

  it('supports activity_logs ordering and limit', () => {
    store.logActivity({ action: 'upload', path: 'D:\\1.txt', detail: 'a', clientIp: '10.0.0.1' });
    store.logActivity({ action: 'rename', path: 'D:\\2.txt', detail: 'b', clientIp: '10.0.0.2' });
    store.logActivity({ action: 'delete', path: 'D:\\3.txt', detail: 'c', clientIp: '10.0.0.3' });

    const top2 = store.listActivity(2);
    assert.equal(top2.length, 2);
    assert.equal(top2[0].action, 'delete');
    assert.equal(top2[0].clientIp, '10.0.0.3');
    assert.equal(top2[1].action, 'rename');
  });

  it('supports recent_items case-insensitive deduplication and ordering', () => {
    store.touchRecent({
      path: 'D:\\Projects\\Spec.md',
      name: 'Spec.md',
      isDir: false,
      lastAction: 'preview',
      accessedAt: '2026-12-24T01:00:00.000Z',
    });
    store.touchRecent({
      path: 'D:\\Music\\Track.mp3',
      name: 'Track.mp3',
      isDir: false,
      lastAction: 'download',
      accessedAt: '2026-12-24T02:00:00.000Z',
    });
    store.touchRecent({
      path: 'd:\\projects\\spec.md',
      name: 'Spec.md',
      isDir: false,
      lastAction: 'download',
      accessedAt: '2026-12-24T03:00:00.000Z',
    });

    const recent = store.listRecent(10);
    assert.equal(recent.length, 2);
    assert.equal(recent[0].path, 'D:\\Projects\\Spec.md');
    assert.equal(recent[0].lastAction, 'download');
    assert.equal(recent[1].path, 'D:\\Music\\Track.mp3');
  });
});

describe('ensureDir', () => {
  it('succeeds on existing Windows drive root without calling mkdir', async () => {
    const sysDrive = getDriveRoot(process.env.SystemDrive || 'C:\\');
    await ensureDir(sysDrive);
  });

  it('creates missing nested directories and rejects file paths', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ssm-ensuredir-'));
    try {
      const nested = path.join(tmpDir, 'a', 'b');
      await ensureDir(nested);
      assert.equal((await fs.stat(nested)).isDirectory(), true);
      await ensureDir(nested);

      const filePath = path.join(tmpDir, 'plain.txt');
      await fs.writeFile(filePath, 'ok', 'utf8');
      await assert.rejects(
        () => ensureDir(filePath),
        (err) => err instanceof PathError && err.status === 400,
      );
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
