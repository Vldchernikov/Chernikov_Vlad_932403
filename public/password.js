export function parseOptions(params) {
  for (const key of ['length', 'includeSymbols']) {
    if (params.getAll(key).length > 1) throw new Error(`Параметр ${key} должен быть указан один раз`);
  }
  const rawLength = params.get('length') ?? '12';
  const length = Number(rawLength);
  if (!/^\d+$/.test(rawLength) || !Number.isInteger(length) || length < 1 || length > 64) {
    throw new Error('Длина должна быть целым числом от 1 до 64');
  }
  const rawSymbols = params.get('includeSymbols') ?? 'true';
  if (rawSymbols !== 'true' && rawSymbols !== 'false') {
    throw new Error('includeSymbols должен быть true или false');
  }
  return { length, includeSymbols: rawSymbols === 'true' };
}

function secureIndex(max) {
  const value = new Uint32Array(1);
  const limit = Math.floor(4294967296 / max) * max;
  do {
    globalThis.crypto.getRandomValues(value);
  } while (value[0] >= limit);
  return value[0] % max;
}

export function generatePassword(length, includeSymbols, randomIndex = secureIndex) {
  parseOptions(new URLSearchParams({ length: String(length), includeSymbols: String(includeSymbols) }));
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789' + (includeSymbols ? '!@#$%^&*()-_=+[]{};:,.?' : '');
  return Array.from({ length }, () => alphabet[randomIndex(alphabet.length)]).join('');
}
