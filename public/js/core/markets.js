// Бизнес-логика рынков и сумм: валидация линии, отбор событий, сектора второго колеса.
// Чистые функции без DOM — их тестирует node --test.

import { shuffle } from './rng.js';
import { t } from '../i18n.js';

export const POOL_MIN = 2;
export const POOL_MAX = 300;
export const KILLS_RANGE = Object.freeze({ min: 1.85, max: 2.6 });
export const TAKE_PER_TOTAL = 3; // выбираем до 3 вариантов тотала, минимум 2
export const AMOUNT_SECTORS = 14; // целевое число сумм
export const AMOUNT_MIN_SECTORS = 2; // минимум сумм (только для узкого диапазона)
const AMOUNT_PREFERRED_MIN = 12; // для широкого диапазона стараемся дать не меньше 12 сумм
export const AMOUNT_MAX_LIMIT = 1_000_000_000;

const isOdds = (v) => typeof v === 'number' && Number.isFinite(v) && v > 1.01 && v < 100;
const isLine = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1000;

/**
 * Проверка линии по карте. Ожидаемая схема:
 * {
 *   winner:   { p1, p2 },
 *   kills:    [{ line, over, under }],       // тотал убийств
 *   duration: [{ line, over, under }],       // длительность, минуты
 *   parity:   { even, odd },                 // чёт / нечёт
 *   tormentor:{ p1, p2 },                    // первый Торментор
 *   roshan:   [{ line, over, under }]        // тотал Рошанов
 * }
 * Возвращает { ok, errors, value }.
 */
export function validateMapOdds(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['Ожидается JSON-объект'], value: null };
  }

  const checkPair = (name, obj, a, b) => {
    if (!obj || typeof obj !== 'object') {
      errors.push(`${name}: нет объекта`);
      return;
    }
    if (!isOdds(obj[a])) errors.push(`${name}.${a}: коэффициент должен быть числом 1.01–100`);
    if (!isOdds(obj[b])) errors.push(`${name}.${b}: коэффициент должен быть числом 1.01–100`);
  };

  const checkTotals = (name, arr) => {
    if (!Array.isArray(arr) || arr.length === 0) {
      errors.push(`${name}: нужен непустой массив линий`);
      return;
    }
    arr.forEach((row, i) => {
      if (!row || !isLine(row.line)) errors.push(`${name}[${i}].line: число линии`);
      if (!row || !isOdds(row.over)) errors.push(`${name}[${i}].over: коэффициент`);
      if (!row || !isOdds(row.under)) errors.push(`${name}[${i}].under: коэффициент`);
    });
  };

  checkPair('winner', raw.winner, 'p1', 'p2');
  checkPair('parity', raw.parity, 'even', 'odd');
  checkPair('tormentor', raw.tormentor, 'p1', 'p2');
  checkTotals('kills', raw.kills);
  checkTotals('duration', raw.duration);
  checkTotals('roshan', raw.roshan);

  return { ok: errors.length === 0, errors, value: errors.length ? null : raw };
}

const fmt = (n) => n.toFixed(2);

/** Лучшие исходы тотала: оба стороны каждой линии, в диапазоне кэфов, по убыванию кэфа. */
function bestTotalSides(lines, unitLabel, marketTag) {
  const candidates = [];
  for (const row of lines) {
    for (const side of ['over', 'under']) {
      const odds = row[side];
      if (odds >= KILLS_RANGE.min && odds <= KILLS_RANGE.max) {
        const word = side === 'over' ? 'ТБ' : 'ТМ';
        candidates.push({
          line: row.line,
          side,
          odds,
          label: `${marketTag} ${word} ${row.line}${unitLabel} • ${fmt(odds)}`,
          detail: `${marketTag} ${word} ${row.line}${unitLabel}`,
        });
      }
    }
  }
  candidates.sort((a, b) => b.odds - a.odds || a.line - b.line);
  return candidates.slice(0, TAKE_PER_TOTAL);
}

/** Линия Рошанов, ближайшая к 50/50 по вероятностям (наименьший маржинальный перекос). */
function balancedRoshanLine(lines) {
  return lines.reduce((best, row) => {
    const skew = Math.abs(1 / row.over - 1 / row.under);
    if (!best || skew < best.skew) return { row, skew };
    return best;
  }, null)?.row;
}

/**
 * Собирает пул событий для первого колеса.
 * @returns {{ events: Array, warnings: string[] }}
 */
export function buildEventPool(odds, { map, p1Name, p2Name }) {
  const warnings = [];
  const events = [];
  const mapTag = `(Карта ${map})`;

  // 1. Исход карты — обе команды
  events.push({
    id: `winner-p1-m${map}`,
    market: 'winner',
    label: `П1 ${mapTag} • ${fmt(odds.winner.p1)}`,
    odds: odds.winner.p1,
    detail: `Победа ${p1Name} на карте ${map}`,
  });
  events.push({
    id: `winner-p2-m${map}`,
    market: 'winner',
    label: `П2 ${mapTag} • ${fmt(odds.winner.p2)}`,
    odds: odds.winner.p2,
    detail: `Победа ${p2Name} на карте ${map}`,
  });

  // 2. Тотал убийств: 2–3 лучших варианта в диапазоне
  const kills = bestTotalSides(odds.kills, '', 'Убийства');
  if (kills.length < 2) warnings.push('Тотал убийств: меньше 2 вариантов в диапазоне 1.85–2.60');
  kills.forEach((k) =>
    events.push({ id: `kills-${k.line}-${k.side}-m${map}`, market: 'kills', label: k.label, odds: k.odds, detail: k.detail })
  );

  // 3. Длительность карты в минутах: 2–3 лучших варианта
  const duration = bestTotalSides(odds.duration, ' мин', 'Длит.');
  if (duration.length < 2) warnings.push('Длительность: меньше 2 вариантов в диапазоне 1.85–2.60');
  duration.forEach((d) =>
    events.push({ id: `dur-${d.line}-${d.side}-m${map}`, market: 'duration', label: d.label, odds: d.odds, detail: d.detail })
  );

  // 4. Чёт / Нечёт по убийствам
  events.push({
    id: `parity-even-m${map}`,
    market: 'parity',
    label: `Убийства Чёт • ${fmt(odds.parity.even)}`,
    odds: odds.parity.even,
    detail: `Общее число убийств на карте ${map} — чётное`,
  });
  events.push({
    id: `parity-odd-m${map}`,
    market: 'parity',
    label: `Убийства Нечёт • ${fmt(odds.parity.odd)}`,
    odds: odds.parity.odd,
    detail: `Общее число убийств на карте ${map} — нечётное`,
  });

  // 5. Первый Торментор
  events.push({
    id: `tormentor-p1-m${map}`,
    market: 'tormentor',
    label: `1-й Торментор: П1 • ${fmt(odds.tormentor.p1)}`,
    odds: odds.tormentor.p1,
    detail: `Первый Торментор на карте ${map} убьёт ${p1Name}`,
  });
  events.push({
    id: `tormentor-p2-m${map}`,
    market: 'tormentor',
    label: `1-й Торментор: П2 • ${fmt(odds.tormentor.p2)}`,
    odds: odds.tormentor.p2,
    detail: `Первый Торментор на карте ${map} убьёт ${p2Name}`,
  });

  // 6. Тотал Рошанов ТБ / ТМ (линия, ближайшая к балансу)
  const roshan = balancedRoshanLine(odds.roshan);
  if (roshan) {
    events.push({
      id: `roshan-over-${roshan.line}-m${map}`,
      market: 'roshan',
      label: `Рошаны ТБ ${roshan.line} • ${fmt(roshan.over)}`,
      odds: roshan.over,
      detail: `Рошанов на карте ${map} — больше ${roshan.line}`,
    });
    events.push({
      id: `roshan-under-${roshan.line}-m${map}`,
      market: 'roshan',
      label: `Рошаны ТМ ${roshan.line} • ${fmt(roshan.under)}`,
      odds: roshan.under,
      detail: `Рошанов на карте ${map} — меньше ${roshan.line}`,
    });
  }

  if (events.length < POOL_MIN || events.length > POOL_MAX) {
    warnings.push(`Пул содержит ${events.length} секторов, допустимо ${POOL_MIN}–${POOL_MAX}`);
  }
  return { events, warnings };
}

/** Шаг округления: самый крупный «красивый» шаг, при котором остаётся достаточно уникальных значений. */
const NICE_STEPS = [1000, 500, 250, 100, 50, 25, 10, 5, 1];

/**
 * Разбивает [min..max] примерно на 14 округлённых сумм (не меньше 12, если диапазон позволяет),
 * включая min и max. Узкий диапазон даёт столько сумм, сколько в нём есть целых значений (от 2).
 * Возвращает перемешанный массив уникальных целых чисел.
 */
export function buildAmountSectors(min, max) {
  if (!Number.isInteger(min) || !Number.isInteger(max)) {
    throw new TypeError(t('amount.intSum'));
  }
  if (min < 1) throw new RangeError(t('amount.minSum'));
  if (max > AMOUNT_MAX_LIMIT) throw new RangeError(t('amount.maxLimit', { max: AMOUNT_MAX_LIMIT }));
  if (max <= min) throw new RangeError(t('amount.toGtFrom'));
  const span = max - min;
  if (span + 1 < AMOUNT_MIN_SECTORS) {
    throw new RangeError(t('amount.narrow', { min: AMOUNT_MIN_SECTORS }));
  }

  const target = Math.min(AMOUNT_SECTORS, span + 1);
  for (const step of NICE_STEPS) {
    const set = new Set([min, max]);
    for (let i = 1; i < target - 1; i++) {
      const raw = min + (span * i) / (target - 1);
      const rounded = Math.round(raw / step) * step;
      if (rounded > min && rounded < max) set.add(rounded);
    }
    if (set.size >= Math.min(AMOUNT_PREFERRED_MIN, target)) {
      return shuffle([...set].sort((a, b) => a - b));
    }
  }
  // Недостижимо: шаг 1 даёт все точки диапазона, оставлено как страховка
  throw new RangeError(t('amount.noSectors'));
}

/** Разбор коэффициента из поля ввода: «1.95» и «1,95» допустимы. null — если не число в диапазоне. */
export function parseOdds(raw) {
  const s = String(raw ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const v = Number(s);
  return isOdds(v) ? v : null;
}

/** Предсозданные пары «событие — коэффициент» для карты. Названия редактируемые, коэффициенты пустые. */
export function templateRows(map, team1, team2) {
  return [
    { name: `П1 (Карта ${map})`, team: team1, odds: '' },
    { name: `П2 (Карта ${map})`, team: team2, odds: '' },
    { name: 'Убийства ТБ 44.5', odds: '' },
    { name: 'Убийства ТМ 44.5', odds: '' },
    { name: 'Убийства ТБ 52.5', odds: '' },
    { name: 'Убийства ТМ 52.5', odds: '' },
    { name: 'Длит. ТБ 33.5 мин', odds: '' },
    { name: 'Длит. ТМ 33.5 мин', odds: '' },
    { name: 'Убийства Чёт', odds: '' },
    { name: 'Убийства Нечёт', odds: '' },
    { name: '1-й Торментор: П1', team: team1, odds: '' },
    { name: '1-й Торментор: П2', team: team2, odds: '' },
    { name: 'Рошаны ТБ 3.5', odds: '' },
    { name: 'Рошаны ТМ 3.5', odds: '' },
  ];
}

/**
 * Пул из ручных строк. Строки без коэффициента пропускаются.
 * Возвращает { events, errors }: при ошибках events пустой.
 */
export function buildManualPool(rows, { map }) {
  const errors = [];
  const events = [];
  rows.forEach((r, i) => {
    const raw = String(r.odds ?? '').trim();
    if (raw === '') return;
    const name = String(r.name ?? '').trim();
    if (!name) {
      errors.push(t('row.noName', { i: i + 1 }));
      return;
    }
    const odds = parseOdds(raw);
    if (odds === null) {
      errors.push(t('row.badOdds', { name }));
      return;
    }
    events.push({
      id: `manual-m${map}-${i}`,
      market: 'manual',
      name,
      label: `${name} • ${fmt(odds)}`,
      odds,
      detail: r.team ? `${name} — ${r.team}` : name,
    });
  });
  if (!errors.length && (events.length < POOL_MIN || events.length > POOL_MAX)) {
    errors.push(t('pool.count', { n: events.length, min: POOL_MIN, max: POOL_MAX }));
  }
  return { events: errors.length ? [] : events, errors };
}

/**
 * Значение демо-линии для названия строки (или null, если такой линии в демо нет).
 * Понимает названия из templateRows: П1/П2, Торментор, Чёт/Нечёт, «ТБ/ТМ линия».
 */
export function demoOddsForName(name, odds) {
  const n = String(name ?? '').trim();
  if (/^П1\b/.test(n)) return odds.winner?.p1 ?? null;
  if (/^П2\b/.test(n)) return odds.winner?.p2 ?? null;
  if (/Торментор: П1/.test(n)) return odds.tormentor?.p1 ?? null;
  if (/Торментор: П2/.test(n)) return odds.tormentor?.p2 ?? null;
  if (/Нечёт$/.test(n)) return odds.parity?.odd ?? null;
  if (/Чёт$/.test(n)) return odds.parity?.even ?? null;

  const m = n.match(/^(Убийства|Длит\.|Рошаны)\s+(ТБ|ТМ)\s+([\d.]+)/);
  if (!m) return null;
  const [, kind, side, lineStr] = m;
  const line = Number(lineStr);
  const list = kind === 'Убийства' ? odds.kills : kind === 'Длит.' ? odds.duration : odds.roshan;
  const row = (list ?? []).find((r) => r.line === line);
  if (!row) return null;
  return side === 'ТБ' ? row.over : row.under;
}

/**
 * Переносит живую линию (например, из Polymarket) в строки формы.
 * Только заполняет совпавшие по названию строки. Строки никогда не добавляются и не удаляются:
 * новые события добавляются вручную (построчно или списком).
 */
export function mergeOddsIntoRows(rows, odds) {
  let filled = 0;
  const next = rows.map((r) => {
    const v = demoOddsForName(r.name, odds);
    if (v == null) return { ...r };
    filled++;
    return { ...r, odds: v.toFixed(2), src: 'live' };
  });
  return { rows: next, filled };
}

/**
 * Подставляет демо-значения в строки. Заполняет пустые строки и строки с прежним демо-значением.
 * Строки с живой линией (src === 'live') и введённые вручную значения не трогает.
 * Возвращает { rows, filled, kept }: kept — сколько строк с демо-линией сохранено как есть.
 */
export function applyDemoToRows(rows, odds) {
  let filled = 0;
  let kept = 0;
  const next = rows.map((r) => {
    const v = demoOddsForName(r.name, odds);
    if (v == null) return r;
    const hasValue = String(r.odds ?? '').trim() !== '';
    if (hasValue && r.src !== 'demo') {
      kept++;
      return r;
    }
    filled++;
    return { ...r, odds: v.toFixed(2), src: 'demo' };
  });
  return { rows: next, filled, kept };
}

// Строка вида «название — 1.55»: последнее число в конце строки — коэффициент.
const LIST_LINE_RE = /^(.*?)[\s\-—–:•|]+(\d+(?:[.,]\d+)?)\s*$/;

function normName(s) {
  return String(s ?? '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

/**
 * Разбирает текст «одна строка — одно событие». Возвращает { entries, bad }:
 * entries — [{ name, odds }], bad — строки, которые не удалось разобрать.
 */
export function parseOddsList(text) {
  const entries = [];
  const bad = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(LIST_LINE_RE);
    const name = m?.[1].trim();
    const odds = m ? parseOdds(m[2]) : null;
    if (!name || odds === null) bad.push(line);
    else entries.push({ name, odds: odds.toFixed(2) });
  }
  return { entries, bad };
}

/**
 * Применяет разобранный список к строкам формы: совпавшие по названию (без регистра и ё)
 * обновляются введённым значением, остальные добавляются новой строкой.
 */
export function applyOddsList(rows, entries) {
  const next = rows.map((r) => ({ ...r }));
  let updated = 0;
  let added = 0;
  for (const e of entries) {
    const key = normName(e.name);
    const row = next.find((r) => normName(r.name) === key);
    if (row) {
      row.odds = e.odds;
      delete row.src; // ввод вручную: поле больше не демо и не live
      updated++;
    } else {
      next.push({ name: e.name, odds: e.odds });
      added++;
    }
  }
  return { rows: next, updated, added };
}

/**
 * Подтянутые из живой линии строки (src === 'live') — вперёд.
 * Порядок внутри обеих групп сохраняется.
 */
export function orderPulledFirst(rows) {
  const live = rows.filter((r) => r.src === 'live');
  const rest = rows.filter((r) => r.src !== 'live');
  return [...live, ...rest];
}

// ---------- Группы маркетов и вероятности ----------

export const DEFAULT_CHANCE = 100;
export const MIN_WHEEL_SECTORS = 2;

/**
 * Правило группы: { prefix, chance }. Группа — все маркеты, название которых начинается с prefix
 * (по целым словам). chance (0–100) — шанс, что группа попадёт в колесо.
 */
/** Все «Пик героя <герой>» — одна группа с этим префиксом. */
/** Наибольший формат матча (Bo5 — пять карт). Сервер и интерфейс проверяют номер карты по этой границе. */
export const MAX_MAPS = 5;

/** Сколько карт в матче по формату «BoN»: Bo3 → 3, Bo5 → 5. Без распознанного формата — 3. */
export function mapsInFormat(format) {
  const m = /^Bo(\d+)$/i.exec(String(format ?? '').trim());
  return m && Number(m[1]) >= 1 ? Math.min(Number(m[1]), MAX_MAPS) : 3;
}

export const HERO_PICK_PREFIX = 'Пик героя';
const isHeroPickKey = (key) => /^пик героя\s+\S/.test(key);

export function sanitizeRules(list) {
  const out = new Map();
  for (const r of Array.isArray(list) ? list : []) {
    const prefix = String(r?.prefix ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const chance = Math.round(Number(r?.chance));
    const key = normName(prefix);
    if (!key || !Number.isFinite(chance) || chance < 0 || chance > 100) continue;
    out.set(key, { prefix, chance });
  }
  // Правила «Пик героя <герой>» (старые автоматические) объединяем в одно «Пик героя».
  const heroKeys = [...out.keys()].filter(isHeroPickKey);
  if (heroKeys.length) {
    const plainKey = normName(HERO_PICK_PREFIX);
    const chance = out.get(plainKey)?.chance ?? out.get(heroKeys[0]).chance;
    for (const k of heroKeys) out.delete(k);
    out.set(plainKey, { prefix: HERO_PICK_PREFIX, chance });
  }
  // Сортировка: большая вероятность сверху, при равенстве — по названию.
  return [...out.values()].sort((x, y) => y.chance - x.chance || x.prefix.localeCompare(y.prefix, 'ru'));
}

/** Ключ группы события или null. Если подходят несколько правил, берётся самое длинное. */
/** Для правила «База Больше» / «База Меньше» — { base, side }, иначе null. Ключи уже нормализованы. */
export function splitSide(key) {
  const m = /^(.+?)\s+(больше|меньше)$/.exec(key);
  return m ? { base: m[1], side: m[2] } : null;
}

const startsWithWord = (n, p) => n.startsWith(p) && (n.length === p.length || !/\p{L}/u.test(n.charAt(p.length)));

/** Совпадает ли нормализованное название с правилом (ключом) группы. */
function matchesRule(n, p) {
  const split = splitSide(p);
  if (!split) return startsWithWord(n, p);
  // База с начала названия, затем любые слова (например, команда), затем нужная сторона.
  if (!startsWithWord(n, split.base)) return false;
  return wordsOf(n.slice(split.base.length)).includes(split.side);
}

export function groupOf(name, rules = []) {
  const n = normName(name);
  let best = null;
  for (const r of rules) {
    const p = normName(r.prefix);
    if (!p || (best !== null && best.length >= p.length)) continue;
    if (matchesRule(n, p)) best = p;
  }
  return best;
}

/** Шанс группы (0–100). Для группы без правила — 100. */
export function groupChance(key, rules = []) {
  const rule = rules.find((r) => normName(r.prefix) === key);
  return rule ? rule.chance : DEFAULT_CHANCE;
}

/** Ширина сектора маркета на колесе = вероятность его группы (100 без правила). Ноль — маркет на колесо не попадает. */
export function sectorWeight(event, rules = []) {
  return groupChance(groupOf(event.name, rules), rules);
}

/**
 * Выбор секторов колеса: случайные size событий из всех загруженных. Вероятность на отбор не влияет,
 * она задаёт ширину сектора (см. sectorWeight). Маркеты с шансом 0 не берутся.
 */
export function pickWheelSectors(all, size, rules = []) {
  const candidates = all.filter((e) => sectorWeight(e, rules) > 0);
  return shuffle(candidates).slice(0, Math.min(size, candidates.length));
}

/**
 * Выпавший на билете маркет вместе со всей своей группой уходит с колеса. Освободившиеся места
 * занимают случайные маркеты из загруженных: не из этой группы, не уже стоящие на колесе и не с шансом 0.
 * Если подходящих не хватает, лишние места убираются, но не ниже MIN_WHEEL_SECTORS.
 * Исходный массив не меняется. Возвращает { wheel, added, removed }.
 */
export function replaceDrawn(wheel, all, drawnId, rules = []) {
  const drawn = wheel.find((e) => e.id === drawnId);
  if (!drawn) return { wheel, added: [], removed: 0 };
  const key = groupOf(drawn.name, rules);
  const isGroup = (e) => (key === null ? e.id === drawn.id : groupOf(e.name, rules) === key);

  const positions = [];
  wheel.forEach((e, i) => {
    if (isGroup(e)) positions.push(i);
  });

  const inWheel = new Set(wheel.map((e) => e.id));
  const spares = shuffle(all.filter((e) => !inWheel.has(e.id) && !isGroup(e) && sectorWeight(e, rules) > 0));

  const next = wheel.slice();
  const added = [];
  const unfilled = [];
  for (const pos of positions) {
    if (spares.length) {
      const s = spares.pop();
      next[pos] = s;
      added.push(s);
    } else {
      unfilled.push(pos);
    }
  }
  let removed = 0;
  for (const pos of unfilled.reverse()) {
    if (next.length > MIN_WHEEL_SECTORS) {
      next.splice(pos, 1);
      removed++;
    }
  }
  return { wheel: next, added, removed };
}

/** Потенциальный выигрыш = сумма × коэффициент, до копеек. */
export function potentialWin(amount, odds) {
  return Math.round(amount * odds * 100) / 100;
}

// ---------- Фильтр маркетов по команде ----------

const wordsOf = (s) => normName(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * Относится ли маркет к команде (side: 1 или 2). Признаки: полное название команды в названии маркета,
 * первое слово названия команды (например «1W» у «1w Team»; если у соперника то же слово, не используем)
 * и код П1 / П2 для победы команды.
 */
/** Слова, которые есть почти у всех команд («Team Spirit» → «Spirit»). В сравнении не участвуют. */
const GENERIC_TEAM_WORDS = new Set(['team', 'esports', 'gaming', 'club']);
const distinctiveWords = (team) => wordsOf(team).filter((w) => w.length >= 2 && !GENERIC_TEAM_WORDS.has(w));

export function marketBelongsToTeam(name, { team, other, side }) {
  const full = normName(team);
  if (!full) return false;
  if (normName(name).includes(full)) return true;
  const words = wordsOf(name);
  // Отличительное слово команды: «Yandex» у «Team Yandex», «Liquid» у «Team Liquid».
  // Слово, которое есть и у соперника, не считаем признаком команды.
  const theirs = new Set(distinctiveWords(other ?? ''));
  if (distinctiveWords(team).some((w) => !theirs.has(w) && words.includes(w))) return true;
  return words.includes(`п${side}`);
}

/** Маркеты, относящиеся к команде side. Исходный массив не меняется. */
export function filterEventsByTeam(events, { team, other, side }) {
  return events.filter((e) => marketBelongsToTeam(e.name, { team, other, side }));
}

/**
 * Убирает из списка выпавший маркет вместе с его группой. Без группы убирается только сам маркет.
 * Исходный массив не меняется.
 */
export function removeGroupOf(events, drawn, rules = []) {
  const key = groupOf(drawn.name, rules);
  // Без группы убираем сам маркет: по id, а для строк списка без id — по названию.
  const sameMarket = (e) => (drawn.id != null && e.id != null
    ? e.id === drawn.id
    : normName(e.name) === normName(drawn.name));
  return events.filter((e) => (key === null ? !sameMarket(e) : groupOf(e.name, rules) !== key));
}

// ---------- Автоматические правила групп ----------

/** Вероятность по умолчанию для группы, добавленной автоматически. */
export const AUTO_GROUP_CHANCE = 67;

/** Слова, с которых начинается вариант маркета (линия, сторона, чёт/нечёт). Префикс группы до них. */
const VARIANT_WORDS = new Set(['больше', 'меньше', 'четный', 'нечетный', 'чет', 'нечет', 'тб', 'тм']);

/**
 * Предлагаемый префикс группы для названия маркета: часть до варианта.
 * «Продолжительность карты Меньше 46» → «Продолжительность карты»; «Исход П1 (Карта 1)» → «Исход»;
 * «Гонка убийств 1W 15» → «Гонка убийств». Слова команд (в том числе тег вроде 1W) и П1/П2 тоже обрывают префикс.
 * Возвращает null, если префикса нет.
 */
export function suggestGroupPrefix(name, teams = []) {
  if (isHeroPickKey(normName(name))) return HERO_PICK_PREFIX;
  const teamWords = new Set(teams.flatMap((t) => wordsOf(t)).filter((w) => w.length >= 2));
  const tokens = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  const kept = [];
  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i];
    const core = normName(raw).replace(/[^\p{L}\p{N}]/gu, '');
    if (i > 0 && (/\d/.test(core) || VARIANT_WORDS.has(core) || /^п\d+$/.test(core) || teamWords.has(core))) break;
    if (i === 0 && (VARIANT_WORDS.has(core) || /^п\d+$/.test(core))) return null;
    kept.push(raw);
  }
  const base = kept.join(' ').replace(/[\s:.\-/]+$/u, '').trim();
  if (!base) return null;
  const side = tokens.slice(kept.length).map((raw) => normName(raw).replace(/[^\p{L}\p{N}]/gu, ''))
    .find((core) => core === 'больше' || core === 'меньше');
  return side ? `${base} ${side[0].toUpperCase()}${side.slice(1)}` : base;
}

/**
 * Правила групп, которых не хватает для маркетов: маркет, не попавший ни в одну группу, получает правило
 * с предлагаемым префиксом и вероятностью AUTO_GROUP_CHANCE. Возвращает { rules, added } (added — новые префиксы).
 */
export function addMissingGroupRules(events, rules = [], teams = []) {
  let next = sanitizeRules(rules);
  const added = [];
  for (const e of events) {
    const prefix = suggestGroupPrefix(e.name, teams);
    if (!prefix) continue;
    const key = normName(prefix);
    // Сторона (Больше/Меньше) получает своё правило. Обычная группа добавляется, только если маркет ничем не покрыт.
    const covered = splitSide(key)
      ? next.some((r) => normName(r.prefix) === key)
      : groupOf(e.name, next) !== null;
    if (covered) continue;
    next = sanitizeRules([...next, { prefix, chance: AUTO_GROUP_CHANCE }]);
    if (!added.includes(prefix)) added.push(prefix);
  }
  return { rules: next, added };
}

/**
 * Убирает из списка маркеты, чья группа в чёрном списке (ключи групп из groupOf).
 * Возвращает { kept, skipped }. Исходный массив не меняется.
 */
export function filterBlacklistedGroups(items, blacklist = [], rules = []) {
  const black = new Set(blacklist);
  const kept = items.filter((it) => {
    const key = groupOf(it.name, rules);
    return !(key !== null && black.has(key));
  });
  return { kept, skipped: items.length - kept.length };
}
