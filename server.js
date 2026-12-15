import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './backend/database.js';
import { createApp } from './backend/app.js';

const directory = path.dirname(fileURLToPath(import.meta.url));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const store = openStore(process.env.DB_PATH || path.join(directory, 'data', 'courses.sqlite'));
  const port = process.env.PORT || 3001;
  const server = createApp(store).listen(port, () => console.log(`ЛР7 запущена: http://localhost:${port}`));
  const shutdown = () => server.close(() => { store.close(); });
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE' ? `Порт ${port} уже занят` : error.message);
    store.close();
    process.exitCode = 1;
  });
}
