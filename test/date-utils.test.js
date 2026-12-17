import test from 'node:test';
import assert from 'node:assert/strict';
import { dayInZone, isDay, addDays, monthRange } from '../backend/date-utils.js';

// Проверяем переход суток по серверному часовому поясу, а не по настройкам браузера или UTC.
test('дата Томска определяется по часовому поясу, а не дате UTC', () => {
  assert.equal(dayInZone(new Date('2026-12-14T16:59:59Z')), '2026-12-14');
  assert.equal(dayInZone(new Date('2026-12-14T17:00:00Z')), '2026-12-15');
  assert.equal(dayInZone(new Date('2026-12-14T17:01:00Z')), '2026-12-15');
  assert.equal(dayInZone(new Date('2026-12-14T17:01:00Z'), 'UTC'), '2026-12-14');
});

test('dayInZone отклоняет невалидную дату и неизвестный часовой пояс', () => {
  assert.throws(() => dayInZone(new Date('invalid')), TypeError);
  assert.throws(() => dayInZone('2026-12-15'), TypeError);
  assert.throws(() => dayInZone(null), TypeError);
  assert.throws(() => dayInZone(new Date('2026-12-15T05:00:00Z'), 'Invalid/TimeZone'), RangeError);
});

// Корректный формат не гарантирует существование даты: отдельно проверяем високосные и невозможные дни.
test('isDay проверяет реальный календарный день и строгий формат', () => {
  for (const day of ['2026-12-15', '2024-02-29', '2000-02-29', '2026-01-01', '1970-01-01', '1969-12-31', '0001-01-01', '9999-12-31']) assert.equal(isDay(day), true, day);
  for (const day of ['2026-02-29', '1900-02-29', '2024-02-30', '2026-04-31', '2026-00-01', '2026-13-01', '2026-01-00', '2026-01-32', '2026-1-01', '2026-01-1', '2026-12-15T00:00:00Z', '0000-01-01', '10000-01-01', '', null, undefined, 20261215]) {
    assert.equal(isDay(day), false, String(day));
  }
});

// Переходы между месяцами и годами проверяем на конкретных датах, включая 29 февраля.
test('addDays корректно пересекает границы месяца, года и високосного дня', () => {
  assert.equal(addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2024-02-29', 1), '2024-03-01');
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(addDays('2024-03-01', -2), '2024-02-28');
  assert.equal(addDays('2026-12-15', 0), '2026-12-15');
  assert.equal(addDays('1970-01-01', -1), '1969-12-31');
  assert.equal(addDays('0001-01-01', 1), '0001-01-02');
});

test('addDays отклоняет неверный ввод и выход за годы 0001–9999', () => {
  assert.throws(() => addDays('2026-02-29', 1), RangeError);
  assert.throws(() => addDays('2026-12-15', 0.5), RangeError);
  assert.throws(() => addDays('0001-01-01', -1), RangeError);
  assert.throws(() => addDays('9999-12-31', 1), RangeError);
});

test('monthRange возвращает реальные границы и число дней месяца', () => {
  assert.deepEqual(monthRange('2024-02'), { first: '2024-02-01', last: '2024-02-29', days: 29 });
  assert.deepEqual(monthRange('2026-02'), { first: '2026-02-01', last: '2026-02-28', days: 28 });
  assert.deepEqual(monthRange('2026-04'), { first: '2026-04-01', last: '2026-04-30', days: 30 });
  assert.deepEqual(monthRange('2026-12'), { first: '2026-12-01', last: '2026-12-31', days: 31 });
  assert.deepEqual(monthRange('0001-01'), { first: '0001-01-01', last: '0001-01-31', days: 31 });
  assert.deepEqual(monthRange('9999-12'), { first: '9999-12-01', last: '9999-12-31', days: 31 });
});

test('monthRange отклоняет некорректный формат и несуществующий месяц', () => {
  for (const month of ['', '2026-00', '2026-13', '2026-2', '2026-02-01', '0000-01', '10000-01', 'abc', null, undefined, 202612]) {
    assert.throws(() => monthRange(month), RangeError, String(month));
  }
});
