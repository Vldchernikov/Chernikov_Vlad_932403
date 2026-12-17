# SQLite и вычисление серии привычки

Реализация находится в `backend/database.js`. Подключение выполняется через `DatabaseSync` встроенного модуля Node.js `node:sqlite`.

## Схема из приложения

```sql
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
```

- `habits` содержит саму привычку и последние рассчитанные показатели.
- `habit_logs` — источник истории: одна строка соответствует одной привычке в один день.
- `STRICT` ограничивает типы данных таблиц.
- `CHECK` запрещает пустые названия, отрицательную серию и неправильные календарные даты в журнале.
- `UNIQUE(habit_id, date)` не допускает несколько отметок за один день.
- `ON DELETE CASCADE` удаляет все отметки вместе с привычкой. `PRAGMA foreign_keys = ON` включает проверку внешнего ключа на соединении.
- `COLLATE NOCASE` и `UNIQUE` дают ограничение имени на уровне SQLite. Полное сравнение русского регистра и Unicode выполняется дополнительно кодом приложения: NFC для сохранённого имени, NFKC и `toLocaleLowerCase('ru-RU')` для сравнения, с предварительным удалением лишних пробелов.

## SQL текущей серии из приложения

Параметр `:today` передаётся из серверного JavaScript как `ГГГГ-ММ-ДД`. Он вычисляется в `Asia/Tomsk` один раз на запрос. SQL не использует UTC-дату `date('now')` в качестве сегодняшнего дня.

```sql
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
  last_date = (SELECT last_date FROM computed WHERE computed.id = habits.id);
```

### Последняя отметка

`latest` находит последнюю дату каждой привычки не позже `:today`. Строковый порядок ISO-дат `ГГГГ-ММ-ДД` совпадает с календарным порядком, поэтому здесь применим `MAX(date)`.

### Начало и продолжение серии

Начальная часть `series` выбирает только привычки с последней отметкой сегодня или вчера. Вчерашняя отметка оставляет серию действующей: сегодняшний день ещё можно выполнить.

Рекурсивная часть присоединяет отметку ровно за предыдущий день и увеличивает длину на один. Когда такой записи нет, соединение не возвращает следующую строку и ветка рекурсии прекращается. Отметки до пропуска к текущей серии не добавляются.

### Итог

`computed` присоединяет расчёт ко всем привычкам. `MAX(series.length)` — полная длина найденной цепочки. Если якоря нет, `COALESCE(..., 0)` возвращает ноль. `last_date` при разрыве остаётся датой последней реальной отметки; для привычки без отметок это `NULL`.

`UPDATE` сохраняет результат в `habits`. Поля `streak` и `last_date` являются производными от журнала. Пересчёт выполняется при чтении списка или привычки и при изменениях, поэтому наступление нового дня учитывается даже без новой отметки.

## Отметка, отмена и транзакция

Создание отметки использует подготовленный запрос:

```sql
INSERT INTO habit_logs(habit_id, date)
VALUES (?, ?)
ON CONFLICT(habit_id, date) DO NOTHING;
```

Повторная отметка не создаёт вторую строку и не увеличивает серию. Новая отметка возвращает `created: true`, повторная — `false`.

Отмена удаляет только сегодняшний день:

```sql
DELETE FROM habit_logs WHERE habit_id = ? AND date = ?;
```

После отмены серия пересчитывается по оставшимся данным. Если вчера и позавчера отмечены, их серия сохраняется. Повторная отмена не изменяет историю и возвращает `removed: false`.

Изменение журнала и пересчёт выполняются в одной транзакции: `BEGIN IMMEDIATE`, затем SQL-операции и `COMMIT`. При ошибке используется `ROLLBACK`. Благодаря этому журнал и сохранённые показатели не расходятся после частично выполненной операции.

Именованные параметры `:today`, `:id` и позиционные параметры `?` передаются через `prepare` и `run`/`get`/`all`; пользовательские значения не вставляются в SQL конкатенацией строк.

## Четыре примера

Пусть сегодня 15 декабря 2026 года.

| Отметки привычки | Текущая серия | Последняя дата | Почему |
|---|---:|---|---|
| Нет отметок | 0 | `NULL` | Нет начала цепочки |
| 13, 14 и 15 декабря | 3 | 15 декабря | Три последовательных дня до сегодня |
| 11, 12, 13 и 14 декабря | 4 | 14 декабря | Якорь вчера, сегодняшний день ещё не пропущен |
| 8, 9 и 12 декабря | 0 | 12 декабря | Последняя отметка раньше вчера, текущая серия прервана |

Если имеются отметки 9, 10, 13, 14 и 15 декабря, серия равна 3: пропуски 11–12 декабря отделяют старую цепочку от текущей.

## Прогресс за семь дней

Показатель не заменяет текущую серию. Он считает все отметки в последних семи календарных днях, включая сегодня:

```sql
SELECT COUNT(*)
FROM habit_logs
WHERE habit_id = :id
  AND date BETWEEN date(:today, '-6 days') AND :today;
```

Например, отметки 9, 11 и 15 декабря дают 3 из 7 дней, или 43% после округления. При этом серия равна 1, потому что 14 декабря не отмечено.

## Даты и календарь

Дата отметки определяется сервером, а не телом клиентского запроса. Для чтения календаря передаётся месяц `ГГГГ-ММ`; JavaScript проверяет его и вычисляет границы, затем SQL выбирает журнал:

```sql
SELECT date
FROM habit_logs
WHERE habit_id = ? AND date BETWEEN ? AND ?
ORDER BY date;
```

Границы месяца и переходы по дням рассчитываются календарными операциями, включая смену года и 29 февраля. Часовой пояс влияет на выбор сегодняшнего дня; сохранённые даты журнала являются календарными днями без времени.
