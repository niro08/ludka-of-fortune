import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TAU,
  sectorLayout,
  normalize,
  polarToCartesian,
  slicePath,
  sectorAtAngle,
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

test('sectorLayout без весов делит окружность поровну', () => {
  const { angles, starts } = sectorLayout(12);
  assert.ok(angles.every((a) => Math.abs(a - 30) < EPS));
  assert.equal(starts[0], 0);
  assert.ok(Math.abs(starts[11] - 330) < EPS);
  assert.throws(() => sectorLayout(1), RangeError);
  assert.throws(() => sectorLayout(2.5), RangeError);
});

test('sectorLayout с весами: ширина пропорциональна весу, сумма углов 360', () => {
  const { angles, starts } = sectorLayout(3, [1, 3, 6]);
  assert.ok(Math.abs(angles[0] - 36) < EPS);
  assert.ok(Math.abs(angles[1] - 108) < EPS);
  assert.ok(Math.abs(angles[2] - 216) < EPS);
  assert.ok(Math.abs(angles.reduce((s, a) => s + a, 0) - TAU) < EPS);
  assert.deepEqual(starts.map((s) => Math.round(s)), [0, 36, 144]);
});

test('sectorLayout: отвергает нулевые и отрицательные веса, неверную длину', () => {
  assert.throws(() => sectorLayout(2, [1, 0]), RangeError);
  assert.throws(() => sectorLayout(2, [1, -2]), RangeError);
  assert.throws(() => sectorLayout(3, [1, 2]), RangeError);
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

test('sectorIndexAt: центр каждого сектора под указателем даёт его индекс, в том числе при весах', () => {
  const layouts = [
    sectorLayout(2),
    sectorLayout(12),
    sectorLayout(14),
    sectorLayout(4, [1, 5, 2, 8]),
    sectorLayout(3, [90, 1, 40]),
  ];
  for (const layout of layouts) {
    layout.starts.forEach((start, k) => {
      const center = start + layout.angles[k] / 2;
      const rot = -center; // центр сектора k стоит под указателем
      assert.equal(sectorIndexAt(rot, layout), k, `k=${k}`);
    });
  }
});

test('sectorAtAngle: границы относятся к правой стороне, на 360 возвращается первый сектор', () => {
  const layout = sectorLayout(3, [1, 1, 2]);
  assert.equal(sectorAtAngle(0, layout), 0);
  assert.equal(sectorAtAngle(89.999, layout), 0);
  assert.equal(sectorAtAngle(90, layout), 1);
  assert.equal(sectorAtAngle(359.999, layout), 2);
  assert.equal(sectorAtAngle(360, layout), 0);
});

test('sectorIndexAt корректен при произвольном накопленном вращении', () => {
  const layout = sectorLayout(14, [3, 1, 7, 2, 2, 5, 1, 1, 9, 4, 2, 2, 6, 1]);
  for (let i = 0; i < 500; i++) {
    const rot = (Math.random() - 0.5) * 20000;
    const idx = sectorIndexAt(rot, layout);
    assert.ok(idx >= 0 && idx < 14);
    // Указатель действительно внутри сектора idx
    const a = normalize(-rot);
    assert.ok(a >= layout.starts[idx] - EPS && a < layout.starts[idx] + layout.angles[idx] + EPS);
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

test('targetRotation + sectorIndexAt: выбранный сектор останавливается под указателем, в том числе при весах', () => {
  const layout = sectorLayout(5, [10, 1, 4, 2, 3]);
  for (let k = 0; k < 5; k++) {
    const a = pointInSector(layout, k, 0.5);
    const r = targetRotation(123.4, a, 7);
    assert.equal(sectorIndexAt(r, layout), k);
  }
});

test('pointInSector: точка остановки в пределах 15–85% сектора', () => {
  const layout = sectorLayout(4, [1, 5, 2, 8]);
  for (let i = 0; i <= 100; i++) {
    const ratio = i / 100;
    for (let k = 0; k < 4; k++) {
      const a = pointInSector(layout, k, ratio);
      const local = a - layout.starts[k];
      assert.ok(local >= 0.15 * layout.angles[k] - EPS && local <= 0.85 * layout.angles[k] + EPS);
    }
  }
});

test('честность: доля площади сектора совпадает с долей веса', () => {
  const weights = [1, 3, 6];
  const layout = sectorLayout(3, weights);
  const total = weights.reduce((s, w) => s + w, 0);
  weights.forEach((w, k) => {
    assert.ok(Math.abs(layout.angles[k] / TAU - w / total) < EPS);
  });
});
