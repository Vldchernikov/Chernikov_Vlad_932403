import { Router } from 'express';
import { StoreError } from './database.js';
import { monthRange } from './date-utils.js';
import { parseId, nameFrom, emptyBody } from './validation.js';

// Маршруты подключаются в app.js с общим префиксом /api.
export function createApiRouter(store, timeZone) {
  const router = Router();
  router.get('/status', (req, res) => res.json({ status: 'ok', database: 'SQLite', today: req.today, time_zone: timeZone }));
  // Фильтруем карточки, а общие счётчики считаем по всем привычкам.
  router.get('/habits', (req, res) => {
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
  router.get('/habits/:id/logs', (req, res) => {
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
  router.get('/habits/:id', (req, res) => {
    const habit = store.getHabit(parseId(req.params.id), req.today);
    if (!habit) throw new StoreError(404, 'Привычка не найдена');
    res.json({ today: req.today, time_zone: timeZone, habit });
  });
  // Создание возвращает новую запись, HTTP 201 и её адрес в заголовке Location.
  router.post('/habits', (req, res) => {
    const habit = store.createHabit(nameFrom(req.body), req.today);
    res.location(`/api/habits/${habit.id}`).status(201).json({ today: req.today, habit });
  });
  // Переименование меняет только название: история отметок остаётся у прежнего ID.
  router.put('/habits/:id', (req, res) => {
    const habit = store.updateHabit(parseId(req.params.id), nameFrom(req.body), req.today);
    if (!habit) throw new StoreError(404, 'Привычка не найдена');
    res.json({ today: req.today, habit });
  });
  // Удаление привычки удаляет её журнал по внешнему ключу; HTTP 204 означает ответ без тела.
  router.delete('/habits/:id', (req, res) => {
    if (!store.deleteHabit(parseId(req.params.id))) throw new StoreError(404, 'Привычка не найдена');
    res.status(204).end();
  });
  // Повторная отметка безопасна: в БД допустима только одна запись привычки за день.
  router.post('/habits/:id/check', (req, res) => {
    emptyBody(req.body);
    const result = store.markToday(parseId(req.params.id), req.today);
    if (!result) throw new StoreError(404, 'Привычка не найдена');
    res.status(result.created ? 201 : 200).json({ today: req.today, ...result });
  });
  // Отмена удаляет только сегодняшнюю отметку; повторная отмена безопасна.
  router.delete('/habits/:id/check', (req, res) => {
    emptyBody(req.body);
    const result = store.unmarkToday(parseId(req.params.id), req.today);
    if (!result) throw new StoreError(404, 'Привычка не найдена');
    res.json({ today: req.today, ...result });
  });
  return router;
}
