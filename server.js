import express from 'express';
import { randomInt } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generatePassword, parseOptions } from './public/password.js';

const directory = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable('x-powered-by');
app.get('/', (req, res) => res.sendFile(path.join(directory, 'public/index.html')));
app.get('/about', (req, res) => res.sendFile(path.join(directory, 'public/about.html')));

function status(req, res) {
  res.set('Cache-Control', 'no-store');
  res.json({ status: 'ok', application: req.params.name || 'password-generator' });
}

app.get('/api/status', status);
app.get('/api/status/:name', status);
app.get('/api/password', (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const params = new URL(req.originalUrl, 'http://localhost').searchParams;
    const options = parseOptions(params);
    res.json({ password: generatePassword(options.length, options.includeSymbols, randomInt), ...options });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});
app.use(express.static(path.join(directory, 'public'), { index: false }));
app.use((req, res) => res.status(404).json({ error: 'Страница не найдена' }));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Сервер запущен: http://localhost:${port}`));
}

export default app;
