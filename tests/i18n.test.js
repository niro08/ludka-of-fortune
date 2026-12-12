import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DICT, t, plural, setLang, getLang } from '../public/js/i18n.js';

test('татарский словарь содержит все ключи русского', () => {
  const missing = Object.keys(DICT.ru).filter((k) => !(k in DICT.tt));
  assert.deepEqual(missing, []);
});

test('подстановки и функции-строки работают в обоих языках', () => {
  setLang('ru');
  assert.equal(t('manual.count', { n: 3, min: 12, max: 300 }), 'Заполнено: 3 (нужно 12–300)');
  assert.equal(t('manual.loaded', { pool: 2, total: 9 }), 'Колесо №1: 2 сектора из 9 загруженных.');
  assert.equal(t('manual.loaded', { pool: 5, total: 9 }), 'Колесо №1: 5 секторов из 9 загруженных.');
  assert.equal(t('manual.loaded', { pool: 21, total: 30 }), 'Колесо №1: 21 сектор из 30 загруженных.');
  setLang('tt');
  assert.equal(getLang(), 'tt');
  assert.equal(t('manual.count', { n: 3, min: 12, max: 300 }), 'Тутырылды: 3 (кирәк 12–300)');
  assert.equal(t('manual.loaded', { pool: 2, total: 9 }), 'Колесо №1: 9 йөкләнгәннән 2 сектор.');
  setLang('ru');
});

test('неизвестный ключ возвращается как есть, без падения', () => {
  assert.equal(t('нет.такого.ключа'), 'нет.такого.ключа');
});

test('plural: русские формы по числу', () => {
  assert.equal(plural(1, 'сектор', 'сектора', 'секторов'), 'сектор');
  assert.equal(plural(3, 'сектор', 'сектора', 'секторов'), 'сектора');
  assert.equal(plural(11, 'сектор', 'сектора', 'секторов'), 'секторов');
  assert.equal(plural(22, 'сектор', 'сектора', 'секторов'), 'сектора');
});
