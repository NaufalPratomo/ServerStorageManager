import { Router } from 'express';

export function createJobsRouter({ jobs }) {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ jobs: jobs.listJobs() });
  });

  router.get('/:id', (req, res) => {
    const job = jobs.getJob(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job tidak ditemukan.' });
      return;
    }
    res.json({ job });
  });

  router.post('/:id/cancel', (req, res) => {
    const job = jobs.cancelJob(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job tidak ditemukan.' });
      return;
    }
    res.json({ job });
  });

  return router;
}
