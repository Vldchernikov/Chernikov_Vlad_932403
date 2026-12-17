// Сегодня определяется по часовому поясу сервера, по умолчанию Asia/Tomsk.
export function dayInZone(now = new Date(), timeZone = 'Asia/Tomsk') {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new TypeError('Некорректная дата');
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const year = parts.find((part) => part.type === 'year').value.padStart(4, '0');
  const month = parts.find((part) => part.type === 'month').value;
  const day = parts.find((part) => part.type === 'day').value;
  return `${year}-${month}-${day}`;
}

// Проверяем не только запись YYYY-MM-DD, но и реальность дня: 30 февраля не пройдёт.
export function isDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number(value.slice(0, 4)) < 1) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// UTC используется для календарных вычислений без сдвига дня из-за местного времени.
export function addDays(day, offset) {
  if (!isDay(day) || !Number.isInteger(offset)) throw new RangeError('Некорректная дата или смещение');
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  const result = date.toISOString().slice(0, 10);
  if (!isDay(result)) throw new RangeError('Дата вне допустимого диапазона');
  return result;
}

// Границы месяца вычисляются календарём Date, поэтому учитываются длина месяца и високосный год.
export function monthRange(month) {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || Number(month.slice(0, 4)) < 1) {
    throw new RangeError('Месяц должен быть в формате ГГГГ-ММ');
  }
  const last = new Date(month + '-01T00:00:00Z');
  last.setUTCMonth(last.getUTCMonth() + 1);
  last.setUTCDate(0);
  return { first: month + '-01', last: last.toISOString().slice(0, 10), days: last.getUTCDate() };
}
