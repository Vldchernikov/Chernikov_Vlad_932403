import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../backend/database.js';
import { createApp } from '../backend/app.js';

// Каждый тест получает отдельную временную БД и HTTP-порт; рабочая база приложения не используется.
async function fixture(t, instant = '2026-12-15T05:00:00Z') {
  const directory = mkdtempSync(path.join(tmpdir(), 'web-lab8-'));
  const filename = path.join(directory, 'habits.sqlite');
  const store = openStore(filename);
  // Управляемые часы позволяют проверить полночь Томска и разрыв серии без ожидания реальных суток.
  let now = new Date(instant);
  let clockCalls = 0;
  const clock = () => { clockCalls++; return new Date(now); };
  let server;
  await new Promise((resolve) => { server = createApp({ store, clock, timeZone: 'Asia/Tomsk' }).listen(0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  // После теста закрываем сервер и SQLite, затем удаляем только созданную тестом временную папку.
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const request = async (route, method = 'GET', body) => {
    const response = await fetch(origin + route, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = response.status === 204 ? null : await response.json();
    return { response, data };
  };
  const add = async (name = 'Читать книгу') => {
    const result = await request('/api/habits', 'POST', { name });
    assert.equal(result.response.status, 201);
    return result.data.habit;
  };
  const log = (id, day) => store.db.prepare('INSERT INTO habit_logs(habit_id, date) VALUES (?, ?)').run(id, day);
  return { store, filename, origin, request, add, log, setNow: (value) => { now = new Date(value); }, clockCalls: () => clockCalls };
}

// Дальше проверяем API, ограничения SQLite и сохранение данных через реальные HTTP-запросы.
test('страницы, SQLite-статус и пустой список доступны', async (t) => {
  const f = await fixture(t);
  for (const route of ['/', '/css/style.css', '/js/app.js']) assert.equal((await fetch(f.origin + route)).status, 200, route);
  const status = await f.request('/api/status');
  assert.equal(status.response.status, 200);
  assert.deepEqual(status.data, { status: 'ok', database: 'SQLite', today: '2026-12-15', time_zone: 'Asia/Tomsk' });
  const list = await f.request('/api/habits');
  assert.equal(list.response.status, 200);
  assert.equal(list.data.today, '2026-12-15');
  assert.equal(list.data.time_zone, 'Asia/Tomsk');
  assert.deepEqual(list.data.habits, []);
  assert.equal(list.data.total, 0);
  assert.equal(list.data.completed_today, 0);
  assert.equal((await f.request('/unknown')).response.status, 404);
});

test('CRUD нормализует имя, обновляет запись и удаляет её', async (t) => {
  const f = await fixture(t);
  const habit = await f.add('  Читать   книгу  ');
  assert.equal(habit.name, 'Читать книгу');
  assert.equal(habit.streak, 0);
  assert.equal(habit.last_date, null);
  assert.equal(habit.done_today, false);
  assert.equal(habit.week_count, 0);
  assert.equal(habit.week_total, 7);
  assert.equal(habit.week_percent, 0);
  assert.deepEqual((await f.request(`/api/habits/${habit.id}`)).data.habit, habit);
  const updated = await f.request(`/api/habits/${habit.id}`, 'PUT', { name: '  Прогулка  ' });
  assert.equal(updated.response.status, 200);
  assert.equal(updated.data.habit.id, habit.id);
  assert.equal(updated.data.habit.name, 'Прогулка');
  const deleted = await f.request(`/api/habits/${habit.id}`, 'DELETE');
  assert.equal(deleted.response.status, 204);
  assert.equal(deleted.data, null);
  assert.equal((await f.request(`/api/habits/${habit.id}`)).response.status, 404);
  assert.equal((await f.request(`/api/habits/${habit.id}`, 'DELETE')).response.status, 404);
});

test('уникальность имён учитывает русский регистр, пробелы, NFC и NFKC', async (t) => {
  const f = await fixture(t);
  const first = await f.add('Читать книгу');
  for (const name of ['ЧИТАТЬ КНИГУ', ' читать   книгу ', 'Читать\u00a0книгу']) {
    assert.equal((await f.request('/api/habits', 'POST', { name })).response.status, 409, name);
  }
  const yoga = await f.add('И\u0306ога');
  assert.equal(yoga.name, 'Йога');
  assert.equal((await f.request('/api/habits', 'POST', { name: 'ЙОГА' })).response.status, 409);
  await f.add('ABC');
  assert.equal((await f.request('/api/habits', 'POST', { name: 'ａｂｃ' })).response.status, 409);
  const other = await f.add('Прогулка');
  assert.equal((await f.request(`/api/habits/${other.id}`, 'PUT', { name: 'читать книгу' })).response.status, 409);
  const same = await f.request(`/api/habits/${first.id}`, 'PUT', { name: 'Читать книгу' });
  assert.equal(same.response.status, 200);
});

test('отметка сегодня идемпотентна, повторные запросы и UNIQUE не создают дубликаты', async (t) => {
  const f = await fixture(t);
  const habit = await f.add();
  const results = await Promise.all(Array.from({ length: 6 }, () => f.request(`/api/habits/${habit.id}/check`, 'POST', {})));
  assert.equal(results.filter((result) => result.response.status === 201).length, 1);
  assert.equal(results.filter((result) => result.response.status === 200).length, 5);
  assert.equal(results.filter((result) => result.data.created === true).length, 1);
  for (const result of results) {
    assert.equal(result.data.today, '2026-12-15');
    assert.equal(result.data.habit.streak, 1);
    assert.equal(result.data.habit.done_today, true);
    assert.equal(result.data.habit.last_date, '2026-12-15');
  }
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS count FROM habit_logs WHERE habit_id = ?').get(habit.id).count, 1);
  assert.throws(() => f.log(habit.id, '2026-12-15'));
  assert.equal((await f.request(`/api/habits/${habit.id}/check`, 'POST')).response.status, 200);
});

test('отмена сегодняшней отметки сохраняет вчерашнюю серию и повторяется без ошибки', async (t) => {
  const f = await fixture(t);
  const habit = await f.add();
  f.log(habit.id, '2026-12-13');
  f.log(habit.id, '2026-12-14');
  const marked = await f.request(`/api/habits/${habit.id}/check`, 'POST');
  assert.equal(marked.data.habit.streak, 3);
  const undone = await f.request(`/api/habits/${habit.id}/check`, 'DELETE');
  assert.equal(undone.response.status, 200);
  assert.equal(undone.data.removed, true);
  assert.equal(undone.data.habit.streak, 2);
  assert.equal(undone.data.habit.last_date, '2026-12-14');
  assert.equal(undone.data.habit.done_today, false);
  const again = await f.request(`/api/habits/${habit.id}/check`, 'DELETE');
  assert.equal(again.response.status, 200);
  assert.equal(again.data.removed, false);
  assert.equal(again.data.habit.streak, 2);
  const empty = await f.add('Без отметок');
  const emptyUndo = await f.request(`/api/habits/${empty.id}/check`, 'DELETE');
  assert.equal(emptyUndo.data.habit.last_date, null);
  assert.equal(emptyUndo.data.habit.streak, 0);
});

test('SQL пересчёт прекращает серию на пропуске и допускает якорь вчера', async (t) => {
  const f = await fixture(t);
  const habit = await f.add();
  for (const day of ['2026-12-09', '2026-12-10', '2026-12-13', '2026-12-14']) f.log(habit.id, day);
  let current = (await f.request(`/api/habits/${habit.id}`)).data.habit;
  assert.equal(current.streak, 2);
  assert.equal(current.last_date, '2026-12-14');
  current = (await f.request(`/api/habits/${habit.id}/check`, 'POST')).data.habit;
  assert.equal(current.streak, 3);
  f.setNow('2026-12-17T05:00:00Z');
  current = (await f.request(`/api/habits/${habit.id}`)).data.habit;
  assert.equal(current.streak, 0);
  assert.equal(current.last_date, '2026-12-15');
  current = (await f.request(`/api/habits/${habit.id}/check`, 'POST')).data.habit;
  assert.equal(current.streak, 1);
});

test('серия пересекает конец месяца, года и високосный день без разрыва', async (t) => {
  const f = await fixture(t);
  for (const [today, days] of [
    ['2026-02-01', ['2026-01-30', '2026-01-31', '2026-02-01']],
    ['2027-01-01', ['2026-12-30', '2026-12-31', '2027-01-01']],
    ['2024-03-01', ['2024-02-28', '2024-02-29', '2024-03-01']],
    ['2026-03-01', ['2026-02-27', '2026-02-28', '2026-03-01']]
  ]) {
    f.setNow(`${today}T05:00:00Z`);
    const habit = await f.add(`Серия ${today}`);
    for (const day of days) f.log(habit.id, day);
    const current = (await f.request(`/api/habits/${habit.id}`)).data.habit;
    assert.equal(current.streak, 3, today);
    assert.equal(current.done_today, true);
    assert.equal(current.last_date, today);
  }
});

test('полночь Томска меняет today, done_today и срок сохранения серии', async (t) => {
  const f = await fixture(t, '2026-12-14T16:59:59Z');
  const habit = await f.add();
  const marked = await f.request(`/api/habits/${habit.id}/check`, 'POST');
  assert.equal(marked.data.today, '2026-12-14');
  f.setNow('2026-12-14T17:01:00Z');
  const calls = f.clockCalls();
  let current = await f.request(`/api/habits/${habit.id}`);
  assert.equal(f.clockCalls() - calls, 1);
  assert.equal(current.data.today, '2026-12-15');
  assert.equal(current.data.habit.done_today, false);
  assert.equal(current.data.habit.streak, 1);
  f.setNow('2026-12-15T17:01:00Z');
  current = await f.request(`/api/habits/${habit.id}`);
  assert.equal(current.data.today, '2026-12-16');
  assert.equal(current.data.habit.streak, 0);
  assert.equal(current.data.habit.last_date, '2026-12-14');
});

test('прогресс считает последние семь дней, а не только непрерывную серию', async (t) => {
  const f = await fixture(t);
  const habit = await f.add();
  for (const day of ['2026-12-08', '2026-12-09', '2026-12-11', '2026-12-15']) f.log(habit.id, day);
  let current = (await f.request(`/api/habits/${habit.id}`)).data.habit;
  assert.equal(current.week_count, 3);
  assert.equal(current.week_total, 7);
  assert.equal(current.week_percent, Math.round(3 / 7 * 100));
  assert.equal(current.streak, 1);
  for (const day of ['2026-12-10', '2026-12-12', '2026-12-13', '2026-12-14']) f.log(habit.id, day);
  current = (await f.request(`/api/habits/${habit.id}`)).data.habit;
  assert.equal(current.week_count, 7);
  assert.equal(current.week_percent, 100);
  assert.equal(current.streak, 8);
});

test('фильтры done и pending сохраняют общие счётчики и правильный состав', async (t) => {
  const f = await fixture(t);
  const done = await f.add('Выполнено');
  const pending = await f.add('Осталось');
  await f.request(`/api/habits/${done.id}/check`, 'POST');
  const completed = await f.request('/api/habits?filter=done');
  assert.deepEqual(completed.data.habits.map((habit) => habit.id), [done.id]);
  assert.equal(completed.data.total, 2);
  assert.equal(completed.data.completed_today, 1);
  const remaining = await f.request('/api/habits?filter=pending');
  assert.deepEqual(remaining.data.habits.map((habit) => habit.id), [pending.id]);
  assert.equal((await f.request('/api/habits?filter=all')).data.habits.length, 2);
});

test('календарь отдаёт только выбранный месяц, включая 29 февраля', async (t) => {
  const f = await fixture(t, '2024-03-01T05:00:00Z');
  const habit = await f.add();
  for (const day of ['2024-01-31', '2024-02-01', '2024-02-28', '2024-02-29', '2024-03-01']) f.log(habit.id, day);
  const calendar = await f.request(`/api/habits/${habit.id}/logs?month=2024-02`);
  assert.equal(calendar.response.status, 200);
  assert.equal(calendar.data.today, '2024-03-01');
  assert.equal(calendar.data.habit_id, habit.id);
  assert.equal(calendar.data.month, '2024-02');
  assert.deepEqual(calendar.data.dates, ['2024-02-01', '2024-02-28', '2024-02-29']);
  const current = await f.request(`/api/habits/${habit.id}/logs`);
  assert.equal(current.data.month, '2024-03');
  assert.deepEqual(current.data.dates, ['2024-03-01']);
  assert.deepEqual((await f.request(`/api/habits/${habit.id}/logs?month=2024-04`)).data.dates, []);
});

test('валидация имён, ID, JSON, фильтров, месяцев и запрет даты от клиента', async (t) => {
  const f = await fixture(t);
  for (const body of [null, [], {}, { name: '' }, { name: '   ' }, { name: 7 }, { name: false }, { name: 'x'.repeat(81) }]) {
    assert.equal((await f.request('/api/habits', 'POST', body)).response.status, 400, JSON.stringify(body));
  }
  const habit = await f.add();
  for (const id of ['0', '-1', 'abc', '1.5', '9007199254740992']) {
    assert.equal((await f.request(`/api/habits/${id}`)).response.status, 400, id);
    assert.equal((await f.request(`/api/habits/${id}`, 'PUT', { name: 'Курс' })).response.status, 400, id);
    assert.equal((await f.request(`/api/habits/${id}`, 'DELETE')).response.status, 400, id);
    assert.equal((await f.request(`/api/habits/${id}/check`, 'POST')).response.status, 400, id);
  }
  for (const route of ['/api/habits/999999', '/api/habits/999999/logs']) assert.equal((await f.request(route)).response.status, 404);
  assert.equal((await f.request('/api/habits/999999/check', 'POST')).response.status, 404);
  assert.equal((await f.request('/api/habits/999999/check', 'DELETE')).response.status, 404);
  for (const query of ['filter=', 'filter=no', 'filter=all&filter=done']) assert.equal((await f.request(`/api/habits?${query}`)).response.status, 400, query);
  for (const month of ['', '2024-00', '2024-13', '2024-2', '2024-02-01', 'abc']) {
    assert.equal((await f.request(`/api/habits/${habit.id}/logs?month=${month}`)).response.status, 400, month);
  }
  for (const body of [{ date: '2099-01-01' }, { date: '2026-12-15' }, { habit_id: habit.id }, [], null]) {
    assert.equal((await f.request(`/api/habits/${habit.id}/check`, 'POST', body)).response.status, 400, JSON.stringify(body));
  }
  const malformed = await fetch(f.origin + '/api/habits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{broken' });
  assert.equal(malformed.status, 400);
  const huge = await f.request('/api/habits', 'POST', { name: 'x'.repeat(30000) });
  assert.equal(huge.response.status, 413);
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS count FROM habit_logs').get().count, 0);
});

test('SQL и HTML в имени сохраняются как данные, таблица продолжает работать', async (t) => {
  const f = await fixture(t);
  const name = "'); DROP TABLE habits; -- <script>alert(1)</script>";
  const habit = await f.add(name);
  assert.equal(habit.name, name);
  assert.equal((await f.request(`/api/habits/${habit.id}`)).data.habit.name, name);
  assert.equal((await f.request('/api/habits')).response.status, 200);
  assert.equal((await f.request(`/api/habits/${habit.id}/check`, 'POST')).response.status, 201);
});

test('SQLite схема, календарные ограничения и каскадное удаление', async (t) => {
  const f = await fixture(t);
  assert.deepEqual(f.store.db.prepare('PRAGMA table_info(habits)').all().map((column) => column.name), ['id', 'name', 'streak', 'last_date']);
  assert.deepEqual(f.store.db.prepare('PRAGMA table_info(habit_logs)').all().map((column) => column.name), ['id', 'habit_id', 'date']);
  assert.equal(f.store.db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  const habit = await f.add();
  f.log(habit.id, '2024-02-29');
  for (const day of ['2026-02-29', '2024-02-30', '2026-13-01', '2026-1-01', 'not-a-date']) assert.throws(() => f.log(habit.id, day), day);
  assert.throws(() => f.log(999999, '2026-12-15'));
  assert.equal((await f.request(`/api/habits/${habit.id}`, 'DELETE')).response.status, 204);
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS count FROM habit_logs').get().count, 0);
  assert.deepEqual(f.store.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('файловая SQLite сохраняет привычку, отметки и удаление после повторного открытия', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'web-lab8-persistence-'));
  const filename = path.join(directory, 'data', 'habits.sqlite');
  let store;
  try {
    store = openStore(filename);
    const habit = store.createHabit('Прогулка', '2026-12-15');
    store.markToday(habit.id, '2026-12-15');
    store.close();
    store = undefined;
    assert.equal(readFileSync(filename).subarray(0, 15).toString(), 'SQLite format 3');
    store = openStore(filename);
    const current = store.getHabit(habit.id, '2026-12-15');
    assert.equal(current.name, 'Прогулка');
    assert.equal(current.streak, 1);
    assert.equal(current.done_today, true);
    assert.equal(current.last_date, '2026-12-15');
    store.deleteHabit(habit.id);
    store.close();
    store = undefined;
    store = openStore(filename);
    assert.equal(store.getHabit(habit.id, '2026-12-15'), undefined);
    assert.equal(store.db.prepare('SELECT COUNT(*) AS count FROM habit_logs').get().count, 0);
  } finally {
    store?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
