// Источник данных: матчи Dota 2 из всех турниров PandaScore и линии по картам.
//
// Порядок работы:
//  1. Если задан ODDS_UPSTREAM_*_URL — пробуем запросить внешний JSON с браузерными заголовками.
//     Ответ должен соответствовать внутренней схеме (см. validateMapOdds). Иначе — откат.
//  2. Любая ошибка сети, таймаут, неверный формат → Mock-режим (детерминированные демо-линии).
//
// Внешние эндпоинты по умолчанию не заданы: никакие букмекерские API не зашиты в код.

import { validateMapOdds } from '../public/js/core/markets.js';
import { dataFile, readJson, serialize, writeJsonFile } from './store.js';

const UPSTREAM_TIMEOUT_MS = 4000;
const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8',
};

const TOURNAMENT = 'DreamLeague Season 30';

// Демо-расписание: команды Tier-1, названия условные для демонстрации интерфейса.
const DEMO_MATCHES = [
  { id: 'dl30-00', team1: 'BB Team', team2: 'Team Spirit', stage: 'Групповой этап', format: 'Bo3', status: 'finished', minutesFromNow: -150, score: '2:1' },
  { id: 'dl30-01', team1: 'Team Spirit', team2: 'Team Falcons', stage: 'Групповой этап', format: 'Bo3', status: 'live', minutesFromNow: 0 },
  { id: 'dl30-02', team1: 'BB Team', team2: 'Liquid', stage: 'Групповой этап', format: 'Bo3', status: 'upcoming', minutesFromNow: 45 },
  { id: 'dl30-03', team1: 'Tundra', team2: 'Gaimin Gladiators', stage: 'Верхняя сетка', format: 'Bo3', status: 'upcoming', minutesFromNow: 120 },
  { id: 'dl30-04', team1: 'Team Spirit', team2: 'Tundra', stage: 'Верхняя сетка', format: 'Bo3', status: 'upcoming', minutesFromNow: 240 },
  { id: 'dl30-05', team1: 'Team Falcons', team2: 'Liquid', stage: 'Нижняя сетка', format: 'Bo3', status: 'upcoming', minutesFromNow: 300 },
  { id: 'dl30-06', team1: 'BB Team', team2: 'Gaimin Gladiators', stage: 'Нижняя сетка', format: 'Bo3', status: 'upcoming', minutesFromNow: 360 },
  { id: 'bs6-00', tournament: 'BLAST Slam VI', team1: 'Falcons', team2: 'Tundra', stage: 'Групповой этап', format: 'Bo3', status: 'upcoming', minutesFromNow: 90 },
  { id: 'bs6-01', tournament: 'BLAST Slam VI', team1: 'Team Spirit', team2: 'BB Team', stage: 'Групповой этап', format: 'Bo3', status: 'upcoming', minutesFromNow: 180 },
];

const round2 = (x) => Math.round(x * 100) / 100;

/** Детерминированный PRNG (mulberry32) — одна и та же линия при каждом запросе. */
function seeded(seedStr) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Пара исходов с маржой ~5%: 1/over + 1/under = 1.05. */
function pairWithMargin(overGuess, margin = 1.05) {
  const over = round2(overGuess);
  const under = round2(1 / (margin - 1 / over));
  return { over, under };
}

/** Мок-линия для матча и карты. Всегда валидна по validateMapOdds. */
export function mockMapOdds(match, map) {
  const rnd = seeded(`${match.id}:${map}`);
  const pW = 0.4 + rnd() * 0.2; // шанс П1 на карте
  const p1 = round2(1 / (pW * 1.05));
  const p2 = round2(1 / ((1 - pW) * 1.05));

  const kills = [40.5, 44.5, 48.5, 52.5, 56.5, 60.5].map((line) => {
    const over = 1.7 + rnd() * 1.1; // часть линий выйдет за 1.85–2.60 — это нормально
    return { line, ...pairWithMargin(over) };
  });

  const duration = [30.5, 33.5, 36.5, 39.5, 42.5].map((line) => {
    const over = 1.75 + rnd() * 0.95;
    return { line, ...pairWithMargin(over) };
  });

  const evenGuess = 1.8 + rnd() * 0.25;
  const parityPair = pairWithMargin(evenGuess);

  const pT = 0.5 + (rnd() - 0.5) * 0.3;
  const tormentor = {
    p1: round2(1 / (pT * 1.06)),
    p2: round2(1 / ((1 - pT) * 1.06)),
  };

  const roshan = [2.5, 3.5, 4.5].map((line) => {
    const over = 1.8 + rnd() * 0.4;
    return { line, ...pairWithMargin(over) };
  });

  const odds = {
    winner: { p1, p2 },
    kills,
    duration,
    parity: { even: parityPair.over, odd: parityPair.under },
    tormentor,
    roshan,
  };
  const check = validateMapOdds(odds);
  if (!check.ok) throw new Error(`Мок сгенерировал невалидную линию: ${check.errors.join('; ')}`);
  return odds;
}

function demoMatchList() {
  const now = Date.now();
  return DEMO_MATCHES.map((m) => ({
    id: m.id,
    tournament: m.tournament ?? TOURNAMENT,
    team1: m.team1,
    team2: m.team2,
    stage: m.stage,
    format: m.format,
    status: m.status,
    score: m.score ?? null,
    startsAt: new Date(now + m.minutesFromNow * 60_000).toISOString(),
  }));
}

/** Запрос внешнего JSON с таймаутом. Возвращает { ok, data } или { ok:false, reason }. */
async function fetchUpstreamJson(url) {
  try {
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      redirect: 'follow',
    });
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
    const data = await res.json();
    return { ok: true, data };
  } catch (err) {
    return { ok: false, reason: err.name === 'TimeoutError' ? 'таймаут' : `сеть: ${err.message}` };
  }
}

function upstreamUrl(template, vars) {
  if (!template) return null;
  return template.replace(/\{(\w+)\}/g, (_, key) => encodeURIComponent(vars[key] ?? ''));
}

function validMatchList(list) {
  return (
    Array.isArray(list) &&
    list.length > 0 &&
    list.every((m) => m && typeof m.id === 'string' && typeof m.team1 === 'string' && typeof m.team2 === 'string')
  );
}

let matchCache = { at: 0, value: null };
const MATCH_TTL_MS = 60_000;

const PANDASCORE_BASE = 'https://api.pandascore.co';

/** Счёт «a:b» в порядке команд матча. Только для завершённых матчей с результатом, иначе null. */
function scoreOf(m) {
  if (m?.status !== 'finished' || !Array.isArray(m.results)) return null;
  const a = m.opponents?.[0]?.opponent?.id;
  const b = m.opponents?.[1]?.opponent?.id;
  const sa = m.results.find((r) => r.team_id === a)?.score;
  const sb = m.results.find((r) => r.team_id === b)?.score;
  return Number.isFinite(sa) && Number.isFinite(sb) ? `${sa}:${sb}` : null;
}

/**
 * Название турнира для группировки: лига и серия без повтора («DreamLeague» + «Season 30» → «DreamLeague Season 30»).
 * Нет данных — пустая строка: клиент покажет группу «Другие матчи».
 */
export function tournamentName(m) {
  const league = String(m?.league?.name ?? '').trim();
  const serie = String(m?.serie?.full_name || m?.serie?.name || '').trim();
  if (!league) return serie;
  if (!serie) return league;
  const l = league.toLowerCase();
  const sr = serie.toLowerCase();
  if (sr.includes(l)) return serie;
  if (l.includes(sr)) return league;
  return `${league} ${serie}`;
}

/**
 * Преобразует ответ PandaScore (running/upcoming/past) в наш формат: матчи Dota 2 из всех турниров.
 * Матчи без двух команд (TBD) отбрасываем. Турнир — tournamentName.
 */
export function mapPandaScoreMatches(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .filter((m) => m?.opponents?.[0]?.opponent?.name && m?.opponents?.[1]?.opponent?.name)
    .map((m) => ({
      id: `ps-${m.id}`,
      tournament: tournamentName(m),
      team1: m.opponents?.[0]?.opponent?.name ?? '',
      team2: m.opponents?.[1]?.opponent?.name ?? '',
      stage: m.tournament?.name || m.serie?.full_name || '',
      format: m.number_of_games ? `Bo${m.number_of_games}` : '',
      status: m.status === 'running' ? 'live' : m.status === 'finished' ? 'finished' : 'upcoming',
      score: scoreOf(m),
      startsAt: m.scheduled_at ?? m.begin_at ?? null,
    }))
    .filter((m) => m.team1 && m.team2);
}

/**
 * Окно «сегодня + завтра» по локальному времени сервера: [начало сегодняшнего дня, конец завтрашнего].
 * Возвращает ISO-строки в UTC, как ждёт PandaScore.
 */
export function todayTomorrowWindow(now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 2);
  end.setMilliseconds(end.getMilliseconds() - 1);
  return { from: start.toISOString(), to: end.toISOString() };
}

/** URL предстоящих матчей Dota 2 только за окно «сегодня + завтра», по времени начала. */
export function buildUpcomingUrl(now = new Date()) {
  const { from, to } = todayTomorrowWindow(now);
  const url = new URL(`${PANDASCORE_BASE}/dota2/matches/upcoming`);
  url.searchParams.set('per_page', '100');
  url.searchParams.set('sort', 'scheduled_at');
  url.searchParams.set('range[scheduled_at]', `${from},${to}`);
  return url.toString();
}

/** URL прошедших матчей Dota 2 за сегодня (от начала дня до сейчас), новые сверху. */
export function buildPastUrl(now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const url = new URL(`${PANDASCORE_BASE}/dota2/matches/past`);
  url.searchParams.set('per_page', '100');
  url.searchParams.set('sort', '-scheduled_at');
  url.searchParams.set('range[scheduled_at]', `${start.toISOString()},${now.toISOString()}`);
  return url.toString();
}

/** Запрос running + upcoming матчей Dota 2 у PandaScore. Токен только в заголовке, в ошибки не попадает. */
async function fetchPandaScoreMatches(token) {
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  const get = async (u) => {
    const res = await fetch(u, { headers, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`PandaScore: HTTP ${res.status}`);
    return res.json();
  };
  const [running, upcoming] = await Promise.all([
    get(`${PANDASCORE_BASE}/dota2/matches/running?per_page=100`),
    get(buildUpcomingUrl()),
  ]);
  // Прошедшие матчи необязательны: если их не отдали, список предстоящих всё равно работает.
  const past = await get(buildPastUrl()).catch(() => []);
  return [running, upcoming, past].flat();
}

/** Срок жизни сохранённого на диске списка матчей (мин). Перезагрузка страницы его не обновляет. */
const MATCH_DISK_TTL_MS = (Number(process.env.MATCHES_TTL_MIN) || 30) * 60_000;
const MATCHES_FILE = 'matches.json';

/** Свежий ли момент сохранения (не в будущем и не старше ttl). */
export function isFresh(savedAt, ttlMs, now = Date.now()) {
  const t = Date.parse(savedAt);
  return Number.isFinite(t) && now - t >= 0 && now - t < ttlMs;
}

/** Сохранённый список PandaScore (любой давности) или null. */
async function readSavedMatches(file = dataFile(MATCHES_FILE)) {
  const saved = await readJson(file, null);
  return saved?.source === 'pandascore' && Array.isArray(saved.matches) && saved.matches.length ? saved : null;
}

/**
 * Список матчей. Порядок: память (60 с) → файл на диске (до MATCH_DISK_TTL_MS) → PandaScore.
 * refresh: true — пропустить кэши и запросить PandaScore заново.
 * При ошибке PandaScore отдаём последний сохранённый список с пометкой stale.
 */
export async function getMatches({ forceMock = false, refresh = false, file = dataFile(MATCHES_FILE) } = {}) {
  if (!forceMock && !refresh && matchCache.value && Date.now() - matchCache.at < MATCH_TTL_MS) return matchCache.value;

  const token = process.env.PANDASCORE_TOKEN;
  if (!forceMock && token) {
    if (!refresh) {
      const saved = await readSavedMatches(file);
      if (saved && isFresh(saved.savedAt, MATCH_DISK_TTL_MS)) {
        const value = { source: 'pandascore', savedAt: saved.savedAt, matches: saved.matches, cached: true };
        matchCache = { at: Date.now(), value };
        return value;
      }
    }
    try {
      const matches = mapPandaScoreMatches(await fetchPandaScoreMatches(token));
      if (matches.length) {
        const value = { source: 'pandascore', savedAt: new Date().toISOString(), matches, cached: false };
        await serialize(file, () => writeJsonFile(file, value)).catch((err) =>
          console.warn(`[matches] не удалось сохранить список: ${err.message}`));
        matchCache = { at: Date.now(), value };
        return value;
      }
      const value = { source: 'mock', reason: 'в расписании PandaScore нет матчей Dota 2 с двумя командами', matches: demoMatchList() };
      matchCache = { at: Date.now(), value };
      return value;
    } catch (err) {
      const reason = err.name === 'TimeoutError' ? 'таймаут PandaScore' : err.message;
      const saved = await readSavedMatches(file);
      const value = saved
        ? { source: 'pandascore', savedAt: saved.savedAt, matches: saved.matches, cached: true, stale: true, reason }
        : { source: 'mock', reason, matches: demoMatchList() };
      matchCache = { at: Date.now(), value };
      return value;
    }
  }

  const url = process.env.ODDS_UPSTREAM_MATCHES_URL;
  if (!forceMock && url) {
    const r = await fetchUpstreamJson(url);
    if (r.ok && validMatchList(r.data)) {
      matchCache = { at: Date.now(), value: { source: 'live', matches: r.data } };
      return matchCache.value;
    }
    const value = { source: 'mock', reason: r.ok ? 'неверный формат ответа' : r.reason, matches: demoMatchList() };
    matchCache = { at: Date.now(), value };
    return value;
  }
  const value = { source: 'mock', reason: forceMock ? 'запрошен демо-режим' : 'внешний источник не задан', matches: demoMatchList() };
  matchCache = { at: Date.now(), value };
  return value;
}

/**
 * Линия по карте. mode: 'auto' (внешний источник → мок) или 'mock'.
 * Возвращает { source, reason?, odds }.
 */
export async function getMapOdds(matchId, map, { mode = 'auto' } = {}) {
  const { matches } = await getMatches();
  let match = matches.find((m) => m.id === matchId);
  if (!match) {
    const demo = demoMatchList().find((m) => m.id === matchId);
    if (!demo) return { error: 'Матч не найден', status: 404 };
    match = demo;
  }

  if (mode !== 'mock' && process.env.ODDS_UPSTREAM_ODDS_URL) {
    const url = upstreamUrl(process.env.ODDS_UPSTREAM_ODDS_URL, { match: matchId, map });
    const r = await fetchUpstreamJson(url);
    if (r.ok) {
      const check = validateMapOdds(r.data);
      if (check.ok) return { source: 'live', odds: check.value };
      return { source: 'mock', reason: `неверный формат: ${check.errors[0]}`, odds: mockMapOdds(match, map) };
    }
    return { source: 'mock', reason: r.reason, odds: mockMapOdds(match, map) };
  }

  const reason = mode === 'mock' ? 'запрошен демо-режим' : 'внешний источник не задан';
  return { source: 'mock', reason, odds: mockMapOdds(match, map) };
}
