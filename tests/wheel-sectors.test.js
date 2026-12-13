import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  pickWheelSectors,
  replaceDrawn,
  sectorWeight,
  groupOf,
  groupChance,
  sanitizeRules,
  removeGroupOf,
  filterBlacklistedGroups,
  suggestGroupPrefix,
  addMissingGroupRules,
  AUTO_GROUP_CHANCE,
  MIN_WHEEL_SECTORS,
} from '../public/js/core/markets.js';

const ev = (id, name) => ({ id, name, label: `${name} • 2.00`, odds: 2, detail: name });
const TOTAL = 'Тотал убийств команды на карте';
const RULES = [{ prefix: TOTAL, chance: 100 }];

test('groupOf: группа — маркеты, начинающиеся с правила, по целым словам', () => {
  const rules = [{ prefix: TOTAL }];
  assert.equal(groupOf(`${TOTAL} 1W Больше 26.5`, rules), normKey(TOTAL));
  assert.equal(groupOf('Тотал убийств команды на карте 2W Меньше 30', rules), normKey(TOTAL));
  assert.equal(groupOf('Тотал убийствx', [{ prefix: 'Тотал убийств' }]), null, 'не по целому слову');
  assert.equal(groupOf('Исход П1', rules), null);
});

test('groupOf: регистр и «ё» не важны, побеждает самое длинное правило', () => {
  const rules = [{ prefix: 'Тотал' }, { prefix: 'тотал убийств' }];
  assert.equal(groupOf('ТОТАЛ УБИЙСТВ 44.5', rules), normKey('тотал убийств'));
  assert.equal(groupOf('Тотал', rules), normKey('Тотал'));
  assert.equal(groupOf('Ёжик', [{ prefix: 'ежик' }]), normKey('ежик'));
});

test('groupChance: без правила — 100', () => {
  assert.equal(groupChance(normKey('Исход'), []), 100);
  assert.equal(groupChance(normKey('Исход'), [{ prefix: 'Исход', chance: 30 }]), 30);
});

test('sanitizeRules: отбрасывает пустые и некорректные, дубли схлопывает', () => {
  const out = sanitizeRules([
    { prefix: '  Исход ', chance: '40' },
    { prefix: 'исход', chance: 55 },
    { prefix: '', chance: 10 },
    { prefix: 'Тотал', chance: 150 },
    { prefix: 'Чёт', chance: 'abc' },
  ]);
  assert.deepEqual(out, [{ prefix: 'исход', chance: 55 }]);
});

test('pickWheelSectors: группа с шансом 0 в колесо не попадает', () => {
  const all = [
    ev('a1', 'Исход П1'), ev('a2', 'Исход П2'), ev('a3', 'Исход Ничья'),
    ...Array.from({ length: 8 }, (_, i) => ev(`o${i}`, `Одиночный ${i}`)),
  ];
  const picked = pickWheelSectors(all, 14, [{ prefix: 'Исход', chance: 0 }]);
  assert.equal(picked.length, 8);
  assert.ok(picked.every((e) => !e.name.startsWith('Исход')));
});

test('pickWheelSectors: группа с шансом 100 попадает целиком (до размера колеса)', () => {
  const all = [
    ev('t1', `${TOTAL} 1W Больше 26.5`), ev('t2', `${TOTAL} 1W Меньше 26.5`),
    ...Array.from({ length: 10 }, (_, i) => ev(`o${i}`, `Одиночный ${i}`)),
  ];
  for (let k = 0; k < 20; k++) {
    const picked = pickWheelSectors(all, 6, [{ prefix: TOTAL, chance: 100 }]);
    assert.equal(picked.length, 6);
  }
});

test('pickWheelSectors: если попавших меньше 2 даже после повторов, колесо короче 2', () => {
  const all = [ev('a1', 'Исход П1'), ev('a2', 'Исход П2'), ev('a3', 'Исход Ничья')];
  const picked = pickWheelSectors(all, 14, [{ prefix: 'Исход', chance: 0 }]);
  assert.ok(picked.length < MIN_WHEEL_SECTORS);
});

test('replaceDrawn: выпавший маркет убирается вместе с группой и заменяется маркетами не из группы', () => {
  const g1 = ev('g1', `${TOTAL} 1W Больше 26.5`);
  const g2 = ev('g2', `${TOTAL} 1W Меньше 26.5`);
  const b = ev('b', 'Исход П1');
  const c = ev('c', 'Длит. ТБ 33.5 мин');
  const wheel = [g1, b, g2, c];
  const spares = [ev('s1', 'Убийства ТБ 44.5'), ev('s2', 'Рошаны ТБ 3.5'), ev('s3', 'Убийства Чёт')];
  const all = [...wheel, ...spares, ev('g3', `${TOTAL} 2W Больше 30`)];

  const res = replaceDrawn(wheel, all, 'g1', RULES);
  assert.equal(res.wheel.length, 4);
  assert.equal(res.removed, 0);
  assert.equal(res.added.length, 2, 'две позиции группы заполнены');
  assert.ok(res.wheel.every((e) => !e.name.startsWith(TOTAL)), 'группы на колесе не осталось');
  assert.ok(res.added.every((e) => !e.name.startsWith(TOTAL)), 'в замену не берём из той же группы');
  assert.ok(res.wheel.includes(b) && res.wheel.includes(c), 'остальные маркеты на месте');
  assert.equal(wheel[0], g1, 'исходный массив не меняется');
});

test('replaceDrawn: без запасных группа убирается, пока секторов больше 2', () => {
  const g1 = ev('g1', `${TOTAL} 1W Больше 26.5`);
  const g2 = ev('g2', `${TOTAL} 1W Меньше 26.5`);
  const b = ev('b', 'Исход П1');
  const c = ev('c', 'Длит. ТБ 33.5 мин');
  const wheel = [g1, b, g2, c];
  const res = replaceDrawn(wheel, wheel, 'g1', RULES);
  assert.deepEqual(res.wheel, [b, c]);
  assert.equal(res.removed, 2);
  assert.deepEqual(res.added, []);
});

test('replaceDrawn: ниже 2 секторов не опускаем, группа остаётся частично', () => {
  const g1 = ev('g1', `${TOTAL} 1W Больше 26.5`);
  const g2 = ev('g2', `${TOTAL} 1W Меньше 26.5`);
  const b = ev('b', 'Исход П1');
  const wheel = [g1, g2, b];
  const res = replaceDrawn(wheel, wheel, 'g1', RULES);
  assert.equal(res.wheel.length, MIN_WHEEL_SECTORS);
  assert.equal(res.removed, 1);
  assert.ok(res.wheel.includes(b));
});

test('replaceDrawn: одиночный маркет без группы заменяется одним запасным', () => {
  const x = ev('x', 'Исход П1');
  const y = ev('y', 'Исход П2');
  const z = ev('z', 'Убийства ТБ 44.5');
  const wheel = [x, y, z];
  const all = [...wheel, ev('s', 'Рошаны ТБ 3.5')];
  const res = replaceDrawn(wheel, all, 'z', []);
  assert.equal(res.wheel.length, 3);
  assert.equal(res.added[0].id, 's');
  assert.equal(res.wheel.some((e) => e.id === 'z'), false);
});

test('replaceDrawn: если выпавшего нет на колесе, ничего не меняется', () => {
  const wheel = [ev('a', 'A1'), ev('b', 'B1')];
  const res = replaceDrawn(wheel, wheel, 'нет-такого', RULES);
  assert.equal(res.wheel, wheel);
  assert.equal(res.removed, 0);
  assert.deepEqual(res.added, []);
});

test('replaceDrawn: группа с шансом 0 не возвращается в замену', () => {
  const g1 = ev('g1', `${TOTAL} 1W Больше 26.5`);
  const b = ev('b', 'Исход П1');
  const c = ev('c', 'Длит. ТБ 33.5 мин');
  const wheel = [g1, b, c];
  const all = [...wheel, ev('h1', 'Исход Ничья'), ev('h2', 'Исход П2'), ev('s', 'Рошаны ТБ 3.5')];
  const res = replaceDrawn(wheel, all, 'g1', [{ prefix: 'Исход', chance: 0 }]);
  assert.equal(res.added.length, 1);
  assert.equal(res.added[0].id, 's');
});

// Ключ группы в том виде, как его возвращает groupOf (нормализованный префикс).
function normKey(s) {
  return String(s).toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

test('removeGroupOf: выпавший маркет вместе с группой уходит из списка', () => {
  const d48 = ev('d48', 'Продолжительность карты Меньше 48');
  const d46 = ev('d46', 'Продолжительность карты Меньше 46');
  const other = ev('o', 'Исход П1 (Карта 1)');
  const rules = [{ prefix: 'Продолжительность карты', chance: 67 }];
  const left = removeGroupOf([d48, d46, other], d48, rules);
  assert.deepEqual(left.map((e) => e.id), ['o']);
});

test('removeGroupOf: без группы убирается только сам маркет', () => {
  const x = ev('x', 'Гонка убийств 1W 15');
  const y = ev('y', 'Исход П1 (Карта 1)');
  assert.deepEqual(removeGroupOf([x, y], x, []).map((e) => e.id), ['y']);
});

test('suggestGroupPrefix: префикс группы без варианта, линии и команды', () => {
  assert.equal(suggestGroupPrefix('Продолжительность карты Меньше 46'), 'Продолжительность карты Меньше');
  assert.equal(suggestGroupPrefix('Исход П1 (Карта 1)'), 'Исход');
  assert.equal(suggestGroupPrefix('Гонка убийств 1W 15', ['1w Team']), 'Гонка убийств');
  assert.equal(suggestGroupPrefix('Тотал убийств команды на карте 1W Больше 26.5', ['1w Team']), 'Тотал убийств команды на карте Больше');
  assert.equal(suggestGroupPrefix('Тотал убийств на карте 44.5'), 'Тотал убийств на карте');
  assert.equal(suggestGroupPrefix('Больше 26.5'), null);
});

test('addMissingGroupRules: добавляет недостающие группы с 67% и не трогает существующие', () => {
  const list = [
    ev('a', 'Продолжительность карты Меньше 46'),
    ev('b', 'Продолжительность карты Меньше 48'),
    ev('c', 'Исход П1 (Карта 1)'),
    ev('d', 'Гонка убийств 1W 15'),
  ];
  const { rules, added } = addMissingGroupRules(list, [{ prefix: 'Исход', chance: 90 }], ['1w Team']);
  assert.equal(AUTO_GROUP_CHANCE, 67);
  assert.deepEqual(added, ['Продолжительность карты Меньше', 'Гонка убийств']);
  assert.equal(rules.find((r) => r.prefix === 'Исход').chance, 90);
  assert.equal(rules.find((r) => r.prefix === 'Продолжительность карты Меньше').chance, 67);
  assert.equal(groupOf('Продолжительность карты Меньше 46', rules), 'продолжительность карты меньше');
});

test('removeGroupOf: строки списка без id — группа уходит целиком, без группы только сам маркет', () => {
  const rows = [
    { name: 'Продолжительность карты Меньше 46', odds: '1.9' },
    { name: 'Продолжительность карты Меньше 48', odds: '1.95' },
    { name: 'Исход П1 (Карта 1)', odds: '2.0' },
    { name: 'Гонка убийств 1W 15', odds: '2.4' },
  ];
  const rules = [{ prefix: 'Продолжительность карты', chance: 67 }];
  const drawn = { name: 'Продолжительность карты Меньше 48' };
  assert.deepEqual(removeGroupOf(rows, drawn, rules).map((r) => r.name), ['Исход П1 (Карта 1)', 'Гонка убийств 1W 15']);
  // без группы: удаляется только выпавший маркет, остальные строки не трогаем
  assert.deepEqual(removeGroupOf(rows, { name: 'Гонка убийств 1W 15' }, []).map((r) => r.name).length, 3);
});

test('filterBlacklistedGroups: маркеты из групп чёрного списка пропускаются, остальные остаются', () => {
  const rules = [{ prefix: 'Продолжительность карты', chance: 67 }];
  const items = [
    { name: 'Продолжительность карты Меньше 46' },
    { name: 'Продолжительность карты Меньше 48' },
    { name: 'Исход П1 (Карта 1)' },
  ];
  const key = groupOf(items[0].name, rules);
  const res = filterBlacklistedGroups(items, [key], rules);
  assert.deepEqual(res.kept.map((x) => x.name), ['Исход П1 (Карта 1)']);
  assert.equal(res.skipped, 2);
  // пустой чёрный список ничего не меняет
  assert.equal(filterBlacklistedGroups(items, [], rules).kept.length, 3);
});

test('«Пик героя»: все герои — одна группа, старые правила объединяются', () => {
  const rules = sanitizeRules([
    { prefix: 'Пик героя Sand King', chance: 40 },
    { prefix: 'Пик героя Magnus', chance: 10 },
    { prefix: 'Исход', chance: 90 },
  ]);
  assert.deepEqual(rules.map((r) => r.prefix), ['Исход', 'Пик героя']);
  assert.equal(rules.find((r) => r.prefix === 'Пик героя').chance, 40);
  assert.equal(groupOf('Пик героя Earthshaker', rules), 'пик героя');
  assert.equal(suggestGroupPrefix('Пик героя Shadow Demon'), 'Пик героя');
});

test('Больше и Меньше — разные группы: каждая сторона со своим правилом', () => {
  const rules = [
    { prefix: 'Продолжительность карты Меньше', chance: 40 },
    { prefix: 'Продолжительность карты Больше', chance: 70 },
  ];
  assert.equal(groupOf('Продолжительность карты Меньше 46', rules), 'продолжительность карты меньше');
  assert.equal(groupOf('Продолжительность карты Больше 40', rules), 'продолжительность карты больше');
  // сторона с названием команды между базой и словом
  assert.equal(groupOf('Тотал убийств команды на карте 1W Меньше 27.5', [{ prefix: 'Тотал убийств команды на карте Меньше', chance: 50 }]),
    'тотал убийств команды на карте меньше');
  // без правила стороны маркет не попадает в группу
  assert.equal(groupOf('Продолжительность карты Больше 40', [{ prefix: 'Продолжительность карты Меньше', chance: 40 }]), null);
});

test('addMissingGroupRules: Больше и Меньше получают отдельные правила, общий префикс не мешает', () => {
  const list = [
    ev('a', 'Продолжительность карты Меньше 46'),
    ev('b', 'Продолжительность карты Больше 40'),
    ev('c', 'Продолжительность карты Меньше 48'),
  ];
  const { rules, added } = addMissingGroupRules(list, [{ prefix: 'Продолжительность карты', chance: 30 }], []);
  assert.deepEqual(added, ['Продолжительность карты Меньше', 'Продолжительность карты Больше']);
  assert.equal(groupOf('Продолжительность карты Меньше 46', rules), 'продолжительность карты меньше');
  assert.equal(groupOf('Продолжительность карты Больше 40', rules), 'продолжительность карты больше');
});

test('sanitizeRules: правила сортируются по вероятности (сверху больше), при равной — по названию', () => {
  const rules = sanitizeRules([
    { prefix: 'Гонка убийств', chance: 30 },
    { prefix: 'Исход', chance: 90 },
    { prefix: 'Рошаны', chance: 67 },
    { prefix: 'Агрессия', chance: 30 },
  ]);
  assert.deepEqual(rules.map((r) => r.prefix), ['Исход', 'Рошаны', 'Агрессия', 'Гонка убийств']);
  // изменение вероятности переставляет правило
  const moved = sanitizeRules(rules.map((r) => (r.prefix === 'Гонка убийств' ? { ...r, chance: 95 } : r)));
  assert.equal(moved[0].prefix, 'Гонка убийств');
});

test('sectorWeight: ширина = вероятность группы, без правила 100, у шанса 0 — 0', () => {
  const rules = [{ prefix: 'Исход', chance: 30 }, { prefix: 'Длит', chance: 0 }];
  assert.equal(sectorWeight(ev('1', 'Исход П1'), rules), 30);
  assert.equal(sectorWeight(ev('2', 'Длит ТБ 33.5'), rules), 0);
  assert.equal(sectorWeight(ev('3', 'Рошаны ТБ 3.5'), rules), 100);
});

test('pickWheelSectors: вероятность не влияет на попадание — группы с разным шансом берутся целиком', () => {
  const all = [ev('a1', 'Исход П1'), ev('a2', 'Исход П2'), ev('b1', 'Длит ТБ 33.5'), ev('b2', 'Длит ТБ 40.5')];
  const picked = pickWheelSectors(all, 14, [{ prefix: 'Исход', chance: 5 }, { prefix: 'Длит', chance: 95 }]);
  assert.equal(picked.length, 4);
});

test('pickWheelSectors: на колесе не больше size, маркеты без повторов', () => {
  const all = Array.from({ length: 30 }, (_, i) => ev(`o${i}`, `Одиночный ${i}`));
  const picked = pickWheelSectors(all, 14, []);
  assert.equal(picked.length, 14);
  assert.equal(new Set(picked.map((e) => e.id)).size, 14);
});

test('replaceDrawn: в замену не берём маркеты с шансом 0', () => {
  const g1 = ev('g1', `${TOTAL} 1W Больше 26.5`);
  const b = ev('b', 'Исход П1');
  const z = ev('z', 'Длит ТБ 33.5');
  const s = ev('s', 'Рошаны ТБ 3.5');
  const wheel = [g1, b];
  const res = replaceDrawn(wheel, [...wheel, z, s], 'g1', [...RULES, { prefix: 'Длит', chance: 0 }]);
  assert.deepEqual(res.added.map((e) => e.id), ['s']);
});
