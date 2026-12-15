export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function errorHandler(error, req, res, next) {
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Некорректный JSON' });
  if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Слишком большой запрос' });
  if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
  console.error('Ошибка обработки запроса:', error.message);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
}
