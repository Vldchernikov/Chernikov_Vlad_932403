import { Router } from 'express';
import { HttpError } from './errors.js';
import { parseId, parseCourse } from './validation.js';

export function createApiRouter(store) {
  const router = Router();
  router.get('/status', (req, res) => res.json({ status: 'ok', database: 'SQLite' }));
  router.get('/teachers', (req, res) => res.json(store.listTeachers()));
  router.get('/courses', (req, res) => {
    const params = new URL(req.originalUrl, 'http://localhost').searchParams;
    if (params.getAll('teacher_id').length > 1) {
      throw new HttpError(400, 'Укажите teacher_id только один раз');
    }
    const teacherId = params.has('teacher_id') ? parseId(params.get('teacher_id'), 'teacher_id') : undefined;
    res.json(store.listCourses(teacherId));
  });
  router.get('/courses/:id', (req, res) => {
    const course = store.getCourse(parseId(req.params.id));
    if (!course) throw new HttpError(404, 'Курс не найден');
    res.json(course);
  });
  router.post('/courses', (req, res) => {
    const course = store.createCourse(parseCourse(req.body, store));
    res.location(`/api/courses/${course.id}`).status(201).json(course);
  });
  router.put('/courses/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (!store.getCourse(id)) throw new HttpError(404, 'Курс не найден');
    const course = store.updateCourse(id, parseCourse(req.body, store));
    res.json(course);
  });
  router.delete('/courses/:id', (req, res) => {
    if (!store.deleteCourse(parseId(req.params.id))) throw new HttpError(404, 'Курс не найден');
    res.status(204).end();
  });
  return router;
}
