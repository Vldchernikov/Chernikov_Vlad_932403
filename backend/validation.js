import { StoreError } from './database.js';

// ID из URL приходит строкой: принимаем только положительное безопасное целое число.
export function parseId(value) {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new StoreError(400, 'ID должен быть положительным целым числом');
  }
  return Number(value);
}
// Для создания и переименования разрешаем только поле name; его содержимое проверит слой БД.
export function nameFrom(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => key !== 'name')) {
    throw new StoreError(400, 'Передайте JSON-объект только с полем name');
  }
  return body.name;
}
// Дату выполнения задаёт сервер: клиент не может отметить прошлый или будущий день.
export function emptyBody(body) {
  if (body !== undefined && (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length)) {
    throw new StoreError(400, 'Дата отметки определяется сервером; тело запроса должно быть пустым');
  }
}
