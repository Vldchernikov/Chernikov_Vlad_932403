import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayInZone } from './date-utils.js';
import { createApiRouter } from './routes.js';
import { errorHandler } from './errors.js';

const directory = path.dirname(fileURLToPath(import.meta.url));

// Отдельная фабрика приложения позволяет тестам подставлять временную БД и управляемые часы.
export function createApp({ store, clock = () => new Date(), timeZone = 'Asia/Tomsk' }) {
  dayInZone(new Date(), timeZone);
  const app = express();
  app.disable('x-powered-by');
  // Фиксируем одну сегодняшнюю дату на весь запрос, в том числе около полуночи.
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    req.today = dayInZone(clock(), timeZone);
    next();
  });
  // Разбираем JSON-тело запроса и ограничиваем его размер, прежде чем передать маршруту.
  app.use(express.json({ limit: '16kb' }));
  app.use('/api', createApiRouter(store, timeZone));
  // При обычном запуске статику отдаёт Express; в Docker её обслуживает frontend с Nginx.
  app.use(express.static(path.join(directory, '..', 'frontend')));
  app.use((req, res) => res.status(404).json({ error: 'Адрес не найден' }));
  app.use(errorHandler);
  return app;
}
