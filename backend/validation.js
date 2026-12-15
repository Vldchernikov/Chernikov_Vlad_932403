import { HttpError } from './errors.js';

export function parseId(value, label = 'id') {
  const number = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(number)) {
    throw new HttpError(400, `${label} должен быть положительным целым числом`);
  }
  return number;
}

export function parseCourse(body, store) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Передайте JSON-объект с полями course_name, teacher_id, credits');
  }
  if (Object.keys(body).some((key) => !['course_name', 'teacher_id', 'credits'].includes(key))) {
    throw new HttpError(400, 'Допустимы только поля course_name, teacher_id и credits');
  }
  if (typeof body.course_name !== 'string' || !body.course_name.trim() || body.course_name.trim().length > 200) {
    throw new HttpError(400, 'Название курса должно содержать от 1 до 200 символов');
  }
  if (!Number.isSafeInteger(body.teacher_id) || body.teacher_id <= 0) {
    throw new HttpError(400, 'teacher_id должен быть положительным целым числом');
  }
  if (typeof body.credits !== 'number' || !Number.isFinite(body.credits) || body.credits <= 0) {
    throw new HttpError(400, 'credits должно быть положительным конечным числом');
  }
  if (!store.teacherExists(body.teacher_id)) {
    throw new HttpError(400, 'Преподаватель с таким teacher_id не найден');
  }
  return { course_name: body.course_name.trim(), teacher_id: body.teacher_id, credits: body.credits };
}
