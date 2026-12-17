import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { isDay, monthRange } from './date-utils.js';

// Ошибка слоя данных несёт HTTP-статус, который сервер вернёт клиенту.
export class StoreError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'StoreError';
    this.status = status;
  }
}

// Очищаем пробелы и проверяем длину; нормализация Unicode делает ввод единообразным.
function normalizedName(value) {
  if (typeof value !== 'string') throw new StoreError(400, 'Название должно быть строкой');
  const name = value.normalize('NFC').trim().replace(/\s+/gu, ' ');
  if (!name || name.length > 80) throw new StoreError(400, 'Название должно содержать от 1 до 80 символов');
  return name;
}
// Нормализация и русский регистр помогают отклонять одинаковые названия привычек.
const nameKey = (name) => name.normalize('NFKC').toLocaleLowerCase('ru-RU');

// Открываем файловую БД или временную :memory: для тестов; таблицы создаются при необходимости.
export function openStore(filename) {
  if (filename !== ':memory:') mkdirSync(path.dirname(path.resolve(filename)), { recursive: true });
  const db = new DatabaseSync(filename);
  try {
    // Создаём таблицы; внешний ключ связывает отметки с привычкой и удаляет их вместе с ней.
    db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS habits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(trim(name)) BETWEEN 1 AND 80),
        streak INTEGER NOT NULL DEFAULT 0 CHECK(streak >= 0),
        last_date TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS habit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
        date TEXT NOT NULL CHECK(
          length(date) = 10
          AND date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
          AND substr(date, 1, 4) <> '0000'
          AND date(date, '+0 days') IS NOT NULL
          AND date(date, '+0 days') = date
        ),
        UNIQUE(habit_id, date)
      ) STRICT;
    `);
    // SQL начинает серию с сегодня или вчера и идёт назад по дням до первого пропуска.
    // latest находит последнюю отметку; series рекурсивно ищет вчерашние даты; computed сохраняет длину цепочки.
    // Если последняя отметка раньше вчера, текущая серия равна нулю, но last_date сохраняется.
    const recalculate = db.prepare(`
      WITH RECURSIVE
      latest AS (
        SELECT habit_id, MAX(date) AS last_date
        FROM habit_logs WHERE date <= :today GROUP BY habit_id
      ),
      series(habit_id, day, length) AS (
        SELECT habit_id, last_date, 1 FROM latest
        WHERE last_date IN (:today, date(:today, '-1 day'))
        UNION ALL
        SELECT series.habit_id, logs.date, series.length + 1
        FROM series JOIN habit_logs AS logs
          ON logs.habit_id = series.habit_id
          AND logs.date = date(series.day, '-1 day')
      ),
      computed AS (
        SELECT habits.id, latest.last_date, COALESCE(MAX(series.length), 0) AS streak
        FROM habits
        LEFT JOIN latest ON latest.habit_id = habits.id
        LEFT JOIN series ON series.habit_id = habits.id
        GROUP BY habits.id, latest.last_date
      )
      UPDATE habits SET
        streak = (SELECT streak FROM computed WHERE computed.id = habits.id),
        last_date = (SELECT last_date FROM computed WHERE computed.id = habits.id)
    `);
    // Вместе с привычкой читаем сегодняшнюю отметку и число выполнений за окно сегодня минус 6 дней.
    const selectSql = `
      SELECT habits.id, habits.name, habits.streak, habits.last_date,
        EXISTS(SELECT 1 FROM habit_logs WHERE habit_id = habits.id AND date = :today) AS done_today,
        (SELECT COUNT(*) FROM habit_logs WHERE habit_id = habits.id
          AND date BETWEEN date(:today, '-6 days') AND :today) AS week_count
      FROM habits
    `;
    // Подготовленные SQL-запросы получают значения через параметры, а не через склейку строк.
    const all = db.prepare(selectSql + ' ORDER BY habits.id');
    const one = db.prepare(selectSql + ' WHERE habits.id = :id');
    const exists = db.prepare('SELECT id FROM habits WHERE id = ?');
    const names = db.prepare('SELECT id, name FROM habits');
    const insert = db.prepare('INSERT INTO habits(name) VALUES (?)');
    const update = db.prepare('UPDATE habits SET name = ? WHERE id = ?');
    const remove = db.prepare('DELETE FROM habits WHERE id = ?');
    // UNIQUE(habit_id, date) и ON CONFLICT не позволяют повторной отметке создать дубликат.
    const mark = db.prepare('INSERT INTO habit_logs(habit_id, date) VALUES (?, ?) ON CONFLICT(habit_id, date) DO NOTHING');
    const unmark = db.prepare('DELETE FROM habit_logs WHERE habit_id = ? AND date = ?');
    const logs = db.prepare('SELECT date FROM habit_logs WHERE habit_id = ? AND date BETWEEN ? AND ? ORDER BY date');

    // Изменение отметки и пересчёт серии фиксируются вместе либо полностью отменяются.
    function transaction(action) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = action();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    // Серия пересчитывается и при чтении: после наступления нового дня кеш streak не останется вчерашним.
    function refresh(today) {
      if (!isDay(today)) throw new StoreError(400, 'Некорректная дата');
      recalculate.run({ ':today': today });
    }
    // Приводим результат SQLite к удобному JSON: 0/1 превращаем в boolean, считаем процент недели.
    function present(row) {
      if (!row) return undefined;
      return { ...row, done_today: Boolean(row.done_today), week_total: 7, week_percent: Math.round(row.week_count / 7 * 100) };
    }
    function readOne(id, today) {
      return present(one.get({ ':today': today, ':id': id }));
    }
    // При переименовании исключаем текущую запись из проверки одинаковых названий.
    function checkName(value, excludingId) {
      const name = normalizedName(value);
      if (names.all().some((habit) => habit.id !== excludingId && nameKey(habit.name) === nameKey(name))) {
        throw new StoreError(409, 'Привычка с таким названием уже есть');
      }
      return name;
    }
    return {
      db,
      // Чтение сначала обновляет производные поля из журнала, затем возвращает весь список.
      listHabits(today) {
        return transaction(() => {
          refresh(today);
          return all.all({ ':today': today }).map(present);
        });
      },
      getHabit(id, today) {
        return transaction(() => { refresh(today); return readOne(id, today); });
      },
      // После INSERT берём выданный SQLite ID и читаем готовую запись для ответа API.
      createHabit(value, today) {
        return transaction(() => {
          const result = insert.run(checkName(value));
          refresh(today);
          return readOne(Number(result.lastInsertRowid), today);
        });
      },
      // Сначала проверяем существование ID; изменение имени не затрагивает habit_logs.
      updateHabit(id, value, today) {
        return transaction(() => {
          if (!exists.get(id)) return undefined;
          update.run(checkName(value, id), id);
          refresh(today);
          return readOne(id, today);
        });
      },
      // Включённый FOREIGN KEY с ON DELETE CASCADE очищает связанные отметки автоматически.
      deleteHabit(id) {
        return transaction(() => Boolean(remove.run(id).changes));
      },
      // Записываем сегодня и в той же транзакции обновляем серию и возвращаем карточку.
      markToday(id, today) {
        return transaction(() => {
          if (!exists.get(id)) return undefined;
          if (!isDay(today)) throw new StoreError(400, 'Некорректная дата');
          const created = Boolean(mark.run(id, today).changes);
          refresh(today);
          return { habit: readOne(id, today), created };
        });
      },
      // Удаляем конкретную пару привычка/сегодня и заново вычисляем серию по оставшемуся журналу.
      unmarkToday(id, today) {
        return transaction(() => {
          if (!exists.get(id)) return undefined;
          if (!isDay(today)) throw new StoreError(400, 'Некорректная дата');
          const removed = Boolean(unmark.run(id, today).changes);
          refresh(today);
          return { habit: readOne(id, today), removed };
        });
      },
      // Для календаря нужны только даты выбранной привычки между первым и последним днями месяца.
      listLogs(id, month) {
        if (!exists.get(id)) return undefined;
        const { first, last } = monthRange(month);
        return logs.all(id, first, last).map((row) => row.date);
      },
      close: () => db.close()
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
