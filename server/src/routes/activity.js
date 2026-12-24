import { Router } from 'express';

import { clampInt, sendError } from '../http.js';

export function createActivityRouter({ db }) {
  const router = Router();

  router.get('/', (req, res) => {
    try {
      const limit = clampInt(req.query.limit, 100, 1, 500);
      res.json({ items: db.listActivity(limit) });
    } catch (err) {
      sendError(res, err);
    }
  });

  return router;
}

export function createRecentRouter({ db }) {
  const router = Router();

  router.get('/', (req, res) => {
    try {
      const limit = clampInt(req.query.limit, 50, 1, 200);
      res.json({ items: db.listRecent(limit) });
    } catch (err) {
      sendError(res, err);
    }
  });

  return router;
}
