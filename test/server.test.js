import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../server.js';
import { generatePassword } from '../public/password.js';

let server;
let origin;
before(async () => {
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

test('страницы, статика и параметры маршрута', async () => {
  for (const route of ['/', '/about', '/style.css', '/app.js', '/manifest.json', '/sw.js', '/icons/icon-192.png', '/icons/icon-512.png']) {
    assert.equal((await fetch(origin + route)).status, 200, route);
  }
  assert.deepEqual(await (await fetch(origin + '/api/status')).json(), { status: 'ok', application: 'password-generator' });
  assert.equal((await (await fetch(origin + '/api/status/demo')).json()).application, 'demo');
  assert.equal((await fetch(origin + '/missing')).status, 404);
});

test('значения по умолчанию и запрет кэширования паролей', async () => {
  const response = await fetch(origin + '/api/password');
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(data.length, 12);
  assert.equal(data.password.length, 12);
  assert.equal(data.includeSymbols, true);
});

test('допустимые границы и исключение специальных символов', async () => {
  for (const length of [1, 16, 64]) {
    const response = await fetch(`${origin}/api/password?length=${length}&includeSymbols=false`);
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.password.length, length);
    assert.equal(data.includeSymbols, false);
    assert.match(data.password, /^[a-zA-Z0-9]+$/);
  }
  assert.equal(generatePassword(1, true, (max) => max - 1), '?');
  assert.equal(generatePassword(1, false, (max) => max - 1), '9');
});

test('ошибочные длины и неоднозначные query-параметры дают 400', async () => {
  for (const query of ['length=0', 'length=65', 'length=-1', 'length=1.5', 'length=abc', 'length=', 'length=Infinity', 'length=1e1', 'length=12&length=16', 'includeSymbols=yes', 'includeSymbols=true&includeSymbols=false']) {
    const response = await fetch(`${origin}/api/password?${query}`);
    assert.equal(response.status, 400, query);
    assert.equal(typeof (await response.json()).error, 'string');
  }
});
