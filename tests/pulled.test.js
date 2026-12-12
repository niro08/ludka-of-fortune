import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeOddsIntoRows, orderPulledFirst, templateRows, demoOddsForName, applyDemoToRows, parseOddsList, applyOddsList, buildManualPool } from '../public/js/core/markets.js';

const LIVE = {
  winner: { p1: 1.65, p2: 2.53 },
  kills: [{ line: 49.5, over: 1.9, under: 1.9 }],
};

test('mergeOddsIntoRows: подтянутые строки помечаются src=live', () => {
  const rows = [
    { name: 'П1 (Карта 1)', odds: '' },
    { name: 'П2 (Карта 1)', odds: '' },
    { name: 'Рошаны ТБ 3.5', odds: '' },
  ];
  const { rows: next } = mergeOddsIntoRows(rows, LIVE);
  assert.equal(next[0].src, 'live');
  assert.equal(next[1].src, 'live');
  assert.equal(next[2].src, undefined, 'строки без живой линии не помечаются');
});

test('mergeOddsIntoRows: тоталы из живой линии не добавляются, даже если строк нет', () => {
  const { rows: next, filled } = mergeOddsIntoRows([], LIVE);
  assert.equal(next.length, 0);
  assert.equal(filled, 0);
});

test('orderPulledFirst: подтянутые строки наверх, порядок внутри групп сохраняется', () => {
  const rows = [
    { name: 'A', odds: '2.00' },
    { name: 'B', odds: '1.50', src: 'live' },
    { name: 'C', odds: '3.00', src: 'demo' },
    { name: 'D', odds: '1.80', src: 'live' },
    { name: 'E', odds: '' },
  ];
  assert.deepEqual(orderPulledFirst(rows).map((r) => r.name), ['B', 'D', 'A', 'C', 'E']);
});

test('orderPulledFirst: не меняет число строк и сами объекты', () => {
  const rows = templateRows(1, 'Team A', 'Team B');
  const out = orderPulledFirst(rows);
  assert.equal(out.length, rows.length);
  assert.ok(out.every((r) => rows.includes(r)));
});

test('demoOddsForName: демо-значение для П1 есть в шаблоне', () => {
  const odds = { winner: { p1: 1.9, p2: 1.9 } };
  assert.equal(demoOddsForName('П1 (Карта 1)', odds), 1.9);
});

test('applyDemoToRows: не перетирает значения из Polymarket и введённые вручную', () => {
  const odds = {
    winner: { p1: 1.9, p2: 1.9 },
    kills: [{ line: 55.5, over: 2.0, under: 1.8 }],
  };
  const rows = [
    { name: 'П1 (Карта 1)', odds: '1.67', src: 'live' },
    { name: 'П2 (Карта 1)', odds: '2.50', src: 'live' },
    { name: 'Убийства ТБ 55.5', odds: '2.06', src: 'live' },
    { name: 'Убийства ТМ 55.5', odds: '1.94', src: 'live' },
    { name: 'Рошаны ТБ 3.5', odds: '3.10' },
  ];
  const { rows: next, filled, kept } = applyDemoToRows(rows, odds);
  assert.deepEqual(next.slice(0, 4).map((r) => r.odds), ['1.67', '2.50', '2.06', '1.94']);
  assert.equal(next[4].odds, '3.10', 'введённое вручную значение не трогается');
  assert.equal(filled, 0);
  assert.equal(kept, 4, 'строки без демо-линии (рошаны) в счёт не идут');
});

test('applyDemoToRows: заполняет пустые строки и обновляет прежние демо-значения', () => {
  const odds = { winner: { p1: 1.9, p2: 2.1 } };
  const rows = [
    { name: 'П1 (Карта 1)', odds: '' },
    { name: 'П2 (Карта 1)', odds: '1.11', src: 'demo' },
    { name: 'Убийства ЧЁТ', odds: '' },
  ];
  const { rows: next, filled, kept } = applyDemoToRows(rows, odds);
  assert.deepEqual(next.map((r) => r.odds), ['1.90', '2.10', '']);
  assert.ok(next.slice(0, 2).every((r) => r.src === 'demo'));
  assert.equal(filled, 2);
  assert.equal(kept, 0);
});

test('parseOddsList: разбирает «название — коэффициент», запятую и разделители', () => {
  const text = [
    'П1 (Карта 1) — 1.55',
    'П2 (Карта 1) - 2,5',
    'Убийства ТБ 49.5 2.1',
    'Убийства ТМ 49.5: 1.8',
    '',
    'нет коэффициента',
    'Рошаны ТБ 3.5 — 99999',
  ].join('\n');
  const { entries, bad } = parseOddsList(text);
  assert.deepEqual(entries, [
    { name: 'П1 (Карта 1)', odds: '1.55' },
    { name: 'П2 (Карта 1)', odds: '2.50' },
    { name: 'Убийства ТБ 49.5', odds: '2.10' },
    { name: 'Убийства ТМ 49.5', odds: '1.80' },
  ]);
  assert.deepEqual(bad, ['нет коэффициента', 'Рошаны ТБ 3.5 — 99999']);
});

test('applyOddsList: совпавшие обновляются (без регистра и ё), новые добавляются', () => {
  const rows = [
    { name: 'Длит. ТБ 33.5 мин', odds: '2.34', src: 'demo' },
    { name: 'П1 (Карта 1)', odds: '1.67', src: 'live' },
  ];
  const { rows: next, updated, added } = applyOddsList(rows, [
    { name: 'длит. тб 33.5 мин', odds: '2.40' },
    { name: 'П1 (Карта 1)', odds: '1.70' },
    { name: 'Рошаны ТМ 3.5', odds: '2.05' },
  ]);
  assert.equal(updated, 2);
  assert.equal(added, 1);
  assert.equal(next[0].odds, '2.40');
  assert.equal(next[0].src, undefined, 'ручной ввод снимает демо-метку');
  assert.equal(next[1].odds, '1.70');
  assert.equal(next[1].src, undefined);
  assert.deepEqual(next[2], { name: 'Рошаны ТМ 3.5', odds: '2.05' });
  assert.equal(rows[0].odds, '2.34', 'исходный массив не мутируется');
});

test('buildManualPool: до 300 событий допустимо, 301 — ошибка', () => {
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ name: `Событие ${i}`, odds: '2.10' }));
  assert.deepEqual(buildManualPool(rows(300), { map: 1 }).errors, []);
  assert.equal(buildManualPool(rows(300), { map: 1 }).events.length, 300);
  assert.equal(buildManualPool(rows(301), { map: 1 }).errors.length, 1);
});
