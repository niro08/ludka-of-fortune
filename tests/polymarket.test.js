import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  norm,
  sameTeam,
  toOdds,
  midFromBook,
  isWideBook,
  findMapMarkets,
  tokensForMap,
  assembleMapOdds,
} from '../server/polymarket.js';
import { mergeOddsIntoRows, templateRows, buildManualPool } from '../public/js/core/markets.js';

// Фикстуры по структуре gamma-api (поля outcomes и clobTokenIds приходят строками JSON)
const T1 = 'Team Yandex';
const T2 = 'Team Liquid';

const MARKETS = [
  {
    question: 'Dota 2: Team Yandex vs Team Liquid (BO3) - DreamLeague Playoffs',
    outcomes: JSON.stringify([T1, T2]),
    clobTokenIds: JSON.stringify(['m-tok-1', 'm-tok-2']),
    active: true,
    closed: false,
  },
  {
    question: 'Dota 2: Team Yandex vs Team Liquid - Game 1 Winner',
    outcomes: JSON.stringify([T1, T2]),
    clobTokenIds: JSON.stringify(['g1-y', 'g1-l']),
    active: true,
    closed: false,
  },
  {
    question: 'Dota 2: Team Yandex vs Team Liquid - Game 2 Winner',
    outcomes: JSON.stringify([T1, T2]),
    clobTokenIds: JSON.stringify(['g2-y', 'g2-l']),
    active: true,
    closed: false,
  },
  {
    question: 'Total Kills Over/Under 55.5 in Game 1?',
    outcomes: JSON.stringify(['Over', 'Under']),
    clobTokenIds: JSON.stringify(['k1-o', 'k1-u']),
    active: true,
    closed: false,
  },
  {
    question: 'Total Kills Over/Under 49.5 in Game 1?',
    outcomes: JSON.stringify(['Over', 'Under']),
    clobTokenIds: JSON.stringify(['k1b-o', 'k1b-u']),
    active: true,
    closed: false,
  },
  {
    question: 'Total Kills Over/Under 55.5 in Game 2?',
    outcomes: JSON.stringify(['Over', 'Under']),
    clobTokenIds: JSON.stringify(['k2-o', 'k2-u']),
    active: true,
    closed: false,
  },
  {
    question: 'Game Handicap: TY (-1.5) vs Team Liquid (+1.5)',
    outcomes: JSON.stringify([T1, T2]),
    clobTokenIds: JSON.stringify(['h-y', 'h-l']),
    active: true,
    closed: false,
  },
];

// Середины стаканов (вероятности)
const MIDS = new Map([
  ['g1-y', 0.605], ['g1-l', 0.395],
  ['k1-o', 0.5], ['k1-u', 0.5],
  ['k1b-o', 0.7], ['k1b-u', 0.3],
]);

test('norm и sameTeam сравнивают названия команд мягко', () => {
  assert.equal(norm('Team  Yandex!'), 'team yandex');
  assert.equal(sameTeam('Team Yandex', 'Team Yandex'), true);
  assert.equal(sameTeam('Team Yandex', 'Yandex'), true);
  assert.equal(sameTeam('Team Liquid', T1), false);
  assert.equal(sameTeam('', 'x'), false);
});

test('toOdds: коэффициент из вероятности, в границах 1.01–99', () => {
  assert.equal(toOdds(0.5), 2);
  assert.equal(toOdds(0.605), 1.65);
  assert.equal(toOdds(0.999), 1.01);
  assert.equal(toOdds(0.005), 99);
});

test('midFromBook: середина стакана; пустая сторона — null', () => {
  assert.equal(midFromBook({ bids: [{ price: '0.59', size: '109' }], asks: [{ price: '0.62', size: '61' }] }), 0.605);
  assert.equal(midFromBook({ bids: [], asks: [{ price: '0.62' }] }), null);
  assert.equal(midFromBook(null), null);
});

test('широкий спред не отбрасывается, а помечается isWideBook', () => {
  const wide = { bids: [{ price: '0.30' }], asks: [{ price: '0.60' }] };
  assert.ok(Math.abs(midFromBook(wide) - 0.45) < 1e-9);
  assert.equal(isWideBook(wide), true);
  const narrow = { bids: [{ price: '0.59' }], asks: [{ price: '0.62' }] };
  assert.equal(isWideBook(narrow), false);
  assert.equal(isWideBook({ bids: [], asks: [] }), true);
});

test('findMapMarkets: карта N берёт только Game N, закрытые и не относящиеся к карте пропускаются', () => {
  const m1 = findMapMarkets(MARKETS, 1);
  assert.equal(m1.winner.question, 'Dota 2: Team Yandex vs Team Liquid - Game 1 Winner');
  assert.deepEqual(
    m1.kills.map((k) => k.line).sort((a, b) => a - b),
    [49.5, 55.5],
  );
  const m2 = findMapMarkets(MARKETS, 2);
  assert.equal(m2.winner.question.includes('Game 2'), true);
  assert.equal(m2.kills.length, 1);
  const m3 = findMapMarkets(MARKETS, 3);
  assert.equal(m3.winner, null);
  assert.equal(m3.kills.length, 0);
});

test('findMapMarkets: закрытый рынок не берётся', () => {
  const closed = MARKETS.map((m) => (m.question.includes('Game 1 Winner') ? { ...m, closed: true } : m));
  assert.equal(findMapMarkets(closed, 1).winner, null);
});

test('tokensForMap собирает токены победителя и тоталов', () => {
  const found = findMapMarkets(MARKETS, 1);
  const tokens = tokensForMap(found);
  assert.ok(tokens.includes('g1-y') && tokens.includes('g1-l'));
  assert.ok(tokens.includes('k1-o') && tokens.includes('k1-u'));
});

test('assembleMapOdds: победитель карты и тоталы в схеме demoOddsForName', () => {
  const found = findMapMarkets(MARKETS, 1);
  const { odds, warnings } = assembleMapOdds(found, T1, T2, (t) => MIDS.get(t) ?? null);
  assert.deepEqual(odds.winner, { p1: 1.65, p2: 2.53 });
  // Обе линии есть; обе попадают (лимит 3), сортировка по номеру линии
  assert.deepEqual(odds.kills.map((k) => k.line), [49.5, 55.5]);
  assert.deepEqual(odds.kills[1], { line: 55.5, over: 2, under: 2 });
  assert.deepEqual(warnings, []);
});

test('assembleMapOdds: нет цены стороны — победитель не выдаётся, предупреждение есть', () => {
  const found = findMapMarkets(MARKETS, 1);
  const { odds, warnings } = assembleMapOdds(found, T1, T2, (t) => (t === 'g1-l' ? null : MIDS.get(t) ?? null));
  assert.equal(odds.winner, undefined);
  assert.ok(warnings.some((w) => w.includes('Победитель')));
});

test('mergeOddsIntoRows: заполняет совпавшие строки и ничего не добавляет и не удаляет', () => {
  const rows = templateRows(1, T1, T2);
  const odds = {
    winner: { p1: 1.65, p2: 2.53 },
    kills: [
      { line: 49.5, over: 1.43, under: 3.33 },
      { line: 55.5, over: 2, under: 2 },
    ],
  };
  const { rows: next, filled } = mergeOddsIntoRows(rows, odds);
  assert.equal(next.find((r) => r.name === 'П1 (Карта 1)').odds, '1.65');
  assert.equal(next.find((r) => r.name === 'П2 (Карта 1)').odds, '2.53');
  // Шаблонные линии 44.5 и 52.5 остаются, даже пустые и не в живой линии
  assert.equal(next.some((r) => r.name === 'Убийства ТБ 44.5'), true);
  assert.equal(next.some((r) => r.name === 'Убийства ТБ 52.5'), true);
  // Живые линии, которых нет в шаблоне, не добавляются
  assert.equal(next.some((r) => r.name === 'Убийства ТБ 55.5'), false);
  assert.equal(next.some((r) => r.name === 'Убийства ТМ 49.5'), false);
  assert.equal(next.length, rows.length);
  assert.equal(filled, 2);
});

test('mergeOddsIntoRows: без тоталов в живой линии строки убийств не меняются', () => {
  const rows = templateRows(1, T1, T2);
  const { rows: next } = mergeOddsIntoRows(rows, { winner: { p1: 1.65, p2: 2.53 } });
  assert.equal(next.some((r) => r.name === 'Убийства ТБ 44.5'), true);
  assert.equal(next.some((r) => r.name === 'Убийства ТМ 52.5'), true);
});

test('mergeOddsIntoRows: строки с введённым коэффициентом не трогаются удалением', () => {
  const rows = templateRows(1, T1, T2);
  rows.find((r) => r.name === 'Убийства ТБ 44.5').odds = '2.10';
  const { rows: next } = mergeOddsIntoRows(rows, { winner: { p1: 1.9, p2: 1.9 } });
  assert.equal(next.find((r) => r.name === 'Убийства ТБ 44.5').odds, '2.10');
});

test('после слияния пул из строк собирается без ошибок', () => {
  const rows = templateRows(1, T1, T2);
  const odds = {
    winner: { p1: 1.65, p2: 2.53 },
    kills: [{ line: 55.5, over: 2, under: 2 }],
    parity: undefined,
  };
  const { rows: merged } = mergeOddsIntoRows(rows, odds);
  // Остальные строки заполняем вручную, как это делает пользователь
  const full = merged.map((r) => ({ ...r, odds: r.odds || '2.00' }));
  const { events, errors } = buildManualPool(full, { map: 1 });
  assert.deepEqual(errors, []);
  assert.ok(events.length >= 12 && events.length <= 20);
});
