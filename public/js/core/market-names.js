// Перевод названий маркетов для показа. Данные (события, правила групп, история на сервере) хранятся
// на русском; здесь только подстановка для интерфейса. Переводится начало названия (префикс из списка)
// и отдельные слова «Больше», «Меньше», «Четный», «Нечетный». Остальной текст (команды, линии, карты) не меняется.

import { getLang } from '../i18n.js';

/** Русский префикс → татарский. Ключи сравниваются без регистра и без различия «е»/«ё». */
export const MARKET_PREFIXES_TT = {
  'Исход': 'Нәтиҗә',
  'Тотал убийств команды на карте': 'Картада команда үтерешләренең тоталы',
  'Продолжительность карты': 'Картаның озынлыгы',
  'Победитель карты / Продолжительность карты': 'Карта җиңүчесе / Картаның озынлыгы',
  'Тотал Roshans': 'Roshans тоталы',
  'Гонка убийств': 'Үтерешләр ярышы',
  'Первую башню разрушит': 'Беренче манараны җимерәчәк',
  'Будут Megacreeps': 'Megacreeps булачак',
  'Исполнитель убийства': 'Үтерү башкаручысы',
  'Будет Beyond Godlike': 'Beyond Godlike булачак',
  'Первый Торментор': 'Беренче Торментор',
  'Тотал убийств на карте': 'Картада үтерешләр тоталы',
  'Фора убийств на карте': 'Картада үтерешләр форасы',
  'Победитель карты / Тотал убийств': 'Карта җиңүчесе / Үтерешләр тоталы',
  'Тотал убийств чёт/нечёт': 'Үтерешләр тоталы җөп/тәк',
  'Тотал башен': 'Манаралар тоталы',
  'Первая кровь': 'Беренче кан',
  'Первый барак': 'Беренче казарма',
  'Первый Aegis': 'Беренче Aegis',
  'Тотал бараков': 'Казармалар тоталы',
};

/** Отдельные слова в остатке названия (ключи без регистра и без «ё»). */
export const MARKET_WORDS_TT = {
  'больше': 'Күбрәк',
  'меньше': 'Азрак',
  'четный': 'Җөп',
  'нечетный': 'Тәк',
};

const fold = (s) => String(s ?? '').toLowerCase().replace(/ё/g, 'е');

// Длинные префиксы проверяются раньше коротких, чтобы «Тотал убийств команды на карте» не совпал с более коротким.
const PREFIXES = Object.entries(MARKET_PREFIXES_TT)
  .map(([ru, tt]) => ({ key: fold(ru), tt }))
  .sort((a, b) => b.key.length - a.key.length);

/** Совпадение префикса по началу строки с границей слова (после префикса — не буква и не цифра). */
function startsWithPrefix(name, key) {
  if (name.length < key.length) return false;
  if (fold(name.slice(0, key.length)) !== key) return false;
  const next = name.charAt(key.length);
  return next === '' || !/[\p{L}\p{N}]/u.test(next);
}

/**
 * Название маркета для показа на выбранном языке.
 * Для русского возвращается как есть. Неизвестные названия тоже не меняются.
 */
export function localizeMarketName(name, lang = getLang()) {
  const text = String(name ?? '');
  if (lang !== 'tt' || !text) return text;
  const hit = PREFIXES.find((p) => startsWithPrefix(text, p.key));
  if (!hit) return text;
  const rest = text.slice(hit.key.length).replace(/[\p{L}]+/gu, (w) => MARKET_WORDS_TT[fold(w)] ?? w);
  return `${hit.tt}${rest}`;
}

// ---------- Короткие названия команд (только для показа в истории) ----------

/** Слова, которые не нужны в коротком названии: «Team Spirit» → «Spirit». */
const GENERIC_TEAM_WORDS = new Set(['team', 'esports', 'e-sports', 'gaming', 'club']);

/** Явные сокращения. Ключи без регистра и без различия «е»/«ё». Дополняйте по мере появления команд. */
export const TEAM_ABBR = {
  "1w Team": "1Win",
  "Team Liquid": "Liquid",
  "Team Spirit": "Spirit",
  "Team Yandex": "Yandex"
};

const teamKey = (s) => String(s ?? '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
// Ключи словаря приводятся к тому же виду, что и поиск: регистр и «ё» в словаре не важны.
const TEAM_ABBR_BY_KEY = Object.fromEntries(Object.entries(TEAM_ABBR).map(([k, v]) => [teamKey(k), v]));

/** Короткое название команды: из словаря, иначе первое значимое слово (без «Team», «Esports» и т.п.). */
export function shortTeamName(name) {
  const full = teamKey(name);
  if (!full) return '';
  if (TEAM_ABBR_BY_KEY[full]) return TEAM_ABBR_BY_KEY[full];
  const words = String(name).trim().split(/\s+/).filter((w) => !GENERIC_TEAM_WORDS.has(teamKey(w)));
  return words.length ? words[0] : String(name).trim();
}

/** Заменяет в тексте полные названия команд на короткие. Более длинные названия заменяются первыми. */
export function shortenTeamsInText(text, teams = []) {
  let out = String(text ?? '');
  const sorted = [...new Set(teams.filter(Boolean))].sort((a, b) => b.length - a.length);
  for (const team of sorted) {
    const re = new RegExp(team.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'giu');
    out = out.replace(re, shortTeamName(team));
  }
  return out;
}
