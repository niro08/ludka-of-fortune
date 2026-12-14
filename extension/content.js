// Виджет «История ставок» на каждой странице. Стили в shadow DOM, чтобы не конфликтовать со страницей.
// Данные и смена статусов идут через фоновый скрипт. Размер панели сохраняется в chrome.storage.local.
(() => {
  const VERSION = '1.3.0';
  const BASE_W = 380; // базовая ширина панели в px; масштаб считается от неё
  const MIN_W = 260;
  const MIN_H = 200;

  if (window.top !== window) return;
  // Если виджет уже есть этой версии, второй не вставляем. Старую версию (после обновления расширения) заменяем.
  const old = document.getElementById('lof-bets-widget');
  if (old) {
    if (old.dataset.ver === VERSION) return;
    old.remove();
  }

  const CSS = `
    .toggle {
      font: 600 13px/1 system-ui, sans-serif; padding: 9px 14px; border-radius: 999px;
      border: 1px solid #d4a13a; background: #140b06; color: #f3d27a; cursor: pointer;
      box-shadow: 0 4px 16px rgba(0, 0, 0, .45);
    }
    .panel {
      position: absolute; right: 0; bottom: 46px; width: ${BASE_W}px; max-height: 70vh;
      display: flex; flex-direction: column; background: #0d0907; color: #f5ecd7;
      border: 1px solid #d4a13a; border-radius: 14px; box-shadow: 0 12px 40px rgba(0, 0, 0, .6);
      font: 13px/1.35 system-ui, sans-serif;
    }
    .panel[hidden] { display: none; }
    .grip {
      position: absolute; left: 0; top: 0; width: 18px; height: 18px; cursor: nwse-resize;
      border-top-left-radius: 14px;
      background: linear-gradient(135deg, #d4a13a 0 2px, transparent 2px 4px, #d4a13a 4px 6px, transparent 6px);
      opacity: .7; touch-action: none;
    }
    .grip:hover { opacity: 1; }
    .head { display: flex; align-items: center; gap: 8px; padding: 10px 12px 10px 20px; border-bottom: 1px solid rgba(212, 161, 58, .3); }
    .sum { flex: 1; min-width: 0; color: #c9b58a; font-size: 12px; }
    .small {
      font: inherit; font-size: 12px; padding: 4px 9px; border-radius: 999px; cursor: pointer;
      border: 1px solid #d4a13a; background: transparent; color: #f3d27a;
    }
    .note { padding: 6px 12px; font-size: 12px; color: #ff9aa8; border-bottom: 1px solid rgba(212, 161, 58, .2); }
    .note[hidden] { display: none; }
    .list { flex: 1; min-height: 0; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 6px; }
    .row {
      display: grid; grid-template-columns: 1fr auto; gap: 4px 10px; padding: 7px 9px;
      border-radius: 8px; background: #16100b; box-shadow: inset 3px 0 0 transparent;
    }
    .row.won { box-shadow: inset 3px 0 0 #3ddc84; }
    .row.lost { box-shadow: inset 3px 0 0 #ff4d6d; }
    .what {
      color: #f3d27a; min-width: 0; overflow: hidden; overflow-wrap: anywhere;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; font-size: 12px;
    }
    .num { color: #3ddc84; white-space: nowrap; font-variant-numeric: tabular-nums; font-size: 12px; justify-self: end; }
    .foot { grid-column: 1 / -1; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .when { color: #7fd3ff; font-size: 11px; font-variant-numeric: tabular-nums; justify-self: end; }
    .sub {
      color: #c9b58a; min-width: 0; overflow: hidden; overflow-wrap: anywhere; font-size: 11px;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
    }
    .mini.del { border: 1px solid #6b5a3c; color: #c9b58a; margin-left: auto; }
    .mini.del:hover { border-color: #ff4d6d; color: #ff8fa1; }
    .mini {
      font: inherit; font-size: 11px; padding: 3px 9px; border-radius: 999px; cursor: pointer; background: transparent;
    }
    .mini.win { border: 1px solid #3ddc84; color: #3ddc84; }
    .mini.lose { border: 1px solid #ff4d6d; color: #ff8fa1; }
    .mini.win.is-on { background: #3ddc84; color: #0d0907; }
    .mini.lose.is-on { background: #ff4d6d; color: #0d0907; }
    .mini:disabled { opacity: .5; cursor: wait; }
    .empty, .err { padding: 14px; color: #c9b58a; }
    .err { color: #ff9aa8; }
  `;

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

  const host = el('div');
  host.id = 'lof-bets-widget';
  host.dataset.ver = VERSION;
  host.style.cssText = 'all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483646;';
  const root = host.attachShadow({ mode: 'open' });

  const style = el('style');
  style.textContent = CSS;
  const toggle = el('button', 'toggle', 'История ставок');
  toggle.type = 'button';
  const panel = el('section', 'panel');
  panel.hidden = true;
  const grip = el('div', 'grip');
  grip.title = 'Потяните, чтобы изменить размер. Двойной клик — сбросить';
  const head = el('div', 'head');
  const sum = el('div', 'sum', '');
  const refresh = el('button', 'small', 'Обновить');
  refresh.type = 'button';
  const close = el('button', 'small', '×');
  close.type = 'button';
  const note = el('div', 'note');
  note.hidden = true;
  const list = el('div', 'list');
  head.append(sum, refresh, close);
  panel.append(grip, head, note, list);
  root.append(style, toggle, panel);
  document.documentElement.append(host);

  const fmtMoney = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
  const fmtWhen = (iso) => new Date(iso).toLocaleString('ru-RU', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });

  let current = [];
  let size = null; // { w, h } в px или null (размер по умолчанию)
  let timer = null;

  // ---------- Размер ----------

  const applySize = (s) => {
    if (!s) {
      panel.style.width = '';
      panel.style.zoom = '';
      panel.style.height = '';
      return;
    }
    const zoom = s.w / BASE_W;
    panel.style.width = `${BASE_W}px`;
    panel.style.zoom = String(zoom);
    panel.style.height = `${s.h / zoom}px`;
  };

  let drag = null;
  grip.addEventListener('pointerdown', (e) => {
    const r = panel.getBoundingClientRect();
    drag = { x: e.clientX, y: e.clientY, w: r.width, h: r.height };
    try { grip.setPointerCapture(e.pointerId); } catch (err) { /* указатель не захвачен: тянуть всё равно можно */ }
    e.preventDefault();
  });
  grip.addEventListener('pointermove', (e) => {
    if (!drag) return;
    // Панель привязана к правому нижнему углу, поэтому тянем левый верхний угол: вверх и влево увеличивает.
    const w = clamp(drag.w + (drag.x - e.clientX), MIN_W, Math.min(900, window.innerWidth - 32));
    const h = clamp(drag.h + (drag.y - e.clientY), MIN_H, window.innerHeight - 90);
    size = { w: Math.round(w), h: Math.round(h) };
    applySize(size);
  });
  const endDrag = () => {
    if (!drag) return;
    drag = null;
    if (size) chrome.storage.local.set({ size });
  };
  grip.addEventListener('pointerup', endDrag);
  grip.addEventListener('pointercancel', endDrag);
  grip.addEventListener('dblclick', () => {
    size = null;
    applySize(null);
    chrome.storage.local.remove('size');
  });

  // ---------- Данные ----------

  const showNote = (text) => {
    note.textContent = text;
    note.hidden = false;
    clearTimeout(showNote.t);
    showNote.t = setTimeout(() => { note.hidden = true; }, 4000);
  };

  const render = (bets) => {
    const won = bets.filter((b) => b.status === 'won');
    const lost = bets.filter((b) => b.status === 'lost');
    const pending = bets.filter((b) => (b.status ?? 'pending') === 'pending');
    const staked = bets.reduce((s, b) => s + Number(b.amount || 0), 0);
    const balance = won.reduce((s, b) => s + (b.win - b.amount), 0) - lost.reduce((s, b) => s + b.amount, 0);
    sum.textContent = `${bets.length} шт. · сумма ${fmtMoney.format(staked)} · баланс `
      + `${balance > 0 ? '+' : ''}${fmtMoney.format(balance)} · зашло ${won.length} · не зашло ${lost.length} · ожидает ${pending.length}`;
    if (!bets.length) {
      list.replaceChildren(el('div', 'empty', 'Ставок пока нет.'));
      return;
    }
    list.replaceChildren(...bets.slice(0, 50).map(row));
  };

  const showError = (text) => {
    sum.textContent = 'Сервер недоступен';
    list.replaceChildren(el('div', 'err', text));
  };

  const load = async () => {
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: 'bets' });
    } catch (e) {
      res = { ok: false, error: 'Нет связи с расширением' };
    }
    if (res?.ok) {
      current = res.bets;
      render(current);
    } else {
      showError(res?.error || 'Нет ответа');
    }
  };

  // Повторный клик по активной кнопке возвращает ставку в «ожидает», как в самом колесе.
  const changeStatus = async (b, value, btns) => {
    const next = (b.status ?? 'pending') === value ? 'pending' : value;
    btns.forEach((x) => { x.disabled = true; });
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: 'setStatus', id: b.id, status: next });
    } catch (e) {
      res = { ok: false, error: 'Нет связи с расширением' };
    }
    if (res?.ok) {
      b.status = next;
      render(current);
    } else {
      showNote(res?.error || 'Не удалось сохранить статус');
      btns.forEach((x) => { x.disabled = false; });
    }
  };

  // Удаление ставки: через фон (он же ходит на сервер). После подтверждения ставка пропадает из списка.
  const removeBet = async (b, btns) => {
    if (!confirm(`Удалить ставку «${b.team1} — ${b.team2}», карта ${b.map}?`)) return;
    btns.forEach((x) => { x.disabled = true; });
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: 'deleteBet', id: b.id });
    } catch (e) {
      res = { ok: false, error: 'Нет связи с расширением' };
    }
    if (res?.ok) {
      current = current.filter((x) => x.id !== b.id);
      render(current);
    } else {
      showNote(res?.error || 'Не удалось удалить ставку');
      btns.forEach((x) => { x.disabled = false; });
    }
  };

  const row = (b) => {
    const status = b.status ?? 'pending';
    const r = el('div', `row ${status}`);
    r.title = `${b.team1} — ${b.team2} · карта ${b.map}`;
    const won = el('button', 'mini win', 'Зашла');
    const lost = el('button', 'mini lose', 'Не зашла');
    const del = el('button', 'mini del', 'Удалить');
    won.type = 'button';
    lost.type = 'button';
    del.type = 'button';
    del.title = 'Удалить ставку';
    won.setAttribute('aria-pressed', String(status === 'won'));
    lost.setAttribute('aria-pressed', String(status === 'lost'));
    if (status === 'won') won.classList.add('is-on');
    if (status === 'lost') lost.classList.add('is-on');
    const btns = [won, lost];
    won.addEventListener('click', () => changeStatus(b, 'won', btns));
    lost.addEventListener('click', () => changeStatus(b, 'lost', btns));
    del.addEventListener('click', () => removeBet(b, [won, lost, del]));
    // Сетка 2 колонки: матч | сумма вероятного выигрыша, под ними событие | дата и время, ниже кнопки.
    r.append(
      el('div', 'what', `${b.team1} — ${b.team2}`),
      el('div', 'num', `${Number(b.odds).toFixed(2)} × ${fmtMoney.format(b.amount)} = ${fmtMoney.format(b.win)}`),
      el('div', 'sub', `Карта ${b.map} · ${b.event}`),
      el('div', 'when', fmtWhen(b.placedAt)),
      el('div', 'foot', ''),
    );
    r.lastChild.append(won, lost, del);
    return r;
  };

  // ---------- Открытие и видимость ----------

  const setOpen = (open) => {
    panel.hidden = !open;
    clearInterval(timer);
    timer = null;
    if (open) {
      load();
      timer = setInterval(load, 15000);
    }
  };

  toggle.addEventListener('click', () => setOpen(panel.hidden));
  close.addEventListener('click', () => setOpen(false));
  refresh.addEventListener('click', load);

  const applyVisible = (visible) => {
    host.style.display = visible === false ? 'none' : '';
    if (visible === false) setOpen(false);
  };

  // Мост: события страницы (приложение колеса) → фон; рассылка фона → события страницы.
  window.addEventListener('lof:bets-changed', () => {
    try {
      chrome.runtime.sendMessage({ type: 'bets-changed' }).catch(() => {});
    } catch (e) {
      // контекст расширения уже недоступен (расширение обновлено): ничего не делаем
    }
  });
  window.addEventListener('lof:bets-sync', () => {
    if (!panel.hidden) load();
  });
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== 'bets-sync') return false;
    window.dispatchEvent(new Event('lof:bets-sync'));
    if (!panel.hidden) load();
    return false;
  });

  chrome.storage.local.get(['visible', 'size']).then(({ visible, size: saved }) => {
    size = saved ?? null;
    applySize(size);
    applyVisible(visible);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if ('visible' in changes) applyVisible(changes.visible.newValue);
  });
})();
