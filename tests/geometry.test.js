import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sectorAngle,
  normalize,
  polarToCartesian,
  slicePath,
  sectorIndexAt,
  targetRotation,
  pointInSector,
} from '../public/js/core/geometry.js';

const EPS = 1e-9;

/** Разница углов по модулю 360, в диапазоне (−180, 180]. */
function angleDiff(a, b) {
  const d = normalize(a - b + 180) - 180;
  return Math.abs(d);
}

test('sectorAngle делит окружность на N равных частей', () => {
  assert.equal(sectorAngle(12), 30);
  assert.equal(sectorAngle(14), 360 / 14);
  assert.throws(() => sectorAngle(1), RangeError);
  assert.throws(() => sectorAngle(2.5), RangeError);
});

test('polarToCartesian: 0° — верх, 90° — право, 180° — низ', () => {
  const top = polarToCartesian(100, 100, 50, 0);
  assert.ok(Math.abs(top.x - 100) < EPS && Math.abs(top.y - 50) < EPS);
  const right = polarToCartesian(100, 100, 50, 90);
  assert.ok(Math.abs(right.x - 150) < EPS && Math.abs(right.y - 100) < EPS);
  const bottom = polarToCartesian(100, 100, 50, 180);
  assert.ok(Math.abs(bottom.x - 100) < EPS && Math.abs(bottom.y - 150) < EPS);
});

test('slicePath: флаг большой дуги ставится для секторов шире 180°', () => {
  assert.match(slicePath(0, 0, 10, 0, 90), / 0 1 /);
  assert.match(slicePath(0, 0, 10, 0, 270), / 1 1 /);
});

test('sectorIndexAt: центр каждого сектора под указателем даёт его индекс', () => {
  for (const n of [2, 12, 13, 14, 16, 20]) {
    const theta = 360 / n;
    for (let k = 0; k < n; k++) {
      const rot = -(k + 0.5) * theta; // колесный угол центра сектора стоит под указателем
      assert.equal(sectorIndexAt(rot, n), k, `n=${n}, k=${k}`);
    }
  }
});

test('sectorIndexAt корректен при произвольном накопленном вращении', () => {
  const n = 14;
  for (let i = 0; i < 500; i++) {
    const rot = (Math.random() - 0.5) * 20000;
    const idx = sectorIndexAt(rot, n);
    assert.ok(idx >= 0 && idx < n);
    // Указатель действительно внутри сектора idx
    const a = normalize(-rot);
    const theta = 360 / n;
    assert.ok(a >= idx * theta - EPS && a < (idx + 1) * theta + EPS);
  }
});

test('targetRotation: указатель приходит ровно в заданную точку, докрутка вперёд', () => {
  for (let i = 0; i < 2000; i++) {
    const from = (Math.random() - 0.5) * 5000;
    const wheelAngle = Math.random() * 360;
    const turns = 6 + Math.floor(Math.random() * 4); // 6..9
    const r = targetRotation(from, wheelAngle, turns);

    // 1) Точка под указателем совпадает с заданной
    assert.ok(angleDiff(normalize(r), normalize(-wheelAngle)) < 1e-7, 'угол не совпал');
    // 2) Вращение вперёд на целое число оборотов плюс доля < 360
    const travel = r - from;
    assert.ok(travel >= turns * 360 - EPS, 'недокрутили');
    assert.ok(travel < (turns + 1) * 360 + EPS, 'перекрутили больше, чем на оборот');
  }
});

test('targetRotation + sectorIndexAt: выбранный сектор действительно останавливается под указателем', () => {
  const n = 14;
  for (let k = 0; k < n; k++) {
    const a = pointInSector(n, k, 0.5);
    const r = targetRotation(123.4, a, 7);
    assert.equal(sectorIndexAt(r, n), k);
  }
});

test('pointInSector: точка остановки в пределах 15–85% сектора', () => {
  const n = 14;
  const theta = 360 / n;
  for (let i = 0; i <= 100; i++) {
    const ratio = i / 100;
    for (let k = 0; k < n; k++) {
      const a = pointInSector(n, k, ratio);
      const local = a - k * theta;
      assert.ok(local >= 0.15 * theta - EPS && local <= 0.85 * theta + EPS);
    }
  }
});
