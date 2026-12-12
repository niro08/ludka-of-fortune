// Хранилище в JSON-файлах без зависимостей: атомарная запись и очередь на каждый файл,
// чтобы параллельные запросы не теряли данные друг друга.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Каталог данных. Переопределяется переменной DATA_DIR (удобно для тестов). */
export const DATA_DIR = process.env.DATA_DIR || path.join(HERE, '..', 'data');

export function dataFile(name) {
  return path.join(DATA_DIR, name);
}

/** Читает JSON. Нет файла или он повреждён — возвращает fallback. */
export async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    if (err instanceof SyntaxError) {
      console.warn(`[store] файл повреждён, используем пустое значение: ${path.basename(file)}`);
      return fallback;
    }
    throw err;
  }
}

/** Атомарная запись: во временный файл, затем переименование. Вызывать через serialize. */
export async function writeJsonFile(file, data) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await rename(tmp, file);
}

const queues = new Map();

/** Выполняет fn после всех предыдущих операций с тем же файлом. */
export function serialize(file, fn) {
  const prev = queues.get(file) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  queues.set(file, next);
  return next;
}
