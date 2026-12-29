import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { getDb, databaseKind } from './db/connection.js';
import { apiRouter } from './routes/api.js';

export function createApp() {
  const app = express();
  // No CORS: frontend uses the same origin (or Vite's development proxy).
  app.use(express.json({ limit: '5mb' }));
  app.get('/api/health', async (_req, res) => {
    try {
      await getDb().prepare('SELECT 1 AS ok').get();
      res.json({ status: 'ok', database: databaseKind(), mode: 'test-only',
        study: 'Clinexel-PMP-001', timestamp: new Date().toISOString() });
    } catch { res.status(503).json({ status: 'unavailable' }); }
  });
  app.use('/api', apiRouter);
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
  }
  app.use((_error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    // Do not expose SQL, identifiers, connection strings, or clinical data in errors.
    res.status(500).json({ error: 'Database operation failed. No change was confirmed.' });
  });
  return app;
}
