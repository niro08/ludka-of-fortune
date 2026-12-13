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

test('buildAmountSectors: 12–16 сумм, включая ОТ и ДО, все целые, уникальные, в диапазоне', () => {
  const values = buildAmountSectors(100, 5000);
  assert.ok(values.length >= 12 && values.length <= 16);
  assert.ok(values.includes(100));
  assert.ok(values.includes(5000));
  assert.equal(new Set(values).size, values.length);
  assert.ok(values.every((v) => Number.isInteger(v) && v >= 100 && v <= 5000));
});

test('buildAmountSectors: округление к «красивым» шагам', () => {
  const values = buildAmountSectors(100, 5000).filter((v) => v !== 100 && v !== 5000);
  // Для диапазона 100..5000 шаг выбирается крупным, все внутренние значения кратны ему
  const step = [1000, 500, 250, 100, 50, 25, 10, 5, 1].find((s) => values.every((v) => v % s === 0));
  assert.ok(step >= 50, `шаг слишком мелкий: ${step}`);
});

test('buildAmountSectors: узкий диапазон работает (минимум 12 разных сумм)', () => {
  const values = buildAmountSectors(1, 12);
  assert.equal(values.length, 12);
  assert.deepEqual([...values].sort((a, b) => a - b), Array.from({ length: 12 }, (_, i) => i + 1));
});

test('buildAmountSectors: минимум 2 суммы, ОТ и ДО обязательны', () => {
  const values = buildAmountSectors(100, 101);
  assert.equal(values.length, 2);
  assert.deepEqual([...values].sort((a, b) => a - b), [100, 101]);
  assert.throws(() => buildAmountSectors(100, 100), RangeError);
});

test('buildAmountSectors: ошибки ввода', () => {
  assert.throws(() => buildAmountSectors(5000, 100), RangeError);
  assert.throws(() => buildAmountSectors(100, 100), RangeError);
  assert.throws(() => buildAmountSectors(1, 1), RangeError); // один вариант — мало
  assert.throws(() => buildAmountSectors(0, 500), RangeError);
  assert.throws(() => buildAmountSectors(10.5, 500), TypeError);
  assert.throws(() => buildAmountSectors(100, 2_000_000_000), RangeError);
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
