import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiRouter } from './routes.js';
import { errorHandler } from './errors.js';

const directory = path.dirname(fileURLToPath(import.meta.url));

export function createApp(store) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '16kb' }));
  app.use('/api', createApiRouter(store));
  app.use(express.static(path.join(directory, '..', 'frontend')));
  app.use((req, res) => res.status(404).json({ error: 'Адрес не найден' }));
  app.use(errorHandler);
  return app;
}
