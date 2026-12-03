import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './database.js';

const directory = path.dirname(fileURLToPath(import.meta.url));

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parseId(value, label = 'id') {
  const number = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(number)) {
    throw new HttpError(400, `${label} должен быть положительным целым числом`);
  }
  return number;
}

function parseCourse(body, store) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Передайте JSON-объект с полями course_name, teacher_id, credits');
  }
  if (Object.keys(body).some((key) => !['course_name', 'teacher_id', 'credits'].includes(key))) {
    throw new HttpError(400, 'Допустимы только поля course_name, teacher_id и credits');
  }
  if (typeof body.course_name !== 'string' || !body.course_name.trim() || body.course_name.trim().length > 200) {
    throw new HttpError(400, 'Название курса должно содержать от 1 до 200 символов');
  }
  if (!Number.isSafeInteger(body.teacher_id) || body.teacher_id <= 0) {
    throw new HttpError(400, 'teacher_id должен быть положительным целым числом');
  }
  if (typeof body.credits !== 'number' || !Number.isFinite(body.credits) || body.credits <= 0) {
    throw new HttpError(400, 'credits должно быть положительным конечным числом');
  }
  if (!store.teacherExists(body.teacher_id)) {
    throw new HttpError(400, 'Преподаватель с таким teacher_id не найден');
  }
  return { course_name: body.course_name.trim(), teacher_id: body.teacher_id, credits: body.credits };
}

export function createApp(store) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '16kb' }));
  app.get('/api/status', (req, res) => res.json({ status: 'ok', database: 'SQLite' }));
  app.get('/api/teachers', (req, res) => res.json(store.listTeachers()));
  app.get('/api/courses', (req, res) => {
    const params = new URL(req.originalUrl, 'http://localhost').searchParams;
    if (params.getAll('teacher_id').length > 1) {
      throw new HttpError(400, 'Укажите teacher_id только один раз');
    }
    const teacherId = params.has('teacher_id') ? parseId(params.get('teacher_id'), 'teacher_id') : undefined;
    res.json(store.listCourses(teacherId));
  });
  app.get('/api/courses/:id', (req, res) => {
    const course = store.getCourse(parseId(req.params.id));
    if (!course) throw new HttpError(404, 'Курс не найден');
    res.json(course);
  });
  app.post('/api/courses', (req, res) => {
    const course = store.createCourse(parseCourse(req.body, store));
    res.location(`/api/courses/${course.id}`).status(201).json(course);
  });
  app.put('/api/courses/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (!store.getCourse(id)) throw new HttpError(404, 'Курс не найден');
    const course = store.updateCourse(id, parseCourse(req.body, store));
    res.json(course);
  });
  app.delete('/api/courses/:id', (req, res) => {
    if (!store.deleteCourse(parseId(req.params.id))) throw new HttpError(404, 'Курс не найден');
    res.status(204).end();
  });
  app.use(express.static(path.join(directory, 'public')));
  app.use((req, res) => res.status(404).json({ error: 'Адрес не найден' }));
  app.use((error, req, res, next) => {
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Некорректный JSON' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Слишком большой запрос' });
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    console.error('Ошибка обработки запроса:', error.message);
    res.status(500).json({ error: 'Внутренняя ошибка сервера' });
  });
  return app;
}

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
