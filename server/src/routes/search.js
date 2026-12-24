import { Router } from 'express';

import { clampInt, sendError } from '../http.js';
import { searchFiles } from '../search.js';

export function createSearchRouter({ config, systemDrive }) {
  const router = Router();

  router.get('/', async (req, res) => {
    const root = typeof req.query.root === 'string' ? req.query.root : '';
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const maxLimit = Math.max(1, config.maxSearchResults || 500);
    const maxResults = clampInt(req.query.maxResults, Math.min(200, maxLimit), 1, maxLimit);
    const showHidden = req.query.showHidden === '1' || req.query.showHidden === 'true';

    const ac = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        ac.abort();
      }
    };
    res.on('close', onClose);

    try {
      const data = await searchFiles({
        root,
        query: q,
        maxResults,
        appRoot: config.appRoot,
        systemDrive,
        signal: ac.signal,
        showHidden,
      });
      if (!res.writableEnded && !res.destroyed) {
        res.json({
          root,
          query: q,
          results: data.results,
          truncated: data.truncated,
        });
      }
    } catch (err) {
      sendError(res, err);
    } finally {
      res.off('close', onClose);
    }
  });

  return router;
}
