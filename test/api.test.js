import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../backend/database.js';
import { createApp } from '../backend/app.js';

let server;
let store;
let origin;
let directory;
before(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'web-lab7-'));
  store = openStore(path.join(directory, 'http.sqlite'));
  await new Promise((resolve) => { server = createApp(store).listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  store?.close();
  if (directory) rmSync(directory, { recursive: true, force: true });
});

async function request(route, method = 'GET', body) {
  const response = await fetch(origin + route, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { response, data: response.status === 204 ? null : await response.json() };
}
const valid = { course_name: 'Базы данных', teacher_id: 3, credits: 3 };

test('статика, JSON-статус, справочник и неизвестный адрес', async () => {
  for (const route of ['/', '/css/style.css', '/js/app.js']) assert.equal((await fetch(origin + route)).status, 200);
  assert.equal((await request('/api/status')).data.database, 'SQLite');
  const teachers = await request('/api/teachers');
  assert.equal(teachers.response.status, 200);
  assert.deepEqual(teachers.data.map((teacher) => teacher.id), [1, 2, 3]);
  assert.equal((await request('/unknown')).response.status, 404);
});

test('полный CRUD и фильтр teacher_id=3', async () => {
  const created = await request('/api/courses', 'POST', { ...valid, course_name: '  Базы данных  ' });
  assert.equal(created.response.status, 201);
  assert.equal(created.response.headers.get('location'), `/api/courses/${created.data.id}`);
  assert.equal(created.response.headers.get('cache-control'), 'no-store');
  assert.equal(created.data.course_name, 'Базы данных');
  assert.deepEqual(Object.keys(created.data).sort(), ['course_name', 'credits', 'id', 'teacher_id']);
  const other = await request('/api/courses', 'POST', { ...valid, teacher_id: 1 });
  const id = created.data.id;
  assert.deepEqual((await request(`/api/courses/${id}`)).data, created.data);
  const filtered = await request('/api/courses?teacher_id=3');
  assert(filtered.data.some((course) => course.id === id));
  assert(filtered.data.every((course) => course.teacher_id === 3));
  assert.deepEqual((await request('/api/courses?teacher_id=999999')).data, []);
  const updated = await request(`/api/courses/${id}`, 'PUT', { course_name: 'Веб-технологии', teacher_id: 2, credits: 0.5 });
  assert.equal(updated.response.status, 200);
  assert.deepEqual(updated.data, { id, course_name: 'Веб-технологии', teacher_id: 2, credits: 0.5 });
  assert(!(await request('/api/courses?teacher_id=3')).data.some((course) => course.id === id));
  const deleted = await request(`/api/courses/${id}`, 'DELETE');
  assert.equal(deleted.response.status, 204);
  assert.equal(deleted.data, null);
  assert.equal((await request(`/api/courses/${id}`)).response.status, 404);
  assert.equal((await request(`/api/courses/${id}`, 'DELETE')).response.status, 404);
  await request(`/api/courses/${other.data.id}`, 'DELETE');
});

test('credits отклоняет неположительные значения и неверные типы на POST и PUT', async () => {
  const { data: course } = await request('/api/courses', 'POST', valid);
  for (const credits of [0, -1, null, false, true, '3', 'abc', [], {}, '']) {
    for (const [route, method] of [['/api/courses', 'POST'], [`/api/courses/${course.id}`, 'PUT']]) {
      const result = await request(route, method, { ...valid, credits });
      assert.equal(result.response.status, 400, `${method}: ${JSON.stringify(credits)}`);
      assert.equal(typeof result.data.error, 'string');
    }
  }
  assert.equal((await request('/api/courses', 'POST', { course_name: 'Курс', teacher_id: 1 })).response.status, 400);
  assert.deepEqual((await request(`/api/courses/${course.id}`)).data, course);
  await request(`/api/courses/${course.id}`, 'DELETE');
});

test('валидация названия, преподавателя, JSON и полной замены PUT', async () => {
  for (const body of [null, [], {}, { ...valid, course_name: '   ' }, { ...valid, course_name: 5 }, { ...valid, course_name: 'x'.repeat(201) }, { ...valid, teacher_id: '3' }, { ...valid, teacher_id: 1.5 }, { ...valid, teacher_id: 999999 }, { ...valid, teacher_name: 'Лишнее поле' }]) {
    assert.equal((await request('/api/courses', 'POST', body)).response.status, 400, JSON.stringify(body));
  }
  const { data: course } = await request('/api/courses', 'POST', valid);
  assert.equal((await request(`/api/courses/${course.id}`, 'PUT', { credits: 2 })).response.status, 400);
  assert.equal((await request('/api/courses/999999', 'PUT', valid)).response.status, 404);
  const malformed = await fetch(origin + '/api/courses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{broken' });
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error, 'Некорректный JSON');
  const infinite = await fetch(origin + '/api/courses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"course_name":"Курс","teacher_id":1,"credits":1e999}' });
  assert.equal(infinite.status, 400);
  const huge = await request('/api/courses', 'POST', { ...valid, course_name: 'x'.repeat(20000) });
  assert.equal(huge.response.status, 413);
  await request(`/api/courses/${course.id}`, 'DELETE');
});

test('ID и фильтр проверяются, неверные запросы не меняют данные', async () => {
  const previous = (await request('/api/courses')).data;
  for (const id of ['0', '-1', 'abc', '1.5', '9007199254740992']) {
    for (const method of ['GET', 'PUT', 'DELETE']) assert.equal((await request(`/api/courses/${id}`, method, method === 'PUT' ? valid : undefined)).response.status, 400);
  }
  for (const query of ['teacher_id=', 'teacher_id=0', 'teacher_id=-1', 'teacher_id=abc', 'teacher_id=1.5', 'teacher_id=1&teacher_id=3', 'teacher_id=3%20OR%201=1']) {
    assert.equal((await request(`/api/courses?${query}`)).response.status, 400, query);
  }
  assert.deepEqual((await request('/api/courses')).data, previous);
});

test('SQL-строка сохраняется как данные', async () => {
  const name = "Курс '); DROP TABLE courses; -- <script>alert(1)</script>";
  const created = await request('/api/courses', 'POST', { ...valid, course_name: name });
  assert.equal(created.response.status, 201);
  assert.equal((await request(`/api/courses/${created.data.id}`)).data.course_name, name);
  assert.equal((await request('/api/courses')).response.status, 200);
  await request(`/api/courses/${created.data.id}`, 'DELETE');
});

test('файл SQLite сохраняется после повторного открытия, схема и FK корректны', () => {
  const filename = path.join(directory, 'persistent', 'courses.sqlite');
  let local = openStore(filename);
  const columns = local.db.prepare('PRAGMA table_info(courses)').all().map((column) => column.name);
  assert.deepEqual(columns, ['id', 'course_name', 'teacher_id', 'credits']);
  assert.equal(local.db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  const created = local.createCourse({ ...valid, credits: 0.5 });
  assert.throws(() => local.db.prepare('INSERT INTO courses(course_name, teacher_id, credits) VALUES (?, ?, ?)').run('Курс', 999, 3));
  assert.throws(() => local.db.prepare('INSERT INTO courses(course_name, teacher_id, credits) VALUES (?, ?, ?)').run('Курс', 1, 0));
  local.close();
  assert.equal(readFileSync(filename).subarray(0, 15).toString(), 'SQLite format 3');
  local = openStore(filename);
  try {
    assert.deepEqual({ ...local.getCourse(created.id) }, { ...created });
    assert.equal(local.listTeachers().length, 3);
    local.deleteCourse(created.id);
  } finally { local.close(); }
  local = openStore(filename);
  try {
    assert.equal(local.getCourse(created.id), undefined);
    assert.equal(local.listCourses().length, 0);
    assert.equal(local.listTeachers().length, 3);
    assert.deepEqual(local.db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { local.close(); }
});
