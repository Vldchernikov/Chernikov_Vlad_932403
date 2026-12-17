import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './backend/database.js';
import { dayInZone } from './backend/date-utils.js';
import { createApp } from './backend/app.js';

export { createApp };

const directory = path.dirname(fileURLToPath(import.meta.url));

// Сервер запускается только при прямом запуске файла; импорт из тестов не открывает рабочую БД.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const timeZone = process.env.APP_TIME_ZONE || 'Asia/Tomsk';
  dayInZone(new Date(), timeZone);
  const store = openStore(process.env.DB_PATH || path.join(directory, 'data', 'habits.sqlite'));
  const port = process.env.PORT || 3002;
  const server = createApp({ store, timeZone }).listen(port, () => console.log(`ЛР8 запущена: http://localhost:${port}`));
  // При остановке сначала закрываем HTTP-сервер, затем соединение SQLite.
  const shutdown = () => server.close(() => store.close());
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE' ? `Порт ${port} уже занят` : error.message);
    store.close();
    process.exitCode = 1;
  });
}
