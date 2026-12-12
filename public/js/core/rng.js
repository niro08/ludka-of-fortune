// Криптографически стойкий генератор случайных чисел.
// Работает и в браузере, и в Node 19+ (globalThis.crypto).

const cryptoApi = globalThis.crypto;

if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function') {
  throw new Error('Web Crypto API недоступен: честный рандом невозможен');
}

const buffer = new Uint32Array(1);

/** Равномерное 32-битное целое из CSPRNG. */
export function randomUint32() {
  cryptoApi.getRandomValues(buffer);
  return buffer[0];
}

/**
 * Равномерное целое в диапазоне [0, n).
 * Rejection sampling: отбрасываем «хвост», который дал бы смещение от деления по модулю.
 */
export function randomIndex(n) {
  if (!Number.isInteger(n) || n <= 0) {
    throw new RangeError(`randomIndex: n должно быть положительным целым, получено ${n}`);
  }
  const limit = Math.floor(0x100000000 / n) * n; // наибольшее кратное n, < 2^32
  let x;
  do {
    x = randomUint32();
  } while (x >= limit);
  return x % n;
}

/** Равномерное число в [0, 1). */
export function randomFloat() {
  return randomUint32() / 0x100000000;
}

/** Перемешивание Фишера–Йетса на криптогенераторе. Возвращает новый массив. */
export function shuffle(items) {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
