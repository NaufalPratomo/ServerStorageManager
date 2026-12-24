import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';
import { getDriveRoot } from './paths.js';

const execFileAsync = promisify(execFile);

const PS_DRIVE_COMMAND =
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ' +
  'Get-CimInstance Win32_LogicalDisk | ' +
  'Select-Object DeviceID,VolumeName,DriveType,Size,FreeSpace,FileSystem | ' +
  'ConvertTo-Json -Compress';

const DRIVE_TYPE_MAP = Object.freeze({
  2: 'removable',
  3: 'fixed',
  4: 'network',
  5: 'optical',
});

function toNonNegativeNumber(value) {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

/**
 * Parses JSON stdout from PowerShell `Get-CimInstance Win32_LogicalDisk | ConvertTo-Json -Compress`.
 * Handles both single-object and array payloads as well as leading UTF-8 BOM.
 * @param {string} jsonText
 * @returns {Array<{
 *   id: string,
 *   letter: string,
 *   name: string,
 *   type: 'fixed' | 'removable' | 'network' | 'optical',
 *   fileSystem: string,
 *   total: number,
 *   free: number,
 *   used: number,
 *   readOnly: boolean,
 *   offline: boolean,
 * }>}
 */
export function parseCimDriveOutput(jsonText) {
  if (typeof jsonText !== 'string') {
    return [];
  }
  const cleaned = jsonText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return [];
  }

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return [];
  }

  if (!parsed || typeof parsed !== 'object') {
    return [];
  }

  const rows = Array.isArray(parsed) ? parsed : [parsed];
  const drives = [];

  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      continue;
    }
    const deviceId = typeof row.DeviceID === 'string' ? row.DeviceID.trim() : '';
    if (!/^[A-Za-z]:/.test(deviceId)) {
      continue;
    }

    const type = DRIVE_TYPE_MAP[Number(row.DriveType)];
    if (!type) {
      continue;
    }

    const letter = deviceId[0].toUpperCase();
    const total = toNonNegativeNumber(row.Size);
    const free = toNonNegativeNumber(row.FreeSpace);

    drives.push({
      id: `${letter}:\\`,
      letter,
      name: typeof row.VolumeName === 'string' ? row.VolumeName.trim() : '',
      type,
      fileSystem: typeof row.FileSystem === 'string' ? row.FileSystem.trim() : '',
      total,
      free,
      used: Math.max(0, total - free),
      readOnly: type === 'optical',
      offline: false,
    });
  }

  return drives.sort((a, b) => a.letter.localeCompare(b.letter));
}

function withTimeout(promise, timeoutMs, fallbackValue) {
  let timer;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallbackValue), timeoutMs);
    timer.unref?.();
  });

  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    timeoutPromise,
  ]);
}

async function checkDriveAccessible(drivePath, timeoutMs = 1000) {
  const probe = fs.access(drivePath).then(
    () => true,
    () => false,
  );
  return withTimeout(probe, timeoutMs, false);
}

async function defaultExecCim() {
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', PS_DRIVE_COMMAND],
    {
      timeout: 5000,
      windowsHide: true,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024,
    },
  );
  return stdout;
}

async function probeSingleDrive(letter, timeoutMs = 1000) {
  const root = `${letter}:\\`;
  const probe = (async () => {
    await fs.access(root);
    const stats = await fs.statfs(root);
    const bsize = toNonNegativeNumber(stats.bsize);
    const total = toNonNegativeNumber(stats.blocks) * bsize;
    const free = toNonNegativeNumber(stats.bavail ?? stats.bfree) * bsize;
    return {
      id: root,
      letter,
      name: '',
      type: 'fixed',
      fileSystem: '',
      total,
      free,
      used: Math.max(0, total - free),
      readOnly: false,
      offline: false,
    };
  })().catch(() => null);

  return withTimeout(probe, timeoutMs, null);
}

async function defaultProbeDrives() {
  const letters = [];
  for (let code = 65; code <= 90; code += 1) {
    letters.push(String.fromCharCode(code));
  }
  const results = await Promise.all(letters.map((letter) => probeSingleDrive(letter)));
  return results.filter(Boolean).sort((a, b) => a.letter.localeCompare(b.letter));
}

function extractStdout(result) {
  if (typeof result === 'string') {
    return result;
  }
  if (result && typeof result.stdout === 'string') {
    return result.stdout;
  }
  return '';
}

/**
 * Creates a cached Windows drive enumeration service using PowerShell CIM
 * with an `fs.access` + `fs.statfs` fallback.
 * @param {{
 *   cacheMs?: number,
 *   systemDrive?: string,
 *   execFn?: () => Promise<string | { stdout: string }>,
 *   probeFn?: () => Promise<Array<object>>,
 *   networkTimeoutMs?: number,
 * }} [options={}]
 */
export function createDriveService({
  cacheMs = 15000,
  execFn = defaultExecCim,
  probeFn = defaultProbeDrives,
  networkTimeoutMs = 1000,
} = {}) {
  let cachedDrives = null;
  let cachedAt = 0;
  let inFlight = null;
  let cacheSeq = 0;
  let latestCommittedSeq = 0;

  async function fetchDrives() {
    let drives = [];
    try {
      const output = await execFn();
      drives = parseCimDriveOutput(extractStdout(output));
    } catch {
      drives = [];
    }

    if (drives.length === 0) {
      drives = await probeFn();
    }

    const checked = await Promise.all(
      drives.map(async (drive) => {
        if (drive.type === 'network' && !drive.offline) {
          const accessible = await checkDriveAccessible(drive.id, networkTimeoutMs);
          if (!accessible) {
            return { ...drive, offline: true };
          }
        }
        return { ...drive };
      }),
    );

    return checked.sort((a, b) => a.letter.localeCompare(b.letter));
  }

  async function listDrives(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && cachedDrives !== null && cacheMs > 0 && now - cachedAt < cacheMs) {
      return cachedDrives.map((d) => ({ ...d }));
    }

    if (!forceRefresh && inFlight) {
      const pending = await inFlight;
      return pending.map((d) => ({ ...d }));
    }

    const seq = ++cacheSeq;
    const promise = fetchDrives();
    inFlight = promise;
    try {
      const drives = await promise;
      if (seq >= latestCommittedSeq) {
        cachedDrives = drives;
        cachedAt = Date.now();
        latestCommittedSeq = seq;
      }
      return drives.map((d) => ({ ...d }));
    } finally {
      if (inFlight === promise) {
        inFlight = null;
      }
    }
  }

  async function getDriveInfo(p) {
    const root = getDriveRoot(p).toUpperCase();
    const drives = await listDrives();
    return drives.find((d) => d.id.toUpperCase() === root) || null;
  }

  return {
    listDrives,
    getDriveInfo,
  };
}
