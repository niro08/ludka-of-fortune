import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localizeMarketName, MARKET_PREFIXES_TT } from '../public/js/core/market-names.js';

test('ru: название не меняется', () => {
  assert.equal(localizeMarketName('Тотал убийств команды на карте 1W Больше 26.5', 'ru'), 'Тотал убийств команды на карте 1W Больше 26.5');
});

test('tt: самый длинный префикс побеждает, «Больше» переводится', () => {
  assert.equal(
    localizeMarketName('Тотал убийств команды на карте 1W Больше 26.5', 'tt'),
    'Картада команда үтерешләренең тоталы 1W Күбрәк 26.5',
  );
  assert.equal(localizeMarketName('Тотал убийств на карте Меньше 40.5', 'tt'), 'Картада үтерешләр тоталы Азрак 40.5');
});

test('tt: «Четный» и «Нечетный» переводятся, в том числе с «ё»', () => {
  assert.equal(localizeMarketName('Тотал убийств чёт/нечёт Четный', 'tt'), 'Үтерешләр тоталы җөп/тәк Җөп');
  assert.equal(localizeMarketName('Тотал убийств чёт/нечёт Нечётный', 'tt'), 'Үтерешләр тоталы җөп/тәк Тәк');
});

test('tt: префикс с «/» и регистр не важны', () => {
  assert.equal(
    localizeMarketName('победитель карты / тотал убийств 2W меньше 30', 'tt'),
    'Карта җиңүчесе / Үтерешләр тоталы 2W Азрак 30',
  );
});

test('tt: префикс совпадает только по целому слову', () => {
  assert.equal(localizeMarketName('Исходный маркет', 'tt'), 'Исходный маркет');
  assert.equal(localizeMarketName('Исход П1 (Карта 1)', 'tt'), 'Нәтиҗә П1 (Карта 1)');
});

test('tt: неизвестное название и пустая строка не меняются', () => {
  assert.equal(localizeMarketName('Свой маркет 3.5', 'tt'), 'Свой маркет 3.5');
  assert.equal(localizeMarketName('', 'tt'), '');
});

test('все префиксы из списка переводятся', () => {
  for (const ru of Object.keys(MARKET_PREFIXES_TT)) {
    const out = localizeMarketName(`${ru} 1W 2.5`, 'tt');
    assert.notEqual(out, `${ru} 1W 2.5`, `не переведён: ${ru}`);
  }
});

import { shortTeamName, shortenTeamsInText } from '../public/js/core/market-names.js';

test('shortTeamName: словарь (без учёта регистра) и общие слова', () => {
  assert.equal(shortTeamName('1w Team'), '1Win');
  assert.equal(shortTeamName('1W TEAM'), '1Win');
  assert.equal(shortTeamName('Team Spirit'), 'Spirit');
  assert.equal(shortTeamName('Natus Vincere'), 'Natus');
  assert.equal(shortTeamName('Team Liquid'), 'Liquid');
  assert.equal(shortTeamName(''), '');
});

test('shortenTeamsInText: полные названия в тексте заменяются, остальное не меняется', () => {
  const teams = ['1w Team', 'Team Spirit'];
  assert.equal(
    shortenTeamsInText('Тотал убийств команды на карте Team Spirit Меньше 26.5', teams),
    'Тотал убийств команды на карте Spirit Меньше 26.5',
  );
  assert.equal(shortenTeamsInText('Исход П1 (Карта 1)', teams), 'Исход П1 (Карта 1)');
  assert.equal(shortenTeamsInText('Гонка убийств 1w  Team 15', teams), 'Гонка убийств 1Win 15');
});
