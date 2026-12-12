import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseOdds,
  templateRows,
  buildManualPool,
  demoOddsForName,
  POOL_MIN,
  POOL_MAX,
} from '../public/js/core/markets.js';
import { mockMapOdds } from '../server/odds-service.js';

test('parseOdds: точка и запятая, границы диапазона', () => {
  assert.equal(parseOdds('1.95'), 1.95);
  assert.equal(parseOdds(' 1,95 '), 1.95);
  assert.equal(parseOdds('100'), null); // верхняя граница исключена
  assert.equal(parseOdds('1'), null);
  assert.equal(parseOdds(''), null);
  assert.equal(parseOdds('abc'), null);
  assert.equal(parseOdds('-2'), null);
  assert.equal(parseOdds('1.2.3'), null);
  assert.equal(parseOdds(undefined), null);
});

test('templateRows: 14 предсозданных пар, названия содержат карту и команды', () => {
  const rows = templateRows(2, 'Team Spirit', 'Team Falcons');
  assert.equal(rows.length, 14);
  assert.equal(rows[0].name, 'П1 (Карта 2)');
  assert.equal(rows[0].team, 'Team Spirit');
  assert.equal(rows[1].team, 'Team Falcons');
  assert.ok(rows.every((r) => r.odds === ''));
});

test('buildManualPool: 14 заполненных строк собираются в пул с нужной подписью', () => {
  const rows = templateRows(1, 'A', 'B').map((r, i) => ({ ...r, odds: (1.9 + i / 100).toFixed(2) }));
  const { events, errors } = buildManualPool(rows, { map: 1 });
  assert.deepEqual(errors, []);
  assert.equal(events.length, 14);
  assert.equal(events[0].label, 'П1 (Карта 1) • 1.90');
  assert.equal(events[0].detail, 'П1 (Карта 1) — A');
});

test('buildManualPool: пустые строки пропускаются, но общее число должно быть от 2 до 300', () => {
  const rows = templateRows(1, 'A', 'B').map((r, i) => ({ ...r, odds: i < 1 ? '2.00' : '' }));
  const { events, errors } = buildManualPool(rows, { map: 1 });
  assert.equal(events.length, 0);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Заполнено 1/);
});

test('buildManualPool: два события — достаточно для колеса', () => {
  const rows = [{ name: 'Событие A', odds: '1.90' }, { name: 'Событие B', odds: '2.10' }];
  const { events, errors } = buildManualPool(rows, { map: 2 });
  assert.deepEqual(errors, []);
  assert.equal(events.length, 2);
});

test('buildManualPool: больше 20 строк — ошибка', () => {
  const rows = Array.from({ length: POOL_MAX + 1 }, (_, i) => ({ name: `Событие ${i}`, odds: '2.10' }));
  const { errors } = buildManualPool(rows, { map: 3 });
  assert.ok(errors.some((e) => e.includes(`${POOL_MIN}–${POOL_MAX}`)));
});

test('buildManualPool: неверный коэффициент и пустое название указываются по строке', () => {
  const rows = templateRows(1, 'A', 'B').map((r, i) => ({ ...r, odds: '2.00' }));
  rows[3].odds = '0.5';
  rows[4].name = '   ';
  const { errors } = buildManualPool(rows, { map: 1 });
  assert.ok(errors.some((e) => e.includes('Убийства ТМ 44.5')));
  assert.ok(errors.some((e) => e.includes('Строка 5')));
});

test('buildManualPool: одинаковые названия допустимы (разные коэффициенты)', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ name: 'Убийства ТБ 52.5', odds: String(2 + i / 10) }));
  const { events, errors } = buildManualPool(rows, { map: 1 });
  assert.deepEqual(errors, []);
  assert.equal(events.length, 12);
});

test('demoOddsForName: сопоставляет предсозданные названия с демо-линией', () => {
  const odds = {
    winner: { p1: 1.8, p2: 2.1 },
    tormentor: { p1: 2.0, p2: 1.9 },
    parity: { even: 1.95, odd: 1.85 },
    kills: [{ line: 44.5, over: 1.9, under: 1.95 }],
    duration: [{ line: 33.5, over: 2.2, under: 1.7 }],
    roshan: [{ line: 3.5, over: 1.92, under: 1.88 }],
  };
  assert.equal(demoOddsForName('П1 (Карта 1)', odds), 1.8);
  assert.equal(demoOddsForName('П2 (Карта 3)', odds), 2.1);
  assert.equal(demoOddsForName('1-й Торментор: П2', odds), 1.9);
  assert.equal(demoOddsForName('Убийства Чёт', odds), 1.95);
  assert.equal(demoOddsForName('Убийства Нечёт', odds), 1.85);
  assert.equal(demoOddsForName('Убийства ТБ 44.5', odds), 1.9);
  assert.equal(demoOddsForName('Убийства ТМ 44.5', odds), 1.95);
  assert.equal(demoOddsForName('Длит. ТБ 33.5 мин', odds), 2.2);
  assert.equal(demoOddsForName('Длит. ТМ 33.5 мин', odds), 1.7);
  assert.equal(demoOddsForName('Рошаны ТМ 3.5', odds), 1.88);
  // Линии, которых нет в демо, остаются пустыми
  assert.equal(demoOddsForName('Убийства ТБ 52.5', odds), null);
  assert.equal(demoOddsForName('Произвольное событие', odds), null);
});

test('демо-линия заполняет весь шаблон: пул собирается из templateRows целиком', () => {
  const match = { id: 'dl30-01', team1: 'Team Spirit', team2: 'Team Falcons' };
  const demo = mockMapOdds(match, 1);
  const rows = templateRows(1, match.team1, match.team2).map((r) => {
    const v = demoOddsForName(r.name, demo);
    return { ...r, odds: v == null ? '' : v.toFixed(2) };
  });
  const filled = rows.filter((r) => r.odds !== '').length;
  // Все линии шаблона есть в моке, поэтому заполнены все 14 строк
  assert.equal(filled, 14);
  const { errors } = buildManualPool(rows, { map: 1 });
  assert.deepEqual(errors, []);
});
