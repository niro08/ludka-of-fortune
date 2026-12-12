import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomIndex, randomFloat, shuffle } from '../public/js/core/rng.js';

test('randomIndex возвращает целые в [0, n)', () => {
  for (let i = 0; i < 5000; i++) {
    const v = randomIndex(14);
    assert.ok(Number.isInteger(v) && v >= 0 && v < 14);
  }
  assert.equal(randomIndex(1), 0);
});

test('randomIndex отклоняет некорректный n', () => {
  assert.throws(() => randomIndex(0), RangeError);
  assert.throws(() => randomIndex(-3), RangeError);
  assert.throws(() => randomIndex(2.5), RangeError);
});

test('randomIndex равномерен: каждая из 14 корзин близка к ожидаемой доле', () => {
  const n = 14;
  const samples = 140_000;
  const counts = new Array(n).fill(0);
  for (let i = 0; i < samples; i++) counts[randomIndex(n)]++;
  const expected = samples / n;
  for (const c of counts) {
    // Допуск ±5% от ожидания — для 10000 на корзину это около 5 сигм
    assert.ok(Math.abs(c - expected) / expected < 0.05, `корзина ${c}, ожидалось ~${expected}`);
  }
});

test('randomFloat в [0, 1)', () => {
  for (let i = 0; i < 2000; i++) {
    const v = randomFloat();
    assert.ok(v >= 0 && v < 1);
  }
});

test('shuffle сохраняет состав и не мутирует исходный массив', () => {
  const src = Array.from({ length: 16 }, (_, i) => i * 10);
  const copy = src.slice();
  const out = shuffle(src);
  assert.deepEqual(src, copy);
  assert.deepEqual([...out].sort((a, b) => a - b), [...src].sort((a, b) => a - b));
});
