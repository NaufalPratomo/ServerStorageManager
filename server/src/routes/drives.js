import os from 'node:os';
import { Router } from 'express';

import { sendError } from '../http.js';

function getLanIpv4Addresses() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const entries of Object.values(interfaces)) {
    if (!Array.isArray(entries)) {
      continue;
    }
    for (const entry of entries) {
      if (entry && entry.family === 'IPv4' && !entry.internal && entry.address) {
        ips.push(entry.address);
      }
    }
  }
  return Array.from(new Set(ips));
}

export function createDrivesRouter({ config, driveService }) {
  const router = Router();

  router.get('/', async (req, res) => {
    try {
      const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const drives = await driveService.listDrives(refresh);
      res.json({
        drives,
        server: {
          hostname: os.hostname(),
          port: config.port,
          host: config.host,
          appRoot: config.appRoot,
          platform: process.platform,
          ips: getLanIpv4Addresses(),
        },
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  return router;
}

export { getLanIpv4Addresses };
