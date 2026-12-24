import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_CONFIG = {
  host: '0.0.0.0',
  port: 3000,
  maxSearchResults: 500,
  maxTextPreviewBytes: 2 * 1024 * 1024,
  driveCacheMs: 15000,
};

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_APP_ROOT = path.resolve(MODULE_DIR, '..', '..');

function parsePositiveInt(value, fallback) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : fallback;
}

function cleanEnv(name) {
  const val = process.env[name];
  return typeof val === 'string' && val.trim() ? val.trim() : undefined;
}

function readConfigFile(configPath) {
  if (!fs.existsSync(configPath)) {
    return {};
  }
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
}

function resolvePublicDir(appRoot) {
  const portablePublic = path.join(appRoot, 'public');
  if (fs.existsSync(portablePublic)) {
    return portablePublic;
  }
  const devDist = path.join(appRoot, 'web', 'dist');
  if (fs.existsSync(devDist)) {
    return devDist;
  }
  return portablePublic;
}

/**
 * Loads application configuration from config.json and optional SSM_* env overrides.
 * @param {string} [appRoot]
 */
export function loadConfig(appRoot) {
  const resolvedAppRoot = appRoot ? path.resolve(appRoot) : DEFAULT_APP_ROOT;
  const fileConfig = readConfigFile(path.join(resolvedAppRoot, 'config.json'));

  const host =
    cleanEnv('SSM_HOST') ??
    (typeof fileConfig.host === 'string' && fileConfig.host.trim()
      ? fileConfig.host.trim()
      : DEFAULT_CONFIG.host);

  const port = parsePositiveInt(
    cleanEnv('SSM_PORT') ?? fileConfig.port,
    DEFAULT_CONFIG.port,
  );
  const maxSearchResults = parsePositiveInt(
    cleanEnv('SSM_MAX_SEARCH_RESULTS') ?? fileConfig.maxSearchResults,
    DEFAULT_CONFIG.maxSearchResults,
  );
  const maxTextPreviewBytes = parsePositiveInt(
    cleanEnv('SSM_MAX_TEXT_PREVIEW_BYTES') ?? fileConfig.maxTextPreviewBytes,
    DEFAULT_CONFIG.maxTextPreviewBytes,
  );
  const driveCacheMs = parsePositiveInt(
    cleanEnv('SSM_DRIVE_CACHE_MS') ?? fileConfig.driveCacheMs,
    DEFAULT_CONFIG.driveCacheMs,
  );

  const envDataDir = cleanEnv('SSM_DATA_DIR');
  const dataDir = envDataDir
    ? path.resolve(envDataDir)
    : path.join(resolvedAppRoot, 'data');

  return {
    host,
    port,
    maxSearchResults,
    maxTextPreviewBytes,
    driveCacheMs,
    appRoot: resolvedAppRoot,
    dataDir,
    dbPath: path.join(dataDir, 'ssm.db'),
    publicDir: resolvePublicDir(resolvedAppRoot),
  };
}
