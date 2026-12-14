// Фоновый скрипт: читает и меняет ставки на локальном сервере, вставляет виджет во вкладки,
// переключает его по клику на иконку. Запросы идут отсюда, поэтому CORS не мешает (права в manifest.json).

// Адреса, которые пробуются по очереди: первый ответивший сервер и используется.
const BASES = ['http://127.0.0.1:3000', 'http://127.0.0.1:3001'];

async function request(path, init = {}) {
  let lastError = 'Сервер не запущен';
  for (const base of BASES) {
    let res;
    try {
      res = await fetch(`${base}${path}`, { cache: 'no-store', ...init });
    } catch (e) {
      lastError = `Нет ответа с ${base.replace('http://', '')}`;
      continue;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error || `Сервер ответил HTTP ${res.status}` };
    return { ok: true, data, base };
  }
  return { ok: false, error: lastError };
}

async function loadBets() {
  const r = await request('/api/bets');
  if (!r.ok) return r;
  return { ok: true, bets: Array.isArray(r.data.bets) ? r.data.bets : [], base: r.base };
}

async function setStatus(id, status) {
  const r = await request(`/api/bets/${encodeURIComponent(String(id))}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  if (!r.ok) return r;
  return { ok: true, bet: r.data.bet };
}

async function deleteBet(id) {
  const r = await request(`/api/bets/${encodeURIComponent(String(id))}`, { method: 'DELETE' });
  if (!r.ok) return r;
  return { ok: true };
}

/** Вставляет виджет во вкладку. Повторная вставка безопасна: виджет сам проверяет, есть ли он уже. */
async function injectInto(tabId) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  } catch (e) {
    // Служебные страницы браузера и магазин расширений не принимают скрипты. Это нормально.
  }
}

/** Сообщает всем вкладкам, что история изменилась. Вкладки без виджета просто не отвечают. */
async function broadcastBetsChanged() {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id == null) continue;
    chrome.tabs.sendMessage(tab.id, { type: 'bets-sync' }).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'bets-changed') {
    broadcastBetsChanged();
    return false;
  }
  if (msg?.type === 'bets') {
    loadBets().then(sendResponse);
    return true; // ответ придёт асинхронно
  }
  if (msg?.type === 'deleteBet') {
    deleteBet(msg.id).then((r) => {
      if (r.ok) broadcastBetsChanged();
      sendResponse(r);
    });
    return true;
  }
  if (msg?.type === 'setStatus') {
    setStatus(msg.id, msg.status).then((r) => {
      if (r.ok) broadcastBetsChanged();
      sendResponse(r);
    });
    return true;
  }
  return false;
});

// Вкладки, открытые до установки или обновления расширения, не получают content-скрипт сами.
chrome.runtime.onInstalled.addListener(async () => {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) if (tab.id != null) await injectInto(tab.id);
});

chrome.action.onClicked.addListener(async (tab) => {
  const { visible = true } = await chrome.storage.local.get('visible');
  await chrome.storage.local.set({ visible: !visible });
  if (tab?.id != null) await injectInto(tab.id);
});
