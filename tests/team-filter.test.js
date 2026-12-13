import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marketBelongsToTeam, filterEventsByTeam } from '../public/js/core/markets.js';

const K1 = { team: '1w Team', other: 'Team Spirit', side: 1 };
const K2 = { team: 'Team Spirit', other: '1w Team', side: 2 };

test('маркет команды: по первому слову названия (1W), полному названию и П-коду', () => {
  assert.equal(marketBelongsToTeam('Тотал убийств команды на карте 1W Больше 26.5', K1), true);
  assert.equal(marketBelongsToTeam('Исход П1 (Карта 1)', K1), true);
  assert.equal(marketBelongsToTeam('Исход П2 (Карта 1)', K1), false);
  assert.equal(marketBelongsToTeam('Исход П2 (Карта 1)', K2), true);
  assert.equal(marketBelongsToTeam('Исполнитель убийства 1W 20', K1), true);
  assert.equal(marketBelongsToTeam('Team Spirit побеждает', K2), true);
});

test('маркет без упоминания команд не относится ни к одной', () => {
  assert.equal(marketBelongsToTeam('Тотал убийств на карте 44.5', K1), false);
  assert.equal(marketBelongsToTeam('Тотал убийств на карте 44.5', K2), false);
});

test('общее первое слово у двух команд не даёт совпадения по слову', () => {
  const a = { team: 'Team Spirit', other: 'Team Liquid', side: 1 };
  assert.equal(marketBelongsToTeam('Гонка убийств Team 15', a), false);
  assert.equal(marketBelongsToTeam('Гонка убийств Team Spirit 15', a), true, 'полное название работает');
});

test('filterEventsByTeam оставляет только маркеты команды', () => {
  const events = [
    { name: 'Исход П1 (Карта 1)' },
    { name: 'Исход П2 (Карта 1)' },
    { name: 'Тотал убийств на карте 44.5' },
    { name: 'Гонка убийств 1W 15' },
  ];
  assert.deepEqual(filterEventsByTeam(events, K1).map((e) => e.name), ['Исход П1 (Карта 1)', 'Гонка убийств 1W 15']);
  assert.equal(events.length, 4, 'исходный массив не меняется');
});

test('отличительное слово команды: «Team Yandex» находит «Yandex», общее «Team» не считается', () => {
  const opts = { team: 'Team Yandex', other: 'Team Liquid', side: 1 };
  assert.equal(marketBelongsToTeam('Продолжительность карты Yandex Меньше 40', opts), true);
  assert.equal(marketBelongsToTeam('Тотал убийств Liquid Больше 41', opts), false);
  assert.equal(marketBelongsToTeam('Тотал убийств команды Team Больше 41', opts), false);
});
