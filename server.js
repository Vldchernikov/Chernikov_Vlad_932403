// Express принимает HTTP-запросы; store выполняет SQL, а модуль дат определяет календарный день.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore, StoreError } from './database.js';
import { dayInZone, monthRange } from './date-utils.js';

const directory = path.dirname(fileURLToPath(import.meta.url));
// ID из URL приходит строкой: принимаем только положительное безопасное целое число.
function parseId(value) {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new StoreError(400, 'ID должен быть положительным целым числом');
  }
  return Number(value);
}
// Для создания и переименования разрешаем только поле name; его содержимое проверит слой БД.
function nameFrom(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => key !== 'name')) {
    throw new StoreError(400, 'Передайте JSON-объект только с полем name');
  }
  return body.name;
}
// Дату выполнения задаёт сервер: клиент не может отметить прошлый или будущий день.
function emptyBody(body) {
  if (body !== undefined && (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length)) {
    throw new StoreError(400, 'Дата отметки определяется сервером; тело запроса должно быть пустым');
  }
}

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
  app.get('/api/status', (req, res) => res.json({ status: 'ok', database: 'SQLite', today: req.today, time_zone: timeZone }));
  // Фильтруем карточки, а общие счётчики считаем по всем привычкам.
  app.get('/api/habits', (req, res) => {
    const params = new URL(req.originalUrl, 'http://localhost').searchParams;
    const filter = params.get('filter') ?? 'all';
    if (params.getAll('filter').length > 1 || !['all', 'pending', 'done'].includes(filter)) {
      throw new StoreError(400, 'Фильтр должен быть all, pending или done');
    }
    const all = store.listHabits(req.today);
    const habits = all.filter((habit) => filter === 'all' || (filter === 'done' ? habit.done_today : !habit.done_today));
    res.json({ today: req.today, time_zone: timeZone, habits, total: all.length, completed_today: all.filter((habit) => habit.done_today).length });
  });
  // Календарь запрашивает журнал одной привычки только в пределах выбранного месяца.
  app.get('/api/habits/:id/logs', (req, res) => {
    const id = parseId(req.params.id);
    const params = new URL(req.originalUrl, 'http://localhost').searchParams;
    const month = params.has('month') ? params.get('month') : req.today.slice(0, 7);
    if (params.getAll('month').length > 1) throw new StoreError(400, 'Укажите month только один раз');
    try { monthRange(month); } catch { throw new StoreError(400, 'Месяц должен быть в формате ГГГГ-ММ'); }
    const dates = store.listLogs(id, month);
    if (dates === undefined) throw new StoreError(404, 'Привычка не найдена');
    res.json({ today: req.today, habit_id: id, month, dates });
  });
  // Чтение одной привычки: отсутствие записи превращаем в HTTP 404.
  app.get('/api/habits/:id', (req, res) => {
    const habit = store.getHabit(parseId(req.params.id), req.today);
    if (!habit) throw new StoreError(404, 'Привычка не найдена');
    res.json({ today: req.today, time_zone: timeZone, habit });
  });
  // Создание возвращает новую запись, HTTP 201 и её адрес в заголовке Location.
  app.post('/api/habits', (req, res) => {
    const habit = store.createHabit(nameFrom(req.body), req.today);
    res.location(`/api/habits/${habit.id}`).status(201).json({ today: req.today, habit });
  });
  // Переименование меняет только название: история отметок остаётся у прежнего ID.
  app.put('/api/habits/:id', (req, res) => {
    const habit = store.updateHabit(parseId(req.params.id), nameFrom(req.body), req.today);
    if (!habit) throw new StoreError(404, 'Привычка не найдена');
    res.json({ today: req.today, habit });
  });
  // Удаление привычки удаляет её журнал по внешнему ключу; HTTP 204 означает ответ без тела.
  app.delete('/api/habits/:id', (req, res) => {
    if (!store.deleteHabit(parseId(req.params.id))) throw new StoreError(404, 'Привычка не найдена');
    res.status(204).end();
  });
  // Повторная отметка безопасна: в БД допустима только одна запись привычки за день.
  app.post('/api/habits/:id/check', (req, res) => {
    emptyBody(req.body);
    const result = store.markToday(parseId(req.params.id), req.today);
    if (!result) throw new StoreError(404, 'Привычка не найдена');
    res.status(result.created ? 201 : 200).json({ today: req.today, ...result });
  });
  // Отмена удаляет только сегодняшнюю отметку; повторная отмена безопасна.
  app.delete('/api/habits/:id/check', (req, res) => {
    emptyBody(req.body);
    const result = store.unmarkToday(parseId(req.params.id), req.today);
    if (!result) throw new StoreError(404, 'Привычка не найдена');
    res.json({ today: req.today, ...result });
  });
  // При обычном запуске статику отдаёт Express; в Docker её обслуживает frontend с Nginx.
  app.use(express.static(path.join(directory, 'public')));
  app.use((req, res) => res.status(404).json({ error: 'Адрес не найден' }));
  // Последний обработчик переводит ошибки в JSON; четыре аргумента нужны Express для распознавания middleware ошибок.
  app.use((error, req, res, next) => {
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Некорректный JSON' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Слишком большой запрос' });
    if (error instanceof StoreError) return res.status(error.status).json({ error: error.message });
    console.error('Ошибка обработки запроса:', error.message);
    res.status(500).json({ error: 'Внутренняя ошибка сервера' });
  });
  return app;
}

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
