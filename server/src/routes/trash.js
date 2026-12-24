import { Router } from 'express';

import { getClientIp, sendError } from '../http.js';
import { PathError } from '../paths.js';
import {
  deleteTrashPermanently,
  emptyTrash,
  restoreFromTrash,
} from '../trash.js';

export function createTrashRouter({ config, db, systemDrive }) {
  const router = Router();

  router.get('/', (_req, res) => {
    try {
      res.json({ items: db.listTrashItems() });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post('/restore', async (req, res) => {
    try {
      const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
      if (!id) {
        throw new PathError('ID item Sampah wajib diisi.', 400);
      }
      const result = await restoreFromTrash(id, {
        db,
        appRoot: config.appRoot,
        systemDrive,
      });
      db.logActivity({
        action: 'restore',
        path: result.restoredPath,
        detail: result.renamed ? `Dipulihkan dengan nama baru (id=${id})` : `id=${id}`,
        clientIp: getClientIp(req),
      });
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post('/delete', async (req, res) => {
    try {
      const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
      if (!id) {
        throw new PathError('ID item Sampah wajib diisi.', 400);
      }
      const existing = db.getTrashItem(id);
      await deleteTrashPermanently(id, { db });
      db.logActivity({
        action: 'delete',
        path: existing?.originalPath || id,
        detail: 'Hapus permanen dari Sampah',
        clientIp: getClientIp(req),
      });
      res.json({ ok: true, id });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post('/empty', async (req, res) => {
    try {
      const result = await emptyTrash({ db });
      db.logActivity({
        action: 'empty_trash',
        path: '',
        detail: `Dihapus: ${result.deleted}, gagal: ${result.errors.length}`,
        clientIp: getClientIp(req),
      });
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  return router;
}
