import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export function openStore(filename) {
  if (filename !== ':memory:') mkdirSync(path.dirname(path.resolve(filename)), { recursive: true });
  const db = new DatabaseSync(filename);
  try {
    db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS teachers (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL CHECK(length(trim(name)) > 0)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS courses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        course_name TEXT NOT NULL CHECK(length(trim(course_name)) > 0),
        teacher_id INTEGER NOT NULL REFERENCES teachers(id),
        credits REAL NOT NULL CHECK(credits > 0 AND credits <= 1.7976931348623157e308)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS courses_teacher_id ON courses(teacher_id);
      INSERT OR IGNORE INTO teachers(id, name) VALUES
        (1, 'Иванов Иван Иванович'),
        (2, 'Петров Пётр Петрович'),
        (3, 'Сидорова Анна Сергеевна');
    `);
    const teachers = db.prepare('SELECT id, name FROM teachers ORDER BY id');
    const teacher = db.prepare('SELECT id FROM teachers WHERE id = ?');
    const all = db.prepare('SELECT id, course_name, teacher_id, credits FROM courses ORDER BY id');
    const filtered = db.prepare('SELECT id, course_name, teacher_id, credits FROM courses WHERE teacher_id = ? ORDER BY id');
    const one = db.prepare('SELECT id, course_name, teacher_id, credits FROM courses WHERE id = ?');
    const insert = db.prepare('INSERT INTO courses(course_name, teacher_id, credits) VALUES (?, ?, ?)');
    const update = db.prepare('UPDATE courses SET course_name = ?, teacher_id = ?, credits = ? WHERE id = ?');
    const remove = db.prepare('DELETE FROM courses WHERE id = ?');
    return {
      db,
      listTeachers: () => teachers.all(),
      teacherExists: (id) => Boolean(teacher.get(id)),
      listCourses: (teacherId) => teacherId === undefined ? all.all() : filtered.all(teacherId),
      getCourse: (id) => one.get(id),
      createCourse({ course_name, teacher_id, credits }) {
        const result = insert.run(course_name, teacher_id, credits);
        return one.get(Number(result.lastInsertRowid));
      },
      updateCourse(id, { course_name, teacher_id, credits }) {
        const result = update.run(course_name, teacher_id, credits, id);
        return result.changes ? one.get(id) : undefined;
      },
      deleteCourse: (id) => Boolean(remove.run(id).changes),
      close: () => db.close()
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
