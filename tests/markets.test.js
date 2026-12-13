import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateMapOdds,
  buildEventPool,
  buildAmountSectors,
  potentialWin,
  POOL_MIN,
  POOL_MAX,
  KILLS_RANGE,
} from '../public/js/core/markets.js';
import { mockMapOdds } from '../server/odds-service.js';

const SAMPLE = {
  winner: { p1: 1.95, p2: 1.85 },
  kills: [
    { line: 44.5, over: 1.7, under: 2.2 },
    { line: 48.5, over: 1.95, under: 1.85 },
    { line: 52.5, over: 2.1, under: 1.72 },
    { line: 56.5, over: 2.5, under: 1.5 },
  ],
  duration: [
    { line: 33.5, over: 1.9, under: 1.9 },
    { line: 36.5, over: 2.05, under: 1.76 },
    { line: 39.5, over: 2.4, under: 1.6 },
  ],
  parity: { even: 1.9, odd: 1.9 },
  tormentor: { p1: 2.05, p2: 1.8 },
  roshan: [
    { line: 2.5, over: 1.6, under: 2.3 },
    { line: 3.5, over: 1.92, under: 1.88 },
  ],
};

test('validateMapOdds принимает корректную линию', () => {
  const r = validateMapOdds(SAMPLE);
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
});

test('validateMapOdds отклоняет мусор и перечисляет ошибки', () => {
  assert.equal(validateMapOdds(null).ok, false);
  assert.equal(validateMapOdds([]).ok, false);
  const bad = { ...SAMPLE, winner: { p1: 0.5, p2: 1.8 }, kills: [] };
  const r = validateMapOdds(bad);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.startsWith('winner.p1')));
  assert.ok(r.errors.some((e) => e.startsWith('kills')));
});

test('buildEventPool: 14 секторов, в допустимом диапазоне 12–300, без предупреждений', () => {
  const { events, warnings } = buildEventPool(SAMPLE, { map: 1, p1Name: 'Team Spirit', p2Name: 'Team Falcons' });
  assert.equal(warnings.length, 0);
  assert.ok(events.length >= POOL_MIN && events.length <= POOL_MAX);
  assert.equal(events.length, 14);
});

test('buildEventPool: формат подписей и рынки по ТЗ', () => {
  const { events } = buildEventPool(SAMPLE, { map: 1, p1Name: 'Team Spirit', p2Name: 'Team Falcons' });
  const byMarket = (m) => events.filter((e) => e.market === m);

  assert.equal(byMarket('winner').length, 2);
  assert.ok(events.some((e) => e.label === 'П1 (Карта 1) • 1.95'));
  assert.ok(events.some((e) => e.label === 'П2 (Карта 1) • 1.85'));

  assert.ok(byMarket('kills').length >= 2 && byMarket('kills').length <= 3);
  assert.ok(byMarket('duration').length >= 2 && byMarket('duration').length <= 3);

  assert.equal(byMarket('parity').length, 2);
  assert.ok(events.some((e) => e.label === 'Убийства Чёт • 1.90'));
  assert.ok(events.some((e) => e.label === 'Убийства Нечёт • 1.90'));

  assert.ok(events.some((e) => e.label === '1-й Торментор: П1 • 2.05'));
  assert.ok(events.some((e) => e.label === '1-й Торментор: П2 • 1.80'));

  // Рошаны: выбрана линия 3.5 — самая сбалансированная
  assert.equal(byMarket('roshan').length, 2);
  assert.ok(byMarket('roshan').every((e) => e.label.includes(' 3.5 ')));
});

test('buildEventPool: тоталы берутся только в диапазоне 1.85–2.60 и с лучшими кэфами', () => {
  const { events } = buildEventPool(SAMPLE, { map: 1, p1Name: 'A', p2Name: 'B' });
  for (const e of events.filter((x) => x.market === 'kills' || x.market === 'duration')) {
    assert.ok(e.odds >= KILLS_RANGE.min && e.odds <= KILLS_RANGE.max, `${e.label} вне диапазона`);
  }
  const killOdds = events.filter((x) => x.market === 'kills').map((x) => x.odds);
  // Самые высокие кэфы в диапазоне: 2.10 (ТБ 52.5) должен попасть, 1.70 — нет (вне диапазона)
  assert.ok(killOdds.includes(2.1));
  assert.ok(!killOdds.includes(1.7));
});

test('potentialWin: сумма × кэф, до копеек', () => {
  assert.equal(potentialWin(1250, 1.95), 2437.5);
  assert.equal(potentialWin(100, 1.85), 185);
  assert.equal(potentialWin(333, 2.07), 689.31);
});

test('mockMapOdds: детерминирован и всегда проходит проверку; пул 12–300 для всех матчей и карт', () => {
  const matches = [
    { id: 'dl30-01', team1: 'Team Spirit', team2: 'Team Falcons' },
    { id: 'dl30-02', team1: 'BB Team', team2: 'Liquid' },
    { id: 'dl30-03', team1: 'Tundra', team2: 'Gaimin Gladiators' },
    { id: 'dl30-04', team1: 'Team Spirit', team2: 'Tundra' },
    { id: 'dl30-05', team1: 'Team Falcons', team2: 'Liquid' },
    { id: 'dl30-06', team1: 'BB Team', team2: 'Gaimin Gladiators' },
  ];
  for (const m of matches) {
    for (const map of [1, 2, 3]) {
      const a = mockMapOdds(m, map);
      const b = mockMapOdds(m, map);
      assert.deepEqual(a, b, 'мок должен быть детерминированным');
      assert.equal(validateMapOdds(a).ok, true);
      const { events, warnings } = buildEventPool(a, { map, p1Name: m.team1, p2Name: m.team2 });
      assert.equal(warnings.length, 0, `${m.id}/map${map}: ${warnings.join('; ')}`);
      assert.ok(events.length >= POOL_MIN && events.length <= POOL_MAX, `${m.id}/map${map}: ${events.length}`);
    }
  }
});

test('mapsInFormat: Bo5 — пять карт, Bo3 — три, без формата — три', async () => {
  const { mapsInFormat, MAX_MAPS } = await import('../public/js/core/markets.js');
  assert.equal(mapsInFormat('Bo5'), 5);
  assert.equal(mapsInFormat('bo5'), 5);
  assert.equal(mapsInFormat('Bo3'), 3);
  assert.equal(mapsInFormat('Bo1'), 1);
  assert.equal(mapsInFormat('Bo7'), MAX_MAPS);
  assert.equal(mapsInFormat(''), 3);
  assert.equal(mapsInFormat(undefined), 3);
});

test('buildAmountSectors: по умолчанию 14 сумм, целые, уникальные, в диапазоне', () => {
  const values = buildAmountSectors(67, 228);
  assert.equal(values.length, 14);
  assert.equal(new Set(values).size, 14);
  assert.ok(values.every((v) => Number.isInteger(v) && v >= 67 && v <= 228));
});

test('buildAmountSectors: число секторов из параметра, но не больше целых сумм и не меньше двух', () => {
  assert.equal(buildAmountSectors(67, 228, 5).length, 5);
  assert.equal(buildAmountSectors(1, 12, 50).length, 12);
  assert.equal(buildAmountSectors(67, 228, 1).length, 2);
});

test('buildAmountSectors: каждая сумма — в своей равной части диапазона, но значения меняются', () => {
  const min = 67;
  const max = 228;
  const n = 10;
  const width = max - min + 1;
  const runs = Array.from({ length: 200 }, () => buildAmountSectors(min, max, n));
  for (const values of runs) {
    [...values].sort((a, b) => a - b).forEach((v, i) => {
      const lo = min + Math.floor((width * i) / n);
      const hi = min + Math.floor((width * (i + 1)) / n) - 1;
      assert.ok(v >= lo && v <= hi, `сумма ${v} вне части ${i}: ${lo}–${hi}`);
    });
  }
  assert.ok(new Set(runs.map((r) => r.join(','))).size > 1, 'значения не должны повторяться от раза к разу');
});

test('buildAmountSectors: значения распределены по всему диапазону, а не скапливаются', () => {
  // Половина частей лежит ниже середины диапазона, значит и половина сумм тоже
  const runs = Array.from({ length: 600 }, () => buildAmountSectors(100, 1100, 10));
  const all = runs.flat();
  const lowHalf = all.filter((v) => v < 600).length / all.length;
  assert.ok(Math.abs(lowHalf - 0.5) < 0.03, `доля нижней половины ${lowHalf}`);
});

test('buildAmountSectors: узкий диапазон — все суммы по одной', () => {
  const values = buildAmountSectors(1, 12);
  assert.deepEqual([...values].sort((a, b) => a - b), Array.from({ length: 12 }, (_, i) => i + 1));
});

test('buildAmountSectors: минимум 2 суммы, ОТ больше ДО обязательно', () => {
  assert.deepEqual([...buildAmountSectors(100, 101)].sort((a, b) => a - b), [100, 101]);
  assert.throws(() => buildAmountSectors(100, 100), RangeError);
});
