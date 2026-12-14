// Контроллер приложения: сцены, поток «матч → карта → ручные коэффициенты → колесо событий →
// колесо суммы → билет».

import { Wheel } from './wheel.js';
import { unlock, setMuted, isMuted, playFanfare } from './audio.js';
import { t, applyI18n, setLang, getLang } from './i18n.js';
import { localizeMarketName, shortTeamName, shortenTeamsInText } from './core/market-names.js';
import {
  buildAmountSectors,
  pickWheelSectors,
  replaceDrawn,
  sanitizeRules,
  filterEventsByTeam,
  removeGroupOf,
  addMissingGroupRules,
  groupOf,
  filterBlacklistedGroups,
  applyOddsList,
  buildManualPool,
  parseOddsList,
  parseOdds,
  potentialWin,
  MIN_WHEEL_SECTORS,
  POOL_MIN,
  POOL_MAX,
  mapsInFormat,
  sectorWeight,
} from './core/markets.js';
import { randomUint32, shuffle } from './core/rng.js';

const gsap = window.gsap;
const confetti = window.confetti;

const STAGES = ['lobby', 'map', 'event', 'amount', 'ticket'];
const GOLD_CONFETTI = ['#fff6cf', '#f4d27a', '#d4a13a', '#ffffff'];
const EMERALD_CONFETTI = ['#3dffb0', '#0d6b47', '#1fbf85', '#f4d27a'];

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const sections = Object.fromEntries(STAGES.map((s) => [s, $(`#stage-${s}`)]));

const WHEEL_SIZE_DEFAULT = 14;
const WHEEL_SIZE_MAX = 300;

const state = {
  stage: 'lobby',
  matches: [],
  match: null,
  map: null,
  rows: [], // текущие пары «событие — коэффициент» выбранной карты
  drafts: {}, // сохранённые пары по картам, чтобы не терять ввод при смене карты
  allEvents: [], // все загруженные события карты
  pool: [], // сектора колеса №1 (подмножество allEvents)
  wheelSize: WHEEL_SIZE_DEFAULT,
  wheelSizePending: false,
  teamFilter: 'off', // фильтр маркетов по команде: 'off' | 'k1' | 'k2' // размер менялся во время вращения, применить после остановки
  groupRules: [], // правила вероятностей групп маркетов: общие для всех матчей и карт
  event: null,
  oddsSource: null, // 'manual'
  amounts: [],
  amount: null,
  ticket: null, // данные последнего билета, чтобы перерисовать его при смене языка
  autoTimers: new Set(),
};

let wheelEvent = null;
let wheelAmount = null;

const fmtInt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const fmtMoney = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
const fmtOdds = (n) => n.toFixed(2);
/** Подпись сектора колеса на текущем языке (данные и правила групп остаются на русском). */
const sectorLabel = (e) => `${localizeMarketName(e.name)} • ${fmtOdds(e.odds)}`;

// ---------- Утилиты DOM ----------

function h(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('data-') || k.startsWith('aria-')) node.setAttribute(k, v);
    else node[k] = v;
  }
  for (const c of [].concat(children)) if (c) node.append(c);
  return node;
}

function toast(message, ms = 3800) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), ms);
}

function setBanner(kind, text) {
  const b = $('#banner');
  if (!text) {
    b.hidden = true;
    return;
  }
  b.className = `banner banner--${kind}`;
  b.textContent = text;
  b.hidden = false;
}

function setStatus(text, isError = false) {
  const s = $('#odds-status');
  s.textContent = text;
  s.classList.toggle('status--error', isError);
}

async function api(path) {
  const res = await fetch(path, { headers: { Accept: 'application/json' }, cache: 'no-store' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || t('err.server', { status: res.status }));
  return body;
}

/** Запрос с телом (POST) или без (DELETE). */
async function apiSend(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || t('err.server', { status: res.status }));
  return data;
}

const formatWhen = (iso) =>
  new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function scheduleAuto(fn, ms) {
  const id = setTimeout(() => {
    state.autoTimers.delete(id);
    fn();
  }, ms);
  state.autoTimers.add(id);
}

function clearAutoTimers() {
  state.autoTimers.forEach(clearTimeout);
  state.autoTimers.clear();
}

// ---------- Навигация между сценами ----------

function go(name) {
  clearAutoTimers();
  state.stage = name;
  for (const s of STAGES) sections[s].hidden = s !== name;
  renderStepper();
  renderHeaderMatch();
  const next = sections[name];
  if (gsap) gsap.fromTo(next, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.45, ease: 'power2.out', clearProps: 'transform' });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderStepper() {
  const idx = STAGES.indexOf(state.stage);
  $$('#stepper li').forEach((li) => {
    const i = STAGES.indexOf(li.dataset.stage);
    li.classList.toggle('is-active', i === idx);
    li.classList.toggle('is-done', i < idx);
  });
}

// ---------- Шаг 1: матчи ----------

async function loadMatches({ forceMock = false, refresh = false } = {}) {
  const list = $('#match-list');
  list.innerHTML = '';
  list.append(h('p', { class: 'muted', text: t('lobby.loading') }));
  try {
    const q = [forceMock && 'mode=mock', refresh && 'refresh=1'].filter(Boolean).join('&');
    const data = await api(`/api/matches${q ? `?${q}` : ''}`);
    state.matches = data.matches;
    renderMatches();
    const when = data.savedAt ? formatWhen(data.savedAt) : '';
    $('#matches-meta').textContent = when ? t('lobby.listFrom', { when }) : '';
    if (data.source === 'pandascore' && data.stale) {
      setBanner('demo', t('lobby.staleBanner', { reason: data.reason, when }));
    } else if (data.source === 'pandascore') {
      setBanner('live', '');
    } else {
      setBanner('demo', t('lobby.demoBanner', { reason: data.reason || t('lobby.noSource') }));
    }
  } catch (err) {
    list.innerHTML = '';
    list.append(h('p', { class: 'status status--error', text: t('err.load', { message: err.message }) }));
    setBanner('error', t('err.serverDown'));
  }
}

/** Порядок в списке: LIVE, затем предстоящие по времени, затем завершённые (последние сверху). */
function sortedMatches() {
  const rank = (m) => (m.status === 'live' ? 0 : m.status === 'finished' ? 2 : 1);
  const time = (m) => Date.parse(m.startsAt) || 0;
  return [...state.matches].sort((a, b) => rank(a) - rank(b)
    || (rank(a) === 2 ? time(b) - time(a) : time(a) - time(b)));
}

/** Карточка матча в списке. */
function matchCard(m) {
  const done = m.status === 'finished';
  const when = m.startsAt
    ? new Date(m.startsAt).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    : '';
  const badge = m.status === 'live'
    ? h('span', { class: 'badge badge--live', text: 'LIVE' })
    : done
      ? h('span', { class: 'badge badge--done', text: t('match.finished') })
      : h('span', { class: 'badge badge--soon', text: t('match.soon') });

  const card = h('button', { class: `match-card${done ? ' match-card--done' : ''}`, type: 'button', 'data-id': m.id }, [
    h('div', { class: 'match-card__meta' }, [h('span', { text: `${m.stage ?? ''} · ${m.format ?? ''}` }), badge]),
    h('div', { class: 'match-card__teams' }, [
      h('div', { text: m.team1 }),
      h('span', { class: 'match-card__vs', text: 'VS' }),
      h('div', { text: m.team2 }),
    ]),
    h('div', { class: 'match-card__when', text: m.score ? `${when} · ${m.score}` : when }),
  ]);
  card.addEventListener('click', () => selectMatch(m));
  return card;
}

/**
 * Матчи группами по турнирам. Порядок групп — по первому матчу в общей сортировке (сначала LIVE),
 * внутри группы — та же сортировка. Матчи без турнира попадают в группу «Другие матчи».
 */
function renderMatches() {
  const list = $('#match-list');
  list.innerHTML = '';
  if (!state.matches.length) {
    list.append(h('p', { class: 'muted', text: t('lobby.empty') }));
    return;
  }
  const groups = new Map();
  for (const m of sortedMatches()) {
    const name = m.tournament || t('lobby.other');
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(m);
  }
  for (const [name, matches] of groups) {
    list.append(h('section', { class: 'match-group' }, [
      h('h3', { class: 'match-group__title', text: name }),
      ...matches.map(matchCard),
    ]));
  }
  if (gsap) gsap.from(list.querySelectorAll('.match-card'), { opacity: 0, y: 16, duration: 0.4, stagger: 0.05, ease: 'power2.out' });
}

/** Кнопки карт по формату матча: Bo5 — пять карт, Bo3 — три. */
function renderMapButtons(count) {
  $('#stage-map .map-buttons').replaceChildren(...Array.from({ length: count }, (_, i) => h('button', {
    class: 'btn btn--map',
    type: 'button',
    'data-map': String(i + 1),
    'aria-pressed': 'false',
    text: `Map ${i + 1}`,
  })));
}

function selectMatch(m) {
  unlock();
  resetFromMatch();
  state.match = m;
  $('#match-head').textContent = `${m.team1} — ${m.team2}`;
  renderMapButtons(mapsInFormat(m.format));
  renderTeamFilter();
  $$('.btn--map').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  $('#manual-panel').hidden = true;
  setStatus(t('map.pick'));
  go('map');
  loadBets();
}

function resetFromMatch() {
  state.map = null;
  state.rows = [];
  state.drafts = {};
  state.allEvents = [];
  state.pool = [];
  state.event = null;
  state.oddsSource = null;
  state.amounts = [];
  state.amount = null;
  state.ticket = null;
  state.teamFilter = 'off';
  renderTeamFilter();
  $('#amount-form').reset();
  $('#wheel2-wrap').hidden = true;
  $('#amount-error').hidden = true;
  $('#amount-result').hidden = true;
  $('#btn-to-ticket').hidden = true;
}

// ---------- Шаг 2: карта и ручной ввод ----------

/** Группы маркетов: правила хранятся в браузере и общие для всех матчей и карт. */
const RULES_KEY = 'lof-group-rules';

function loadGroupRules() {
  try {
    return sanitizeRules(JSON.parse(localStorage.getItem(RULES_KEY) ?? '[]'));
  } catch {
    return [];
  }
}

function saveGroupRules() {
  try {
    localStorage.setItem(RULES_KEY, JSON.stringify(state.groupRules));
  } catch {
    // хранилище недоступно: правила останутся только до перезагрузки
  }
}

function showRulesStatus(text, isError = false) {
  const el = $('#rules-status');
  el.textContent = text;
  el.classList.toggle('status--error', isError);
  el.hidden = false;
}

function renderGroupRules() {
  // Ширина секторов зависит от правил: после любого изменения колесо перерисовываем, если оно уже собрано.
  if (wheelEvent && state.pool.length && !wheelEvent.busy) setEventSectors();
  const list = $('#rules-list');
  list.innerHTML = '';
  $('#rules-empty').hidden = state.groupRules.length > 0;
  state.groupRules.forEach((rule, i) => {
    const chance = h('input', {
      class: 'rules__chance',
      type: 'number',
      inputMode: 'numeric',
      min: 0,
      max: 100,
      step: 1,
      value: String(rule.chance),
      'aria-label': `${t('rules.chance')}: ${rule.prefix}`,
    });
    chance.addEventListener('change', () => {
      const v = Math.round(Number(chance.value));
      if (!Number.isFinite(v) || v < 0 || v > 100) {
        showRulesStatus(t('rules.bad'), true);
        chance.value = String(rule.chance);
        return;
      }
      state.groupRules = sanitizeRules(state.groupRules.map((r, j) => (j === i ? { ...r, chance: v } : r)));
      saveGroupRules();
      renderGroupRules();
      showRulesStatus(t('rules.saved'));
    });
    const del = h('button', {
      class: 'btn btn--mini',
      type: 'button',
      text: '×',
      title: t('rules.del'),
      'aria-label': `${t('rules.del')}: ${rule.prefix}`,
    });
    del.addEventListener('click', () => {
      state.groupRules = state.groupRules.filter((_, j) => j !== i);
      saveGroupRules();
      renderGroupRules();
      showRulesStatus(t('rules.saved'));
    });
    list.append(h('li', { class: 'rules__item' }, [
      h('span', { class: 'rules__prefix', text: rule.prefix }),
      chance,
      h('span', { class: 'muted', text: '%' }),
      del,
    ]));
  });
}

function addGroupRule() {
  const prefix = $('#rule-prefix').value.replace(/\s+/g, ' ').trim();
  const chance = Math.round(Number($('#rule-chance').value));
  if (!prefix || !Number.isFinite(chance) || chance < 0 || chance > 100) {
    showRulesStatus(t('rules.bad'), true);
    return;
  }
  state.groupRules = sanitizeRules([...state.groupRules, { prefix, chance }]);
  saveGroupRules();
  renderGroupRules();
  $('#rule-prefix').value = '';
  showRulesStatus(t('rules.saved'));
}

/** Чёрный список групп текущего матча и карты: группы, удалённые на билете, при импорте игнорируются. */
const blacklistKey = () => `lof-blacklist:${state.match?.id}:${state.map}`;

function loadBlacklist() {
  try {
    const list = JSON.parse(localStorage.getItem(blacklistKey()) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Сколько маркетов удалено с билетов на этом матче и карте. Сбрасывается при полной замене списка. */
const removedKey = () => `lof-removed:${state.match?.id}:${state.map}`;

function loadRemoved() {
  const n = Number(localStorage.getItem(removedKey()));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function addRemoved(count) {
  if (!state.match || !state.map || count <= 0) return;
  localStorage.setItem(removedKey(), String(loadRemoved() + count));
}

function resetRemoved() {
  if (state.match && state.map) localStorage.removeItem(removedKey());
}

function addToBlacklist(key) {
  if (!state.match || !state.map) return;
  const list = loadBlacklist();
  if (list.includes(key)) return;
  list.push(key);
  localStorage.setItem(blacklistKey(), JSON.stringify(list));
}

/** Импорт строк: добавляет правила групп и отбрасывает маркеты из групп чёрного списка. */
function importRows(rows) {
  const added = addGroupRulesFor(rows);
  const f = filterBlacklistedGroups(rows, loadBlacklist(), state.groupRules);
  return { rows: f.kept, skipped: f.skipped, added };
}

/** Заменяет все секторы колеса №1 списком прямо на экране кручения. Частичных обновлений не делаем. */
function updateWheelFromList() {
  const status = $('#event-paste-status');
  const show = (text) => {
    status.textContent = text;
    status.hidden = false;
  };
  if (wheelEvent?.busy) return show(t('wheelList.busy'));

  const { entries, bad } = parseOddsList($('#event-paste').value);
  const badNote = bad.length ? ` ${t('parse.bad', { list: bad.map((b) => `«${b}»`).join(', ') })}` : '';
  if (!entries.length) return show(`${t('wheelList.empty')}${badNote}`);

  const imp = importRows(entries.map((e) => ({ name: e.name, odds: e.odds })));
  const rows = imp.rows;
  if (!rows.length) return show(`${t('wheelList.empty')}${badNote}`);
  const built = buildManualPool(rows, { map: state.map });
  if (built.errors.length) return show(`${t('wheelList.errors', { errors: built.errors.join('; ') })}${badNote}`);

  const added = imp.added;
  const pool = pickWheelSectors(eligibleEvents(built.events), state.wheelSize, state.groupRules);
  if (pool.length < MIN_WHEEL_SECTORS) return show(t('pick.tooFew'));

  state.rows = rows;
  state.allEvents = built.events;
  resetRemoved();
  state.pool = pool;
  state.event = null;
  renderRows();
  saveDraft();
  setEventSectors();
  wheelEvent.setSpinEnabled(true);
  $('#event-result').hidden = true;
  $('#btn-to-amount').hidden = true;
  updateWheelHint();
  const addedNote = added.length ? ` ${t('rules.autoAdded', { list: added.join(', ') })}` : '';
  const skipNote = imp.skipped ? ` ${t('blacklist.skipped', { n: imp.skipped })}` : '';
  show(`${t('wheelList.done', { total: state.allEvents.length, n: state.pool.length })}${badNote}${addedNote}${skipNote}`);
}

/** Ключ сохранённого списка маркетов: отдельно для каждого матча и карты. */
const draftKey = (matchId, map) => `lof-rows:${matchId}:${map}`;

function loadStoredRows(matchId, map) {
  try {
    const rows = JSON.parse(localStorage.getItem(draftKey(matchId, map)) ?? 'null');
    // ключи строк перегенерируются в этой сессии, сохранённые не переиспользуем
    return Array.isArray(rows) ? rows.map(({ key, ...r }) => r) : null;
  } catch {
    return null;
  }
}

/** Сохраняет список текущей карты в память и в localStorage, чтобы он пережил перезагрузку. */
function saveDraft() {
  if (!state.match || !state.map) return;
  const rows = state.rows.map((r) => ({ ...r }));
  state.drafts[state.map] = rows;
  try {
    localStorage.setItem(draftKey(state.match.id, state.map), JSON.stringify(rows));
  } catch {
    // хранилище недоступно: список останется только до перезагрузки
  }
}

function selectMap(n) {
  if (!state.match) return;
  unlock();
  saveDraft();
  state.map = n;
  renderHeaderMatch();
  $$('.btn--map').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.map) === n)));

  // Список карты восстанавливается из памяти или localStorage; новая карта начинается пустой
  const draft = state.drafts[n] ?? loadStoredRows(state.match.id, n);
  state.rows = draft ? draft.map((r) => ({ ...r })) : [];

  $('#manual-map-label').textContent = String(n);
  $('#manual-panel').hidden = false;
  $('#manual-errors').hidden = true;
  setStatus(t('map.enter', { n }));
  renderRows();
  $('#manual-panel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/** Число строк с корректным коэффициентом — для счётчика. */
function countFilled() {
  return state.rows.filter((r) => parseOdds(r.odds) !== null).length;
}

function updateCount() {
  const el = $('#manual-count');
  const n = countFilled();
  const ok = n >= POOL_MIN && n <= POOL_MAX;
  el.textContent = t('manual.count', { n, min: POOL_MIN, max: POOL_MAX });
  el.classList.toggle('is-bad', !ok);
}

let rowSeq = 0;

/** У каждой строки есть ключ: по нему находится её прежнее место при анимации переноса. */
function ensureKeys(rows) {
  for (const r of rows) if (r.key == null) r.key = `r${++rowSeq}`;
}

function rowTops(list) {
  return new Map(Array.from(list.children, (li) => [li.dataset.key, li.getBoundingClientRect().top]));
}

/** Плавно переносит строки с прежних мест на новые (FLIP). */
function playReorder(list, before) {
  list.scrollTop = 0;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  for (const li of list.children) {
    const prev = before.get(li.dataset.key);
    if (prev === undefined) continue;
    const dy = prev - li.getBoundingClientRect().top;
    if (Math.abs(dy) < 1) continue;
    li.animate(
      [{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }],
      { duration: 650, easing: 'cubic-bezier(.2,.8,.2,1)' },
    );
  }
}

/** animate: строки из живой линии (src === 'live') переезжают наверх и подсвечиваются. */
function renderRows({ animate = false } = {}) {
  const list = $('#manual-rows');
  ensureKeys(state.rows);
  const before = animate ? rowTops(list) : null;
  list.innerHTML = '';
  state.rows.forEach((row, i) => {
    const nameIn = h('input', {
      class: 'manual__name',
      type: 'text',
      value: row.name,
      maxLength: 60,
      spellcheck: false,
      'aria-label': t('manual.rowLabel', { i: i + 1 }),
    });
    nameIn.addEventListener('input', () => {
      state.rows[i].name = nameIn.value;
      saveDraft();
    });

    const oddsIn = h('input', {
      class: 'manual__odds',
      type: 'text',
      inputMode: 'decimal',
      placeholder: '1.95',
      value: row.odds,
      autocomplete: 'off',
      'aria-label': t('manual.oddsLabel', { name: row.name }),
    });
    oddsIn.classList.toggle('is-demo', row.src === 'demo');
    oddsIn.addEventListener('input', () => {
      state.rows[i].odds = oddsIn.value;
      // Ручная правка демо-значения возвращает поле к обычному (зелёному) цвету.
      if (state.rows[i].src === 'demo') {
        delete state.rows[i].src;
        oddsIn.classList.remove('is-demo');
      }
      updateCount();
      saveDraft();
    });

    const del = h('button', {
      class: 'manual__del',
      type: 'button',
      text: '×',
      title: t('manual.del'),
      'aria-label': t('manual.delLabel', { i: i + 1 }),
    });
    del.addEventListener('click', () => {
      saveRowsFromDom();
      state.rows.splice(i, 1);
      renderRows();
    });

    const li = h('li', { class: 'manual__row', 'data-key': row.key }, [nameIn, oddsIn, del]);
    if (animate && row.src === 'live') li.classList.add('is-pulled');
    list.append(li);
  });
  updateCount();
  saveDraft();
  if (before) playReorder(list, before);
}

/** Перед удалением переносим введённый текст из полей в состояние. */
function saveRowsFromDom() {
  $$('#manual-rows li').forEach((li, i) => {
    if (!state.rows[i]) return;
    state.rows[i].name = li.querySelector('.manual__name').value;
    state.rows[i].odds = li.querySelector('.manual__odds').value;
  });
}

function addRow() {
  saveRowsFromDom();
  state.rows.push({ name: '', odds: '' });
  renderRows();
  const last = $('#manual-rows').lastElementChild;
  last?.querySelector('.manual__name').focus();
}

/** Список «название — коэффициент» из текстового поля в строки формы. */
function applyPasteList() {
  saveRowsFromDom();
  const status = $('#manual-paste-status');
  const { entries, bad } = parseOddsList($('#manual-paste').value);
  const badList = bad.map((b) => `«${b}»`).join(', ');
  if (!entries.length && !bad.length) {
    status.textContent = t('manual.pasteEmpty');
  } else if (!entries.length) {
    status.textContent = t('manual.pasteNone', { list: badList });
  } else {
    const imp = importRows(entries);
    const res = applyOddsList(state.rows, imp.rows);
    state.rows = res.rows;
    renderRows();
    status.textContent = t('manual.pasteDone', { updated: res.updated, added: res.added })
      + (bad.length ? ` ${t('parse.bad', { list: badList })}` : '')
      + (imp.skipped ? ` ${t('blacklist.skipped', { n: imp.skipped })}` : '');
  }
  status.hidden = false;
}

function showManualErrors(errors) {
  const el = $('#manual-errors');
  el.textContent = errors.join('\n');
  el.hidden = false;
}

function applyManual() {
  saveRowsFromDom();
  const imp = importRows(state.rows);
  if (imp.skipped) {
    state.rows = imp.rows;
    renderRows();
  }
  const { events, errors } = buildManualPool(state.rows, { map: state.map });
  if (errors.length) {
    showManualErrors(errors);
    return;
  }
  const added = imp.added;
  const pool = pickWheelSectors(eligibleEvents(events), state.wheelSize, state.groupRules);
  if (pool.length < MIN_WHEEL_SECTORS) {
    showManualErrors([t('pick.tooFew')]);
    return;
  }
  $('#manual-errors').hidden = true;
  saveDraft();
  // В колесе порядок секторов случайный (порядок в списке для колеса не важен).
  state.allEvents = events;
  state.pool = pool;
  state.event = null;
  state.oddsSource = 'manual';
  setStatus(t('manual.loaded', { pool: state.pool.length, total: events.length })
    + (added.length ? ` ${t('rules.autoAdded', { list: added.join(', ') })}` : '')
    + (imp.skipped ? ` ${t('blacklist.skipped', { n: imp.skipped })}` : ''));
  setBanner('demo', t('manual.banner'));
  enterEvent();
}

// ---------- Колесо №1: событие ----------

function ensureWheelEvent() {
  if (wheelEvent) return wheelEvent;
  wheelEvent = new Wheel($('#wheel1'), { theme: 'casino', ariaLabel: t('event.wheelAria') });
  wheelEvent.spinBtn.addEventListener('click', onSpinEvent);
  return wheelEvent;
}

function enterEvent() {
  if (!state.pool.length) return;
  go('event');
  const w = ensureWheelEvent();
  setEventSectors();
  w.setSpinEnabled(true);
  updateWheelHint();
  $('#event-result').hidden = true;
  $('#btn-to-amount').hidden = true;
}

async function onSpinEvent() {
  unlock();
  if (state.event && !wheelEvent.busy) dropEventFromWheel(state.event);
  let res;
  try {
    res = await wheelEvent.spin({ minTurns: 6, maxTurns: 9, duration: 6 });
  } catch (err) {
    toast(err.message);
    return;
  }
  state.event = state.pool[res.index];
  showEventResult(state.event);
  if (state.wheelSizePending) {
    state.wheelSizePending = false;
    if (!rebuildWheelBySize()) toast(t('pick.tooFew'));
  }
  // Экран не переключаем сами: переход только по кнопке «Далее».
  $('#btn-to-amount').hidden = false;
}

function showEventResult(ev) {
  const card = $('#event-result');
  card.innerHTML = '';
  card.append(
    h('div', { class: 'result-card__caption', text: t('event.picked') }),
    h('div', { class: 'result-card__label', text: localizeMarketName(ev.name) }),
    h('div', { class: 'result-card__detail', text: localizeMarketName(ev.detail) }),
    h('div', { class: 'result-card__value', text: fmtOdds(ev.odds) }),
    h('div', { class: 'result-card__caption', text: t('common.odds') }),
  );
  card.hidden = false;
  if (gsap) gsap.fromTo(card, { opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1, duration: 0.5, ease: 'back.out(1.6)' });
}

// ---------- Колесо №2: сумма ----------

function enterAmount() {
  go('amount');
  $('#amount-result').hidden = true;
  $('#btn-to-ticket').hidden = true;
  if (wheelAmount && state.amounts.length) wheelAmount.setSpinEnabled(true);
}

function ensureWheelAmount() {
  if (wheelAmount) return wheelAmount;
  wheelAmount = new Wheel($('#wheel2-wrap'), { theme: 'gold', ariaLabel: t('amount.wheelAria') });
  wheelAmount.spinBtn.addEventListener('click', onSpinAmount);
  return wheelAmount;
}

function onFormSubmit(e) {
  e.preventDefault();
  const errorEl = $('#amount-error');
  const min = Number($('#amount-min').value);
  const max = Number($('#amount-max').value);
  let values;
  try {
    values = buildAmountSectors(min, max, clampWheelSize($('#amount-sectors').value));
    $('#amount-sectors').value = String(values.length); // диапазон может не вместить все секторы
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.hidden = false;
    return;
  }
  errorEl.hidden = true;
  state.amounts = values;
  state.amount = null;

  const wrap = $('#wheel2-wrap');
  wrap.hidden = false;
  const w = ensureWheelAmount();
  w.setSectors(values.map((v) => fmtInt.format(v)));
  w.setSpinEnabled(true);
  $('#amount-result').hidden = true;
  $('#btn-to-ticket').hidden = true;
  if (gsap) gsap.from(wrap, { opacity: 0, scale: 0.94, duration: 0.5, ease: 'power2.out' });
}

async function onSpinAmount() {
  unlock();
  let res;
  try {
    res = await wheelAmount.spin({ minTurns: 6, maxTurns: 9, duration: 6.4 });
  } catch (err) {
    toast(err.message);
    return;
  }
  state.amount = state.amounts[res.index];
  showAmountResult(state.amount);
  celebrate();
  // Экран не переключаем сами: переход только по кнопке «Далее».
  $('#btn-to-ticket').hidden = false;
}

function showAmountResult(amount) {
  const card = $('#amount-result');
  card.innerHTML = '';
  card.append(
    h('div', { class: 'result-card__caption', text: t('amount.picked') }),
    h('div', { class: 'result-card__value', text: fmtInt.format(amount) }),
  );
  card.hidden = false;
  if (gsap) gsap.fromTo(card, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out' });
}

/** Салют и фанфары после выпадения суммы. */
function celebrate() {
  playFanfare();
  if (!confetti) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  confetti({ particleCount: 180, spread: 85, startVelocity: 48, origin: { y: 0.55 }, colors: GOLD_CONFETTI, scalar: 1.05 });
  scheduleAuto(() => {
    confetti({ particleCount: 90, angle: 60, spread: 65, origin: { x: 0, y: 0.7 }, colors: EMERALD_CONFETTI });
    confetti({ particleCount: 90, angle: 120, spread: 65, origin: { x: 1, y: 0.7 }, colors: EMERALD_CONFETTI });
  }, 260);
}

/** Добавляет правила для групп, которых ещё нет в списке (вероятность 67%). Возвращает добавленные префиксы. */
function addGroupRulesFor(events) {
  const teams = state.match ? [state.match.team1, state.match.team2] : [];
  const res = addMissingGroupRules(events, state.groupRules, teams);
  if (res.added.length) {
    state.groupRules = res.rules;
    saveGroupRules();
    renderGroupRules();
  }
  return res.added;
}

// ---------- Фильтр по команде ----------

const TEAM_SIDE = { k1: 1, k2: 2 };

/** События, которые можно ставить в колесо при текущем фильтре по команде. */
function eligibleEvents(all = state.allEvents) {
  const side = TEAM_SIDE[state.teamFilter];
  if (!side || !state.match) return all;
  const { team1, team2 } = state.match;
  return filterEventsByTeam(all, side === 1
    ? { team: team1, other: team2, side: 1 }
    : { team: team2, other: team1, side: 2 });
}

function teamNameOf(filter) {
  return (filter === 'k2' ? state.match?.team2 : state.match?.team1) ?? '';
}

function renderTeamFilter() {
  const m = state.match;
  $$('#team-filter .seg__btn').forEach((b) => {
    const on = b.dataset.filter === state.teamFilter;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-checked', String(on));
    if (b.dataset.filter !== 'off') b.title = teamNameOf(b.dataset.filter);
  });
  $('#team-filter-hint').textContent = m ? t('filter.hint', { team1: m.team1, team2: m.team2 }) : '';
}

/** Переключает фильтр «Выкл / К1 / К2» и сразу пересобирает колесо. Если маркетов не хватает, фильтр не меняется. */
function setTeamFilter(next) {
  if (next === state.teamFilter) return;
  if (wheelEvent?.busy) {
    toast(t('wheel.busy'));
    return;
  }
  const prev = state.teamFilter;
  state.teamFilter = next;
  if (state.allEvents.length && wheelEvent) {
    if (eligibleEvents().length < MIN_WHEEL_SECTORS) {
      state.teamFilter = prev;
      toast(t('filter.tooFew', { team: teamNameOf(next) }));
    } else if (!rebuildWheelBySize()) {
      state.teamFilter = prev;
      toast(t('pick.tooFew'));
    }
  }
  renderTeamFilter();
}

// ---------- Размер колеса и замена выпавшего события ----------

const WHEEL_SIZE_KEY = 'lof-wheel-size';

function clampWheelSize(v) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return WHEEL_SIZE_DEFAULT;
  return Math.min(WHEEL_SIZE_MAX, Math.max(2, n));
}

function loadWheelSize() {
  try {
    const raw = localStorage.getItem(WHEEL_SIZE_KEY);
    return raw == null ? WHEEL_SIZE_DEFAULT : clampWheelSize(raw);
  } catch {
    return WHEEL_SIZE_DEFAULT;
  }
}

/** Колесо событий: подписи и ширины секторов по вероятностям групп. Маркеты с шансом 0 с колеса убираются. */
function setEventSectors() {
  state.pool = state.pool.filter((ev) => sectorWeight(ev, state.groupRules) > 0);
  wheelEvent.setSectors(state.pool.map(sectorLabel), state.pool.map((ev) => sectorWeight(ev, state.groupRules)));
}

/** Строка под подзаголовком: матч и номер карты. Скрыта, пока матч не выбран или мы в списке матчей. */
function renderHeaderMatch() {
  const el = $('#header-match');
  const show = Boolean(state.match) && state.stage !== 'lobby';
  el.hidden = !show;
  if (!show) return;
  const mapPart = state.map ? ` · ${t('header.map', { n: state.map })}` : '';
  el.textContent = `${state.match.team1} — ${state.match.team2}${mapPart}`;
}

/** Повторное кручение: выпавший маркет со своей группой уходит с колеса; в список и чёрный список не попадает. */
function dropEventFromWheel(ev) {
  state.event = null;
  $('#event-result').hidden = true;
  const { wheel, added, removed } = replaceDrawn(state.pool, eligibleEvents(state.allEvents), ev.id, state.groupRules);
  if (!added.length && !removed) return;
  state.pool = wheel;
  setEventSectors();
  updateWheelHint();
}

function updateWheelHint() {
  const total = state.allEvents.length;
  const removed = loadRemoved();
  const eligible = eligibleEvents().length;
  $('#wheel-size-hint').textContent = total || removed
    ? t('size.hint', { total, removed, n: Math.min(state.wheelSize, eligible) })
    : '';
}

/**
 * Новое число секторов: колесо перестраивается сразу при вводе (input), а не только при потере фокуса (change).
 * Во время вращения применяем после остановки. rewrite — поправить поле к допустимому значению (только на change).
 */
function applyWheelSize(raw, { rewrite }) {
  if (raw === '' || raw == null) return;
  state.wheelSize = clampWheelSize(raw);
  if (rewrite) $('#wheel-size').value = String(state.wheelSize);
  try {
    localStorage.setItem(WHEEL_SIZE_KEY, String(state.wheelSize));
  } catch {
    // хранилище недоступно: размер просто не запомнится
  }
  updateWheelHint();
  if (!state.allEvents.length || !wheelEvent) return;
  if (wheelEvent.busy) {
    state.wheelSizePending = true;
    return;
  }
  if (!rebuildWheelBySize()) toast(t('pick.tooFew'));
}

/** Пересобирает сектора колеса №1 под текущий размер. */
function rebuildWheelBySize() {
  const pool = pickWheelSectors(eligibleEvents(state.allEvents), state.wheelSize, state.groupRules);
  if (pool.length < MIN_WHEEL_SECTORS) return false;
  state.pool = pool;
  state.event = null;
  setEventSectors();
  wheelEvent.setSpinEnabled(true);
  $('#event-result').hidden = true;
  $('#btn-to-amount').hidden = true;
  updateWheelHint();
  return true;
}

function onWheelSizeInput() {
  applyWheelSize($('#wheel-size').value, { rewrite: false });
}

function onWheelSizeChange() {
  applyWheelSize($('#wheel-size').value, { rewrite: true });
}

/** На билете выпавший маркет вместе с группой уходит с колеса, места занимают другие маркеты. */
function replaceDrawnEvent(ev) {
  if (!wheelEvent || !ev) return;
  // Выпавший маркет со всей группой удаляем из загруженного списка, чтобы они не вернулись при пересборке колеса.
  const drawnKey = groupOf(ev.name, state.groupRules);
  if (drawnKey !== null) addToBlacklist(drawnKey);
  const allBefore = state.allEvents.length;
  state.allEvents = removeGroupOf(state.allEvents, ev, state.groupRules);
  addRemoved(allBefore - state.allEvents.length);
  // Тот же список виден на экране карты и сохраняется: группу убираем и оттуда, иначе она вернётся.
  const rowsBefore = state.rows.length;
  state.rows = removeGroupOf(state.rows, ev, state.groupRules);
  if (state.rows.length !== rowsBefore) {
    saveDraft();
    renderRows();
  }
  const { wheel, added, removed } = replaceDrawn(state.pool, eligibleEvents(state.allEvents), ev.id, state.groupRules);
  updateWheelHint();
  if (!added.length && !removed) return;
  state.pool = wheel;
  setEventSectors();
}

function goTicket() {
  if (!state.event || state.amount == null) return;
  go('ticket');
  const ev = state.event;
  const amount = state.amount;
  replaceDrawnEvent(ev);
  const serial = randomUint32().toString(16).toUpperCase().padStart(8, '0');
  state.ticket = { ev, amount, serial, match: state.match, map: state.map };
  renderTicket();
  recordBet(ev, amount);

  // Перезапуск анимации билета
  const ticket = $('#ticket');
  ticket.style.animation = 'none';
  void ticket.offsetWidth;
  ticket.style.animation = '';
}

/** Заполняет купон по state.ticket (вызывается и при смене языка). */
function renderTicket() {
  const tk = state.ticket;
  if (!tk) return;
  const { ev, amount, serial, match, map } = tk;
  $('#ticket-serial').textContent = `№ ${serial.slice(0, 4)}-${serial.slice(4)}`;
  $('#t-match').textContent = `${match.team1} — ${match.team2} · ${t('common.map', { n: map })}`;
  $('#t-event').textContent = localizeMarketName(ev.detail);
  $('#t-odds').textContent = fmtOdds(ev.odds);
  $('#t-source').textContent = t('ticket.manual');
  $('#t-amount').textContent = fmtInt.format(amount);
  $('#t-win').textContent = fmtMoney.format(potentialWin(amount, ev.odds));
}

// ---------- Кнопки купона ----------

function rerollAmount() {
  go('amount');
  $('#amount-result').hidden = true;
  $('#btn-to-ticket').hidden = true;
  state.amount = null;
  wheelAmount.setSpinEnabled(true);
}

function rerollEvent() {
  // Перекрутка событий: секторы тоже перемешиваются заново.
  state.pool = shuffle(state.pool);
  state.event = null;
  go('event');
  setEventSectors();
  $('#event-result').hidden = true;
  $('#btn-to-amount').hidden = true;
  wheelEvent.setSpinEnabled(true);
}

/** Записывает оформленную ставку в историю на сервере. */
async function recordBet(ev, amount) {
  try {
    await apiSend('POST', '/api/bets', {
      matchId: state.match.id,
      team1: state.match.team1,
      team2: state.match.team2,
      map: state.map,
      event: ev.detail,
      odds: ev.odds,
      amount,
    });
    toast(t('bets.recorded'));
    loadBets();
    notifyBetsChanged();
  } catch (err) {
    toast(t('bets.notRecorded', { message: err.message }));
  }
}

/** Сообщает расширению (через виджет этой вкладки), что история изменилась на сервере. */
function notifyBetsChanged() {
  window.dispatchEvent(new Event('lof:bets-changed'));
}

async function loadBets() {
  const list = $('#bets-list');
  try {
    const { bets } = await api('/api/bets');
    renderBets(bets);
    renderMatchStats(bets);
  } catch (err) {
    list.innerHTML = '';
    list.append(h('li', { class: 'muted', text: t('bets.loadErr', { message: err.message }) }));
  }
}

/** Баланс по отмеченным ставкам: зашедшие дают выигрыш минус сумма, незашедшие — минус сумма. */
function betBalance(bets) {
  return bets.reduce((sum, b) => {
    if (b.status === 'won') return sum + (b.win - b.amount);
    if (b.status === 'lost') return sum - b.amount;
    return sum;
  }, 0);
}

/** Сводка по набору ставок: количество, сумма, выигрыш, итоги и баланс. Одинакова для истории и матча. */
function betsSummaryText(bets) {
  const count = (s) => bets.filter((b) => (b.status ?? 'pending') === s).length;
  const staked = bets.reduce((s, b) => s + b.amount, 0);
  const possible = bets.reduce((s, b) => s + b.win, 0);
  const balance = betBalance(bets);
  const sign = balance > 0 ? '+' : '';
  return t('bets.summary', {
    n: bets.length,
    staked: fmtInt.format(staked),
    possible: fmtMoney.format(possible),
    won: count('won'),
    lost: count('lost'),
    pending: count('pending'),
    balance: `${sign}${fmtMoney.format(balance)}`,
  });
}


/** Статистика по выбранному матчу под заголовком матча. */
function renderMatchStats(bets) {
  const el = $('#match-stats');
  if (!state.match) {
    el.hidden = true;
    return;
  }
  const mine = bets.filter((b) => b.matchId === state.match.id);
  el.hidden = false;
  el.textContent = mine.length ? `${t('match.statsTitle')} ${betsSummaryText(mine)}` : t('match.noBets');
}

function renderBets(bets) {
  const list = $('#bets-list');
  list.innerHTML = '';
  if (!bets.length) {
    $('#bets-summary').textContent = t('bets.empty');
    return;
  }
  $('#bets-summary').textContent = betsSummaryText(bets);

  for (const b of bets) {
    const status = b.status ?? 'pending';
    const mark = (value, text, cls) => h('button', {
      class: `btn btn--mini ${cls}${status === value ? ' is-on' : ''}`,
      type: 'button',
      text,
      'aria-pressed': String(status === value),
      onclick: () => setBetStatusOnServer(b.id, status === value ? 'pending' : value),
    });
    list.append(h('li', { class: `history__item history__item--${status}` }, [
      h('span', { class: 'history__when', text: formatWhen(b.placedAt) }),
      h('span', { class: 'history__what', title: `${b.team1} — ${b.team2} · ${t('common.map', { n: b.map })} · ${localizeMarketName(b.event)}`, text: `${shortTeamName(b.team1)} — ${shortTeamName(b.team2)} · ${t('common.map', { n: b.map })} · ${shortenTeamsInText(localizeMarketName(b.event), [b.team1, b.team2])}` }),
      h('span', { class: 'history__num', text: `${fmtOdds(b.odds)} × ${fmtInt.format(b.amount)} = ${fmtMoney.format(b.win)}` }),
      h('span', { class: 'history__actions' }, [
        mark('won', t('bets.btnWon'), 'btn--win'),
        mark('lost', t('bets.btnLost'), 'btn--lose'),
        h('span', { class: 'history__status', text: t(`bets.status.${status}`) }),
        h('button', {
          class: 'history__del',
          type: 'button',
          text: '✕',
          title: t('bets.delete'),
          'aria-label': t('bets.delete'),
          onclick: () => deleteBetOnServer(b.id),
        }),
      ]),
    ]));
  }
}

async function setBetStatusOnServer(id, status) {
  try {
    await apiSend('PATCH', `/api/bets/${encodeURIComponent(id)}`, { status });
    loadBets();
    notifyBetsChanged();
  } catch (err) {
    toast(t('bets.statusErr', { message: err.message }));
  }
}

async function deleteBetOnServer(id) {
  if (!window.confirm(t('bets.deleteConfirm'))) return;
  try {
    await apiSend('DELETE', `/api/bets/${encodeURIComponent(id)}`);
    loadBets();
    notifyBetsChanged();
  } catch (err) {
    toast(t('bets.deleteErr', { message: err.message }));
  }
}

async function clearHistory() {
  if (!window.confirm(t('bets.clearConfirm'))) return;
  try {
    await apiSend('DELETE', '/api/bets');
    loadBets();
    notifyBetsChanged();
  } catch (err) {
    toast(err.message);
  }
}

function newMatch() {
  resetFromMatch();
  state.match = null;
  setBanner('demo', '');
  loadMatches();
  go('lobby');
}

// ---------- Звук и язык ----------

const SOUND_KEY = 'lof-sound';

function syncSound() {
  const btn = $('#sound-toggle');
  btn.textContent = isMuted() ? t('sound.off') : t('sound.on');
  btn.setAttribute('aria-pressed', String(isMuted()));
}

/** Перевод всего интерфейса на текущий язык без перезагрузки: статика, списки и тексты, которые строятся кодом. */
function relocalize() {
  applyI18n();
  renderStepper();
  renderHeaderMatch();
  renderGroupRules();
  $('#manual-hint').textContent = t('manual.hint', { min: POOL_MIN, max: POOL_MAX });
  if (state.map) renderRows();
  else updateCount();
  updateWheelHint();
  renderTeamFilter();
  if (state.event) showEventResult(state.event);
  if (state.amount != null) showAmountResult(state.amount);
  if (state.ticket) renderTicket();
  if (state.pool.length && wheelEvent && !wheelEvent.busy) setEventSectors();
  if (wheelEvent) wheelEvent.spinBtn.setAttribute('aria-label', t('wheel.spinAria'));
  if (wheelAmount) wheelAmount.spinBtn.setAttribute('aria-label', t('wheel.spinAria'));
  syncSound();
  loadMatches();
  loadBets();
}

function bindLanguage() {
  $('#lang-toggle').addEventListener('click', () => {
    setLang(getLang() === 'ru' ? 'tt' : 'ru');
    relocalize();
  });
}

// ---------- Привязка событий ----------

function bindUi() {
  $('#btn-back-lobby').addEventListener('click', () => go('lobby'));
  $('#btn-refresh-matches').addEventListener('click', () => loadMatches({ refresh: true }));
  $('#bets-clear').addEventListener('click', clearHistory);
  // Изменения, сделанные в расширении (в других вкладках), приходят сюда через событие страницы.
  window.addEventListener('lof:bets-sync', () => loadBets());
  $('#home-link').addEventListener('click', (e) => {
    e.preventDefault();
    newMatch();
  });
  // Кнопки карт создаются при выборе матча, поэтому слушатель стоит на контейнере.
  $('#stage-map .map-buttons').addEventListener('click', (e) => {
    const b = e.target.closest('.btn--map');
    if (b) selectMap(Number(b.dataset.map));
  });

  $('#manual-add').addEventListener('click', addRow);
  $('#manual-paste-apply').addEventListener('click', applyPasteList);
  $('#rule-add').addEventListener('click', addGroupRule);
  $('#event-paste-apply').addEventListener('click', updateWheelFromList);
  $$('#team-filter .seg__btn').forEach((b) => b.addEventListener('click', () => setTeamFilter(b.dataset.filter)));
  $('#wheel-size').addEventListener('input', onWheelSizeInput);
  $('#wheel-size').addEventListener('change', onWheelSizeChange);
  $('#manual-apply').addEventListener('click', applyManual);

  $('#btn-to-amount').addEventListener('click', () => {
    clearAutoTimers();
    enterAmount();
  });
  $('#amount-form').addEventListener('submit', onFormSubmit);
  $('#btn-to-ticket').addEventListener('click', () => {
    clearAutoTimers();
    goTicket();
  });

  $('#btn-reroll-amount').addEventListener('click', rerollAmount);
  $('#btn-reroll-event').addEventListener('click', rerollEvent);
  $('#btn-new-match').addEventListener('click', newMatch);

  // Звук выключен по умолчанию; выбор пользователя запоминаем
  const storedOn = (() => { try { return localStorage.getItem(SOUND_KEY) === 'on'; } catch { return false; } })();
  setMuted(!storedOn);

  $('#sound-toggle').addEventListener('click', () => {
    unlock();
    setMuted(!isMuted());
    try {
      localStorage.setItem(SOUND_KEY, isMuted() ? 'off' : 'on');
    } catch {
      // хранилище недоступно: выбор не запомнится
    }
    syncSound();
  });
  syncSound();
  bindLanguage();
}

function init() {
  applyI18n();
  if (!gsap || !confetti) {
    setBanner('error', t('banner.cdn'));
  }
  bindUi();
  renderStepper();
  state.wheelSize = loadWheelSize();
  $('#wheel-size').value = String(state.wheelSize);
  state.groupRules = loadGroupRules();
  renderGroupRules();
  renderTeamFilter();
  $('#manual-hint').textContent = t('manual.hint', { min: POOL_MIN, max: POOL_MAX });
  loadMatches();
  loadBets();
}

init();
