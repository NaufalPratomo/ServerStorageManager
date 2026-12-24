import path from 'node:path';
import { Router } from 'express';

import { sendError } from '../http.js';
import { PathError, normalizeWinPath } from '../paths.js';

export function createFavoritesRouter({ db }) {
  const router = Router();

  router.get('/', (_req, res) => {
    try {
      res.json({ items: db.listFavorites() });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post('/', (req, res) => {
    try {
      const rawPath = req.body?.path;
      const normalized = normalizeWinPath(rawPath);
      const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const name = rawName || path.win32.basename(normalized) || normalized;
      const isDir = Boolean(req.body?.isDir);

      const item = db.addFavorite({ path: normalized, name, isDir });
      res.status(201).json({ item });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.delete('/', (req, res) => {
    try {
      const rawPath =
        typeof req.query.path === 'string' && req.query.path.trim()
          ? req.query.path
          : req.body?.path;
      if (typeof rawPath !== 'string' || !rawPath.trim()) {
        throw new PathError('Parameter path wajib diisi.', 400);
      }
      const normalized = normalizeWinPath(rawPath);
      const removed = db.removeFavorite(normalized);
      res.json({ ok: true, path: normalized, removed });
    } catch (err) {
      sendError(res, err);
    }
  });

  return router;
}
