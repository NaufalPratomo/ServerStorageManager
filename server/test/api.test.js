import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { guardMutationPath } from '../src/http.js';
import { createApp } from '../src/index.js';

function requestRaw(baseUrl, method, urlPath, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, baseUrl);
    const req = http.request(
      url,
      { method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            buffer: Buffer.concat(chunks),
            text() {
              return Buffer.concat(chunks).toString('utf8');
            },
            json() {
              return JSON.parse(Buffer.concat(chunks).toString('utf8'));
            },
          });
        });
      },
    );
    req.on('error', reject);
    if (body !== undefined) {
      req.write(body);
    }
    req.end();
  });
}

async function requestJson(baseUrl, method, urlPath, jsonBody) {
  const headers = {};
  let body;
  if (jsonBody !== undefined) {
    body = Buffer.from(JSON.stringify(jsonBody), 'utf8');
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = String(body.length);
  }
  const res = await requestRaw(baseUrl, method, urlPath, { headers, body });
  return {
    status: res.status,
    headers: res.headers,
    body: res.buffer.length ? res.json() : null,
  };
}

function buildMultipart(parts, boundary = '----SsmTestBoundary7MA4YWxkTrZu0gW') {
  const chunks = [];
  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`, 'utf8'));
    if (part.filename !== undefined) {
      chunks.push(
        Buffer.from(
          `Content-Disposition: form-data; name="${part.name}"; filename="${part.filename}"\r\n` +
            `Content-Type: ${part.contentType || 'application/octet-stream'}\r\n\r\n`,
          'utf8',
        ),
      );
      chunks.push(Buffer.isBuffer(part.data) ? part.data : Buffer.from(part.data, 'utf8'));
      chunks.push(Buffer.from('\r\n', 'utf8'));
    } else {
      chunks.push(
        Buffer.from(`Content-Disposition: form-data; name="${part.name}"\r\n\r\n${part.value}\r\n`, 'utf8'),
      );
    }
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    boundary,
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(chunks),
  };
}

async function waitForJob(baseUrl, jobId, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await requestJson(baseUrl, 'GET', `/api/jobs/${jobId}`);
    if (res.status === 200 && ['completed', 'failed', 'cancelled'].includes(res.body.job.status)) {
      return res.body.job;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Job ${jobId} did not finish within ${timeoutMs}ms`);
}

describe('Server Storage Manager API', () => {
  let tempRoot;
  let workspaceDir;
  let appRootDir;
  let appAncestorDir;
  let trashRoot;
  let publicDir;
  let systemDir;
  let ctx;
  let server;
  let baseUrl;
  let systemDrive;

  before(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ssm-api-test-'));
    workspaceDir = path.join(tempRoot, 'workspace');
    appAncestorDir = path.join(tempRoot, 'app-ancestor');
    appRootDir = path.join(appAncestorDir, 'ssm-app');
    trashRoot = path.join(tempRoot, 'trash-store');
    publicDir = path.join(tempRoot, 'public');
    systemDrive = path.win32.parse(tempRoot).root.slice(0, 3);
    // For system path testing, we use a fake Windows folder under systemDrive ONLY for 409 validation (never mutating OS files)
    systemDir = path.win32.join(systemDrive, 'Windows', 'System32');

    await fs.mkdir(workspaceDir, { recursive: true });
    await fs.mkdir(appRootDir, { recursive: true });
    await fs.mkdir(trashRoot, { recursive: true });
    await fs.mkdir(publicDir, { recursive: true });
    await fs.writeFile(path.join(appRootDir, 'secret.txt'), 'protected');
    await fs.writeFile(path.join(publicDir, 'index.html'), '<!doctype html><html><body>SSM SPA</body></html>');

    const mockDriveService = {
      async listDrives(refresh) {
        return [
          {
            id: systemDrive,
            letter: systemDrive[0],
            name: refresh ? 'RefreshedDrive' : 'TestDrive',
            type: 'fixed',
            fileSystem: 'NTFS',
            total: 1000000000,
            free: 500000000,
            used: 500000000,
            readOnly: false,
            offline: false,
          },
        ];
      },
      async getDriveInfo(p) {
        const root = path.win32.parse(p).root.toUpperCase();
        if (root === systemDrive.toUpperCase()) {
          return {
            id: systemDrive,
            letter: systemDrive[0],
            name: 'TestDrive',
            type: 'fixed',
            fileSystem: 'NTFS',
            total: 1000000000,
            free: 500000000,
            used: 500000000,
            readOnly: false,
            offline: false,
          };
        }
        return null;
      },
    };

    ctx = createApp({
      config: {
        host: '127.0.0.1',
        port: 0,
        maxSearchResults: 100,
        maxTextPreviewBytes: 64,
        driveCacheMs: 15000,
        appRoot: appRootDir,
        dataDir: path.join(tempRoot, 'data'),
        dbPath: ':memory:',
        publicDir,
      },
      driveService: mockDriveService,
      trashRootOverride: trashRoot,
      systemDrive,
    });

    await new Promise((resolve) => {
      server = ctx.app.listen(0, '127.0.0.1', resolve);
    });
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    ctx.close();
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('GET /api/health and GET /api/drives', async () => {
    const health = await requestJson(baseUrl, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);
    assert.equal(typeof health.body.uptime, 'number');

    const drives = await requestJson(baseUrl, 'GET', '/api/drives?refresh=1');
    assert.equal(drives.status, 200);
    assert.equal(Array.isArray(drives.body.drives), true);
    assert.equal(drives.body.drives[0].name, 'RefreshedDrive');
    assert.equal(typeof drives.body.server.hostname, 'string');
    assert.equal(typeof drives.body.server.platform, 'string');
    assert.equal(Array.isArray(drives.body.server.ips), true);
    assert.equal(drives.body.server.appRoot, appRootDir);
  });

  it('serves SPA fallback without Express 5 wildcard crash', async () => {
    const spa = await requestRaw(baseUrl, 'GET', '/some/deep/spa/route');
    assert.equal(spa.status, 200);
    assert.match(spa.text(), /SSM SPA/);

    const missingApi = await requestJson(baseUrl, 'GET', '/api/does-not-exist');
    assert.equal(missingApi.status, 404);
  });

  it('supports folder CRUD, listing sort, hides .ssm-trash & .ssm-part-*, and returns info', async () => {
    const folderA = await requestJson(baseUrl, 'POST', '/api/files/folder', {
      parentPath: workspaceDir,
      name: 'Alpha',
    });
    assert.equal(folderA.status, 201);
    assert.equal(folderA.body.name, 'Alpha');

    const folderZ = await requestJson(baseUrl, 'POST', '/api/files/folder', {
      parentPath: workspaceDir,
      name: 'Zeta',
    });
    assert.equal(folderZ.status, 201);

    await fs.writeFile(path.join(workspaceDir, 'b.txt'), 'bb');
    await fs.writeFile(path.join(workspaceDir, 'a.txt'), 'aaaa');
    await fs.mkdir(path.join(workspaceDir, '.ssm-trash'), { recursive: true });
    await fs.writeFile(path.join(workspaceDir, '.ssm-part-orphan'), 'partial');
    await fs.writeFile(path.join(workspaceDir, '.hidden'), 'dot');

    const listAsc = await requestJson(
      baseUrl,
      'GET',
      `/api/files?path=${encodeURIComponent(workspaceDir)}&sort=name&dir=asc`,
    );
    assert.equal(listAsc.status, 200);
    assert.equal(listAsc.body.isDriveRoot, false);
    const names = listAsc.body.items.map((i) => i.name);
    assert.deepEqual(names, ['Alpha', 'Zeta', 'a.txt', 'b.txt']);
    assert.equal(names.includes('.ssm-trash'), false);
    assert.equal(names.includes('.ssm-part-orphan'), false);
    assert.equal(names.includes('.hidden'), false);

    const listSizeDesc = await requestJson(
      baseUrl,
      'GET',
      `/api/files?path=${encodeURIComponent(workspaceDir)}&sort=size&dir=desc`,
    );
    const fileNames = listSizeDesc.body.items.filter((i) => !i.isDir).map((i) => i.name);
    assert.deepEqual(fileNames, ['a.txt', 'b.txt']);

    const info = await requestJson(
      baseUrl,
      'GET',
      `/api/files/info?path=${encodeURIComponent(workspaceDir)}`,
    );
    assert.equal(info.status, 200);
    assert.equal(info.body.isDir, true);
    assert.equal(typeof info.body.childCount, 'number');

    const renamed = await requestJson(baseUrl, 'POST', '/api/files/rename', {
      path: folderZ.body.path,
      newName: 'Beta',
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.name, 'Beta');
  });

  it('blocks protected appRoot and ancestor mutations with 403', async () => {
    const mkdirProt = await requestJson(baseUrl, 'POST', '/api/files/folder', {
      parentPath: appRootDir,
      name: 'hack',
    });
    assert.equal(mkdirProt.status, 403);

    const delProt = await requestJson(baseUrl, 'POST', '/api/files/delete', {
      paths: [path.join(appRootDir, 'secret.txt')],
      permanent: true,
    });
    assert.equal(delProt.status, 403);

    const renameAncestor = await requestJson(baseUrl, 'POST', '/api/files/rename', {
      path: appAncestorDir,
      newName: 'renamed-ancestor',
    });
    assert.equal(renameAncestor.status, 403);

    const moveAncestor = await requestJson(baseUrl, 'POST', '/api/files/move', {
      paths: [appAncestorDir],
      destinationDir: workspaceDir,
    });
    assert.equal(moveAncestor.status, 403);

    const delAncestorPerm = await requestJson(baseUrl, 'POST', '/api/files/delete', {
      paths: [appAncestorDir],
      permanent: true,
    });
    assert.equal(delAncestorPerm.status, 403);

    const copyOverwriteAncestor = await requestJson(baseUrl, 'POST', '/api/files/copy', {
      paths: [appAncestorDir],
      destinationDir: workspaceDir,
      conflict: 'overwrite',
    });
    assert.equal(copyOverwriteAncestor.status, 403);
  });

  it('requires confirmSystem for isSystem paths (409)', async () => {
    const res = await requestJson(baseUrl, 'POST', '/api/files/folder', {
      parentPath: systemDir,
      name: 'should-warn',
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.requiresConfirm, true);
    assert.equal(res.body.reason, 'system');

    const delSys = await requestJson(baseUrl, 'POST', '/api/files/delete', {
      paths: [path.win32.join(systemDir, 'notepad.exe')],
      permanent: false,
    });
    assert.equal(delSys.status, 409);
    assert.equal(delSys.body.requiresConfirm, true);
    assert.equal(delSys.body.reason, 'system');

    const uploadSys = await requestRaw(
      baseUrl,
      'POST',
      `/api/files/upload?targetPath=${encodeURIComponent(systemDir)}`,
      { headers: { 'Content-Type': 'multipart/form-data; boundary=abc' }, body: '' },
    );
    assert.equal(uploadSys.status, 409);
    assert.equal(uploadSys.json().requiresConfirm, true);
  });

  it('handles multipart upload with nested relativePath, special chars, conflict policies, and traversal rejection', async () => {
    const uploadDir = path.join(workspaceDir, 'uploads');
    await fs.mkdir(uploadDir, { recursive: true });

    const mp = buildMultipart([
      { name: 'relativePath', value: 'sub folder/my file #1 & 2%.txt' },
      { name: 'file', filename: 'my file #1 & 2%.txt', data: 'hello v1' },
      { name: 'relativePath', value: '../evil.txt' },
      { name: 'file', filename: 'evil.txt', data: 'nope' },
    ]);

    const res1 = await requestRaw(
      baseUrl,
      'POST',
      `/api/files/upload?targetPath=${encodeURIComponent(uploadDir)}&conflict=rename`,
      {
        headers: {
          'Content-Type': mp.contentType,
          'Content-Length': String(mp.body.length),
        },
        body: mp.body,
      },
    );
    assert.equal(res1.status, 200);
    const body1 = res1.json();
    assert.equal(body1.uploaded.length, 1);
    assert.equal(body1.errors.length, 1);
    const uploadedPath = body1.uploaded[0].path;
    assert.equal(await fs.readFile(uploadedPath, 'utf8'), 'hello v1');
    await assert.rejects(() => fs.stat(path.join(workspaceDir, 'evil.txt')));

    // conflict=skip
    const mpSkip = buildMultipart([
      { name: 'relativePath', value: 'sub folder/my file #1 & 2%.txt' },
      { name: 'file', filename: 'my file #1 & 2%.txt', data: 'hello skip' },
    ]);
    const resSkip = await requestRaw(
      baseUrl,
      'POST',
      `/api/files/upload?targetPath=${encodeURIComponent(uploadDir)}&conflict=skip`,
      {
        headers: { 'Content-Type': mpSkip.contentType, 'Content-Length': String(mpSkip.body.length) },
        body: mpSkip.body,
      },
    );
    assert.equal(resSkip.status, 200);
    assert.equal(resSkip.json().skipped.length, 1);
    assert.equal(await fs.readFile(uploadedPath, 'utf8'), 'hello v1');

    // conflict=rename
    const mpRename = buildMultipart([
      { name: 'relativePath', value: 'sub folder/my file #1 & 2%.txt' },
      { name: 'file', filename: 'my file #1 & 2%.txt', data: 'hello v2' },
    ]);
    const resRename = await requestRaw(
      baseUrl,
      'POST',
      `/api/files/upload?targetPath=${encodeURIComponent(uploadDir)}&conflict=rename`,
      {
        headers: { 'Content-Type': mpRename.contentType, 'Content-Length': String(mpRename.body.length) },
        body: mpRename.body,
      },
    );
    assert.equal(resRename.status, 200);
    const renamedFile = resRename.json().uploaded[0].path;
    assert.notEqual(renamedFile, uploadedPath);
    assert.equal(await fs.readFile(renamedFile, 'utf8'), 'hello v2');

    // conflict=overwrite
    const mpOverwrite = buildMultipart([
      { name: 'relativePath', value: 'sub folder/my file #1 & 2%.txt' },
      { name: 'file', filename: 'my file #1 & 2%.txt', data: 'hello overwritten' },
    ]);
    const resOverwrite = await requestRaw(
      baseUrl,
      'POST',
      `/api/files/upload?targetPath=${encodeURIComponent(uploadDir)}&conflict=overwrite`,
      {
        headers: {
          'Content-Type': mpOverwrite.contentType,
          'Content-Length': String(mpOverwrite.body.length),
        },
        body: mpOverwrite.body,
      },
    );
    assert.equal(resOverwrite.status, 200);
    assert.equal(await fs.readFile(uploadedPath, 'utf8'), 'hello overwritten');
  });

  it('cleans up .ssm-part-* temp files when upload aborts mid-stream', async () => {
    const abortDir = path.join(workspaceDir, 'abort-upload');
    await fs.mkdir(abortDir, { recursive: true });

    const boundary = '----AbortBoundary12345';
    const header =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="huge.bin"\r\n` +
      `Content-Type: application/octet-stream\r\n\r\n`;
    const fakeLength = 5 * 1024 * 1024;

    await new Promise((resolve) => {
      const url = new URL(
        `/api/files/upload?targetPath=${encodeURIComponent(abortDir)}`,
        baseUrl,
      );
      const req = http.request(url, {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': String(fakeLength),
        },
      });
      req.on('error', () => resolve());
      req.write(header);
      req.write(Buffer.alloc(64 * 1024, 0x41));
      setTimeout(() => {
        req.destroy();
        resolve();
      }, 60);
    });

    // Give server a moment to complete async unlink cleanup
    await new Promise((resolve) => setTimeout(resolve, 200));
    const entries = await fs.readdir(abortDir);
    const leftovers = entries.filter((name) => name.startsWith('.ssm-part-'));
    assert.deepEqual(leftovers, []);
  });

  it('supports streaming download with Range and RFC 5987 Content-Disposition + nosniff', async () => {
    const dlFile = path.join(workspaceDir, 'report #1 & 50% — data.txt');
    await fs.writeFile(dlFile, '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ');

    const full = await requestRaw(
      baseUrl,
      'GET',
      `/api/files/download?path=${encodeURIComponent(dlFile)}`,
    );
    assert.equal(full.status, 200);
    assert.equal(full.headers['x-content-type-options'], 'nosniff');
    assert.equal(full.headers['accept-ranges'], 'bytes');
    assert.match(full.headers['content-disposition'], /^attachment;/);
    assert.match(full.headers['content-disposition'], /filename\*=UTF-8''/);
    assert.match(full.headers['content-disposition'], /%23/);
    assert.match(full.headers['content-disposition'], /%26/);
    assert.match(full.headers['content-disposition'], /%25/);
    assert.equal(full.text(), '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ');

    const partial = await requestRaw(
      baseUrl,
      'GET',
      `/api/files/download?path=${encodeURIComponent(dlFile)}`,
      { headers: { Range: 'bytes=0-9' } },
    );
    assert.equal(partial.status, 206);
    assert.equal(partial.headers['x-content-type-options'], 'nosniff');
    assert.equal(partial.headers['content-range'], 'bytes 0-9/36');
    assert.equal(partial.text(), '0123456789');
  });

  it('serves safe previews for html, svg, truncated text, and 415 for non-native formats', async () => {
    const htmlFile = path.join(workspaceDir, 'evil.html');
    const svgFile = path.join(workspaceDir, 'icon.svg');
    const bigTextFile = path.join(workspaceDir, 'big.txt');
    const mkvFile = path.join(workspaceDir, 'movie.mkv');
    const mp4File = path.join(workspaceDir, 'clip.mp4');

    await fs.writeFile(htmlFile, '<script>alert(1)</script>');
    await fs.writeFile(svgFile, '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    await fs.writeFile(bigTextFile, 'A'.repeat(200));
    await fs.writeFile(mkvFile, 'fake-mkv');
    await fs.writeFile(mp4File, '0123456789abcdef');

    const htmlRes = await requestRaw(
      baseUrl,
      'GET',
      `/api/files/preview?path=${encodeURIComponent(htmlFile)}`,
    );
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.headers['x-content-type-options'], 'nosniff');
    assert.match(htmlRes.headers['content-type'], /^text\/plain/i);

    const svgRes = await requestRaw(
      baseUrl,
      'GET',
      `/api/files/preview?path=${encodeURIComponent(svgFile)}`,
    );
    assert.equal(svgRes.status, 200);
    assert.equal(svgRes.headers['x-content-type-options'], 'nosniff');
    assert.match(svgRes.headers['content-type'], /^image\/svg\+xml/i);
    assert.equal(svgRes.headers['content-security-policy'], "default-src 'none'; sandbox");

    const textRes = await requestRaw(
      baseUrl,
      'GET',
      `/api/files/preview?path=${encodeURIComponent(bigTextFile)}`,
    );
    assert.equal(textRes.status, 200);
    assert.equal(textRes.headers['x-preview-truncated'], '1');
    assert.match(textRes.headers['content-type'], /^text\/plain/i);
    assert.equal(textRes.buffer.length, 64);

    const mkvRes = await requestJson(
      baseUrl,
      'GET',
      `/api/files/preview?path=${encodeURIComponent(mkvFile)}`,
    );
    assert.equal(mkvRes.status, 415);
    assert.equal(mkvRes.body.fallbackDownload, true);

    const mp4Range = await requestRaw(
      baseUrl,
      'GET',
      `/api/files/preview?path=${encodeURIComponent(mp4File)}`,
      { headers: { Range: 'bytes=0-4' } },
    );
    assert.equal(mp4Range.status, 206);
    assert.equal(mp4Range.text(), '01234');
  });

  it('streams valid ZIP from POST /api/files/download-zip', async () => {
    const zipSrcDir = path.join(workspaceDir, 'zip-src');
    await fs.mkdir(zipSrcDir, { recursive: true });
    const f1 = path.join(zipSrcDir, 'one.txt');
    await fs.writeFile(f1, 'one');
    await fs.writeFile(path.join(workspaceDir, 'two.txt'), 'two');

    const body = Buffer.from(JSON.stringify({ paths: [zipSrcDir, path.join(workspaceDir, 'two.txt')] }));
    const res = await requestRaw(baseUrl, 'POST', '/api/files/download-zip', {
      headers: { 'Content-Type': 'application/json', 'Content-Length': String(body.length) },
      body,
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.match(res.headers['content-type'], /application\/zip/);
    assert.equal(res.buffer[0], 0x50); // P
    assert.equal(res.buffer[1], 0x4b); // K
    assert.equal(res.buffer[2], 0x03);
    assert.equal(res.buffer[3], 0x04);
  });

  it('supports copy/move jobs, search, trash lifecycle, favorites, recent, and activity IP logging', async () => {
    const srcFile = path.join(workspaceDir, 'job-src.txt');
    const copyDest = path.join(workspaceDir, 'copy-dest');
    const moveDest = path.join(workspaceDir, 'move-dest');
    await fs.writeFile(srcFile, 'job-payload');
    await fs.mkdir(copyDest, { recursive: true });
    await fs.mkdir(moveDest, { recursive: true });

    // Copy returns job
    const copyRes = await requestJson(baseUrl, 'POST', '/api/files/copy', {
      paths: [srcFile],
      destinationDir: copyDest,
      conflict: 'rename',
    });
    assert.equal(copyRes.status, 202);
    assert.equal(copyRes.body.mode, 'job');
    const copyJob = await waitForJob(baseUrl, copyRes.body.job.id);
    assert.equal(copyJob.status, 'completed');
    assert.equal(await fs.readFile(path.join(copyDest, 'job-src.txt'), 'utf8'), 'job-payload');

    // Sync single same-drive move
    const moveRes = await requestJson(baseUrl, 'POST', '/api/files/move', {
      paths: [path.join(copyDest, 'job-src.txt')],
      destinationDir: moveDest,
    });
    assert.equal(moveRes.status, 200);
    assert.equal(moveRes.body.mode, 'sync');
    assert.equal(await fs.readFile(path.join(moveDest, 'job-src.txt'), 'utf8'), 'job-payload');

    // Jobs list & cancel unknown
    const jobsList = await requestJson(baseUrl, 'GET', '/api/jobs');
    assert.equal(jobsList.status, 200);
    assert.equal(jobsList.body.jobs.length >= 1, true);
    const cancelMissing = await requestJson(baseUrl, 'POST', '/api/jobs/non-existent/cancel');
    assert.equal(cancelMissing.status, 404);

    // Search
    const searchRes = await requestJson(
      baseUrl,
      'GET',
      `/api/search?root=${encodeURIComponent(workspaceDir)}&q=job-src&maxResults=50`,
    );
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.body.results.length >= 2, true);

    // Trash lifecycle: delete -> list -> restore -> delete -> permanent delete -> empty
    const trashTarget = path.join(moveDest, 'job-src.txt');
    const delToTrash = await requestJson(baseUrl, 'POST', '/api/files/delete', {
      paths: [trashTarget],
      permanent: false,
    });
    assert.equal(delToTrash.status, 200);
    const trashList = await requestJson(baseUrl, 'GET', '/api/trash');
    assert.equal(trashList.status, 200);
    assert.equal(trashList.body.items.length, 1);
    const trashId = trashList.body.items[0].id;

    const restoreRes = await requestJson(baseUrl, 'POST', '/api/trash/restore', { id: trashId });
    assert.equal(restoreRes.status, 200);
    assert.equal(await fs.readFile(restoreRes.body.restoredPath, 'utf8'), 'job-payload');

    // Trash again then delete single permanently, then another and empty
    await requestJson(baseUrl, 'POST', '/api/files/delete', { paths: [restoreRes.body.restoredPath] });
    const list2 = await requestJson(baseUrl, 'GET', '/api/trash');
    await requestJson(baseUrl, 'POST', '/api/trash/delete', { id: list2.body.items[0].id });

    await requestJson(baseUrl, 'POST', '/api/files/delete', { paths: [srcFile] });
    const emptied = await requestJson(baseUrl, 'POST', '/api/trash/empty');
    assert.equal(emptied.status, 200);
    assert.equal(emptied.body.deleted, 1);

    // Favorites (POST, GET, DELETE via query and via JSON body)
    const favAdd = await requestJson(baseUrl, 'POST', '/api/favorites', {
      path: workspaceDir,
      name: 'Workspace',
      isDir: true,
    });
    assert.equal(favAdd.status, 201);
    const favList = await requestJson(baseUrl, 'GET', '/api/favorites');
    assert.equal(favList.body.items.length, 1);
    const favDelQuery = await requestJson(
      baseUrl,
      'DELETE',
      `/api/favorites?path=${encodeURIComponent(workspaceDir)}`,
    );
    assert.equal(favDelQuery.status, 200);
    assert.equal(favDelQuery.body.removed, true);

    await requestJson(baseUrl, 'POST', '/api/favorites', {
      path: copyDest,
      name: 'CopyDest',
      isDir: true,
    });
    const favDelBody = await requestJson(baseUrl, 'DELETE', '/api/favorites', {
      path: copyDest,
    });
    assert.equal(favDelBody.status, 200);
    assert.equal(favDelBody.body.removed, true);

    // Recent & Activity (clamped limit + clientIp logged without ::ffff:)
    const recent = await requestJson(baseUrl, 'GET', '/api/recent?limit=9999');
    assert.equal(recent.status, 200);
    assert.equal(recent.body.items.length >= 1, true);

    const activity = await requestJson(baseUrl, 'GET', '/api/activity?limit=9999');
    assert.equal(activity.status, 200);
    assert.equal(activity.body.items.length >= 1, true);
    assert.equal(activity.body.items[0].clientIp.startsWith('::ffff:'), false);
    assert.ok(activity.body.items[0].clientIp.length > 0);
  });

  it('previews dotfiles (.gitignore), rejects .ssm-trash download, and handles 413 JSON payloads', async () => {
    const gitignoreFile = path.join(workspaceDir, '.gitignore');
    await fs.writeFile(gitignoreFile, 'node_modules/\n');

    const giPreview = await requestRaw(
      baseUrl,
      'GET',
      `/api/files/preview?path=${encodeURIComponent(gitignoreFile)}`,
    );
    assert.equal(giPreview.status, 200);
    assert.match(giPreview.headers['content-type'], /^text\/plain/i);
    assert.equal(giPreview.text(), 'node_modules/\n');

    const trashInternalFile = path.win32.join(systemDrive, '.ssm-trash', 'secret-item');
    const dlTrash = await requestJson(
      baseUrl,
      'GET',
      `/api/files/download?path=${encodeURIComponent(trashInternalFile)}`,
    );
    assert.equal(dlTrash.status, 403);

    const hugeJson = Buffer.from(JSON.stringify({ data: 'x'.repeat(2.5 * 1024 * 1024) }));
    const tooLarge = await requestRaw(baseUrl, 'POST', '/api/favorites', {
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': String(hugeJson.length),
      },
      body: hugeJson,
    });
    assert.equal(tooLarge.status, 413);
  });

  it('guardMutationPath classifies non-existent children under system/appRoot junctions and rejects confirmSystem=false', async () => {
    // Non-existent child under a system directory must require confirmSystem
    const nonExistentSysChild = path.win32.join(systemDir, 'nonexistent-sub', 'file.txt');
    await assert.rejects(
      () =>
        guardMutationPath(nonExistentSysChild, {
          appRoot: appRootDir,
          systemDrive,
          confirmSystem: false,
        }),
      (err) => err.status === 409 && err.requiresConfirm === true && err.reason === 'system',
    );

    // Junction pointing to appRoot + non-existent child must be rejected with 403
    const appLink = path.join(workspaceDir, 'junction-to-app');
    await fs.symlink(appRootDir, appLink, 'junction');
    try {
      const targetInsideLink = path.join(appLink, 'new-dir', 'evil.txt');
      await assert.rejects(
        () =>
          guardMutationPath(targetInsideLink, {
            appRoot: appRootDir,
            systemDrive,
            confirmSystem: true,
          }),
        (err) => err.status === 403,
      );
    } finally {
      await fs.rm(appLink, { recursive: true, force: true });
    }

    // Confirm permanent delete rejects system targets when confirmSystem is false
    const permSys = await requestJson(baseUrl, 'POST', '/api/files/delete', {
      paths: [
        path.win32.join(systemDir, 'a.dll'),
        path.win32.join(systemDir, 'b.dll'),
      ],
      permanent: true,
      confirmSystem: false,
    });
    assert.equal(permSys.status, 409);
    assert.equal(permSys.body.requiresConfirm, true);

    // Also verify permanent delete job source does not hardcode confirmSystem: true
    const filesRoutePath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '..',
      'src',
      'routes',
      'files.js',
    );
    const filesRouteSource = await fs.readFile(filesRoutePath, 'utf8');
    assert.equal(filesRouteSource.includes('confirmSystem: true'), false);
  });

  it('EADDRINUSE does not delete an existing server.pid file', async () => {
    const busyPort = server.address().port;
    const pidDir = path.join(tempRoot, 'pid-data');
    const pidFile = path.join(pidDir, 'server.pid');
    await fs.mkdir(pidDir, { recursive: true });
    await fs.writeFile(pidFile, '999999', 'utf8');

    const indexScript = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '..',
      'src',
      'index.js',
    );

    const exitCode = await new Promise((resolve) => {
      execFile(
        process.execPath,
        [indexScript],
        {
          env: {
            ...process.env,
            SSM_HOST: '127.0.0.1',
            SSM_PORT: String(busyPort),
            SSM_DATA_DIR: pidDir,
          },
          timeout: 5000,
        },
        (err) => {
          resolve(err ? err.code : 0);
        },
      );
    });

    assert.equal(exitCode, 1);
    assert.equal(await fs.readFile(pidFile, 'utf8'), '999999');
  });

  it('POST /api/files/move and /copy reject junctions with 400 and do not log fake move activity', async () => {
    const realTarget = path.join(workspaceDir, 'junction-target-dir');
    const junctionPath = path.join(workspaceDir, 'fake-docs-link');
    const destDir = path.join(workspaceDir, 'junction-move-dest');
    await fs.mkdir(realTarget, { recursive: true });
    await fs.mkdir(destDir, { recursive: true });
    await fs.symlink(realTarget, junctionPath, 'junction');

    const beforeAct = await requestJson(baseUrl, 'GET', '/api/activity');
    const beforeCount = beforeAct.body.items.length;

    const moveRes = await requestJson(baseUrl, 'POST', '/api/files/move', {
      paths: [junctionPath],
      destinationDir: destDir,
    });
    assert.equal(moveRes.status, 400);

    const copyRes = await requestJson(baseUrl, 'POST', '/api/files/copy', {
      paths: [junctionPath],
      destinationDir: destDir,
    });
    assert.equal(copyRes.status, 400);

    const afterAct = await requestJson(baseUrl, 'GET', '/api/activity');
    assert.equal(afterAct.body.items.length, beforeCount);
  });
});
