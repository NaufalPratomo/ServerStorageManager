import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

import { loadConfig } from './config.js';
import { createDb } from './db.js';
import { createDriveService } from './drives.js';
import { sendError } from './http.js';
import { createJobManager } from './jobs.js';
import { createActivityRouter, createRecentRouter } from './routes/activity.js';
import { createDrivesRouter, getLanIpv4Addresses } from './routes/drives.js';
import { createFavoritesRouter } from './routes/favorites.js';
import { createFilesRouter } from './routes/files.js';
import { createJobsRouter } from './routes/jobs.js';
import { createSearchRouter } from './routes/search.js';
import { createTrashRouter } from './routes/trash.js';

/**
 * Creates the Express 5 application and wired dependencies.
 * @param {Partial<{
 *   config: object,
 *   db: object,
 *   driveService: object,
 *   trashRootOverride: string,
 *   systemDrive: string,
 * }>} [overrides={}]
 */
export function createApp(overrides = {}) {
  const config = overrides.config ? { ...loadConfig(), ...overrides.config } : loadConfig();
  const ownsDb = !overrides.db;
  const db = overrides.db || createDb(config.dbPath);
  const driveService =
    overrides.driveService || createDriveService({ cacheMs: config.driveCacheMs });
  const jobs = createJobManager();
  const systemDrive = overrides.systemDrive;
  const trashRootOverride = overrides.trashRootOverride;

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, uptime: process.uptime() });
  });

  app.use('/api/drives', createDrivesRouter({ config, driveService }));
  app.use(
    '/api/files',
    createFilesRouter({ config, db, jobs, driveService, trashRootOverride, systemDrive }),
  );
  app.use('/api/search', createSearchRouter({ config, systemDrive }));
  app.use('/api/trash', createTrashRouter({ config, db, systemDrive }));
  app.use('/api/favorites', createFavoritesRouter({ db }));
  app.use('/api/recent', createRecentRouter({ db }));
  app.use('/api/activity', createActivityRouter({ db }));
  app.use('/api/jobs', createJobsRouter({ jobs }));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  const publicDir = config.publicDir;
  const indexHtmlPath = publicDir ? path.join(publicDir, 'index.html') : '';
  if (publicDir && fs.existsSync(publicDir)) {
    app.use(express.static(publicDir, { index: 'index.html' }));
  }

  // Express 5 compatible SPA fallback (no bare '*' wildcard route)
  app.use((req, res) => {
    if (req.method === 'GET' && indexHtmlPath && fs.existsSync(indexHtmlPath)) {
      res.sendFile(indexHtmlPath);
      return;
    }
    res.status(404).json({ error: 'Halaman tidak ditemukan.' });
  });

  // Global error handler (including malformed JSON payloads)
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Format JSON tidak valid.' });
      return;
    }
    if (err?.type === 'entity.too.large' || err?.status === 413) {
      res.status(413).json({ error: 'Ukuran data JSON melebihi batas maksimum.' });
      return;
    }
    sendError(res, err);
  });

  function close() {
    if (ownsDb) {
      db.close();
    }
  }

  return { app, db, jobs, driveService, config, close };
}

function removePidFile(pidFile) {
  try {
    if (fs.existsSync(pidFile)) {
      fs.unlinkSync(pidFile);
    }
  } catch {
    // Best-effort cleanup
  }
}

function startServer() {
  const ctx = createApp();
  const { app, config } = ctx;
  const pidFile = path.join(config.dataDir, 'server.pid');
  let pidWritten = false;

  const server = app.listen(config.port, config.host, (err) => {
    if (err) {
      return;
    }
    try {
      fs.mkdirSync(config.dataDir, { recursive: true });
      fs.writeFileSync(pidFile, String(process.pid), 'utf8');
      pidWritten = true;
    } catch (writeErr) {
      console.error(`Gagal menulis PID file (${pidFile}):`, writeErr.message);
    }

    const ips = getLanIpv4Addresses();
    console.log(`Server Storage Manager berjalan pada port ${config.port}`);
    console.log(`  Lokal : http://localhost:${config.port}`);
    for (const ip of ips) {
      console.log(`  LAN   : http://${ip}:${config.port}`);
    }
  });

  server.on('error', (err) => {
    if (pidWritten) {
      removePidFile(pidFile);
      pidWritten = false;
    }
    if (err?.code === 'EADDRINUSE') {
      console.error(
        `Port ${config.port} sudah digunakan oleh aplikasi lain. Tutup aplikasi tersebut atau ubah nilai "port" di config.json.`,
      );
    } else {
      console.error('Gagal menjalankan server:', err?.message || err);
    }
    ctx.close();
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    if (pidWritten) {
      removePidFile(pidFile);
      pidWritten = false;
    }
    server.close(() => {
      ctx.close();
      process.exit(0);
    });
    setTimeout(() => {
      ctx.close();
      process.exit(0);
    }, 3000).unref();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const currentFile = fileURLToPath(import.meta.url);
const entryFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entryFile && path.resolve(currentFile).toLowerCase() === entryFile.toLowerCase()) {
  startServer();
}
