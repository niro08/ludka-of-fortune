// Адаптер Polymarket: картные коэффициенты Dota 2 без ключа.
//  • поиск события по командам (gamma-api, public-search)
//  • рынки «Game N Winner» и «Total Kills Over/Under X in Game N?» → карта N = Game N
//  • цена исхода = середина стакана (clob-api /book), коэффициент = 1 / p
// Цены предсказательного рынка, а не букмекерские линии. Тонкий стакан — отбрасываем.

const GAMMA = 'https://gamma-api.polymarket.com';
const CLOB = 'https://clob.polymarket.com';
const TIMEOUT_MS = 5000;
const WIDE_SPREAD = 0.1; // шире 10 пунктов — цена помечаем как ненадёжную, но не отбрасываем
const KILL_LINES_MAX = 3; // берём 3 самые сбалансированные линии тотала
const CACHE_TTL_MS = 15_000;

const cache = new Map();

async function cached(key, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Polymarket: HTTP ${res.status}`);
  return res.json();
}

/** Нормализация для сравнения названий команд. */
export function norm(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Поля gamma иногда приходят строкой JSON, иногда массивом. */
function asArray(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') {
    try {
      const parsed = JSON.parse(v);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function sameTeam(outcome, team) {
  const a = norm(outcome);
  const b = norm(team);
  return Boolean(a) && Boolean(b) && (a === b || a.includes(b) || b.includes(a));
}

/** Коэффициент из вероятности: 1/p, до сотых, в разумных границах. */
export function toOdds(p) {
  const v = Math.round((1 / p) * 100) / 100;
  return Math.min(99, Math.max(1.01, v));
}

/** Лучшие bid и ask стакана, или null, если какой-то стороны нет. */
function bestBidAsk(book) {
  const bids = (book?.bids ?? []).map((l) => Number(l.price)).filter(Number.isFinite);
  const asks = (book?.asks ?? []).map((l) => Number(l.price)).filter(Number.isFinite);
  if (!bids.length || !asks.length) return null;
  return { bid: Math.max(...bids), ask: Math.min(...asks) };
}

/** Середина стакана, или null, если одна из сторон пуста. Широкий спред не отбрасывается. */
export function midFromBook(book) {
  const ba = bestBidAsk(book);
  if (!ba) return null;
  return (ba.bid + ba.ask) / 2;
}

/** Стакан широкий (спред больше WIDE_SPREAD) — цена ориентировочная. */
export function isWideBook(book) {
  const ba = bestBidAsk(book);
  return !ba || ba.ask - ba.bid > WIDE_SPREAD;
}

/** Рынки конкретной карты (Game N) среди всех рынков события. Закрытые и неактивные пропускаем. */
export function findMapMarkets(markets, mapN) {
  const live = (m) => m && m.active !== false && !m.closed;
  const winnerRe = new RegExp(`\\bGame ${mapN} Winner\\b`);
  const winner = markets.find((m) => live(m) && winnerRe.test(m.question ?? '')) ?? null;

  const kills = [];
  for (const m of markets) {
    const mm = /Total Kills Over\/Under ([\d.]+) in Game (\d+)\?/.exec(m?.question ?? '');
    if (mm && Number(mm[2]) === mapN && live(m)) kills.push({ line: Number(mm[1]), market: m });
  }
  return { winner, kills };
}

/** Токены, цены которых нужны для сборки линии. */
export function tokensForMap({ winner, kills }) {
  const out = [];
  if (winner) out.push(...asArray(winner.clobTokenIds));
  for (const k of kills) out.push(...asArray(k.market.clobTokenIds));
  return out.filter(Boolean);
}

/**
 * Собирает линию карты из рынков и функции midOf(tokenId) → p | null.
 * Возвращает { odds, warnings } в схеме, которую понимает demoOddsForName.
 */
export function assembleMapOdds({ winner, kills }, team1, team2, midOf) {
  const warnings = [];
  const odds = {};

  if (winner) {
    const outs = asArray(winner.outcomes);
    const toks = asArray(winner.clobTokenIds);
    const i1 = outs.findIndex((o) => sameTeam(o, team1));
    const i2 = outs.findIndex((o) => sameTeam(o, team2));
    const p1 = i1 >= 0 ? midOf(toks[i1]) : null;
    const p2 = i2 >= 0 ? midOf(toks[i2]) : null;
    if (p1 && p2) odds.winner = { p1: toOdds(p1), p2: toOdds(p2) };
    else warnings.push('Победитель карты: цена ненадёжна или не найдена');
  } else {
    warnings.push('Рынка победителя на эту карту нет');
  }

  const lines = [];
  for (const k of kills) {
    const outs = asArray(k.market.outcomes);
    const toks = asArray(k.market.clobTokenIds);
    const iO = outs.findIndex((o) => /over/i.test(String(o)));
    const iU = outs.findIndex((o) => /under/i.test(String(o)));
    const pO = iO >= 0 ? midOf(toks[iO]) : null;
    const pU = iU >= 0 ? midOf(toks[iU]) : null;
    if (pO && pU) lines.push({ line: k.line, over: toOdds(pO), under: toOdds(pU), skew: Math.abs(pO - 0.5) });
  }
  if (lines.length) {
    odds.kills = lines
      .sort((a, b) => a.skew - b.skew)
      .slice(0, KILL_LINES_MAX)
      .sort((a, b) => a.line - b.line)
      .map(({ line, over, under }) => ({ line, over, under }));
  } else if (kills.length) {
    warnings.push('Тоталы убийств: нет цен (пустой стакан с одной стороны)');
  } else {
    warnings.push('Рынков тотала убийств на эту карту нет');
  }

  return { odds, warnings };
}

/** Поиск открытого события Dota 2, где в названии есть обе команды. */
export async function findEvent(team1, team2) {
  return cached(`event:${norm(team1)}|${norm(team2)}`, async () => {
    const q = encodeURIComponent(`${team1} ${team2}`);
    const data = await getJson(`${GAMMA}/public-search?q=${q}&limit_per_type=10`);
    const t1 = norm(team1);
    const t2 = norm(team2);
    return (
      (data.events ?? []).find((e) => {
        if (e.closed) return false;
        const t = norm(e.title);
        return /dota/.test(t) && t.includes(t1) && t.includes(t2);
      }) ?? null
    );
  });
}

/**
 * Середины стаканов для набора токенов, параллельно. Ошибка одного токена не валит остальные.
 * Возвращает { mids: Map<token, p>, wide: число цен из широких стаканов }.
 */
async function fetchMids(tokens) {
  const unique = [...new Set(tokens)];
  const entries = await Promise.all(
    unique.map(async (t) => {
      try {
        const book = await getJson(`${CLOB}/book?token_id=${encodeURIComponent(t)}`);
        return [t, midFromBook(book), isWideBook(book)];
      } catch {
        return [t, null, false];
      }
    }),
  );
  const mids = new Map();
  let wide = 0;
  for (const [t, mid, isWide] of entries) {
    if (mid === null) continue;
    mids.set(t, mid);
    if (isWide) wide++;
  }
  return { mids, wide };
}

/**
 * Главная функция: линия карты для матча из нашего списка.
 * Возвращает { found, reason?, event?, map?, odds?, warnings? }.
 */
export async function getPolymarketMapOdds(match, mapN) {
  try {
    const event = await findEvent(match.team1, match.team2);
    if (!event) return { found: false, reason: 'матча нет среди открытых рынков Polymarket' };

    const eventInfo = { title: event.title, slug: event.slug };
    const markets = findMapMarkets(event.markets ?? [], mapN);
    if (!markets.winner && !markets.kills.length) {
      return { found: false, reason: `на Polymarket нет рынков на карту ${mapN}`, event: eventInfo };
    }

    const { mids, wide } = await fetchMids(tokensForMap(markets));
    const { odds, warnings } = assembleMapOdds(markets, match.team1, match.team2, (t) => mids.get(t) ?? null);
    if (wide > 0) warnings.push(`${wide} цен из широких стаканов (спред больше 10 пунктов), проверьте`);
    return { found: true, event: eventInfo, map: mapN, odds, warnings };
  } catch (err) {
    return { found: false, reason: err.name === 'TimeoutError' ? 'таймаут Polymarket' : err.message };
  }
}
