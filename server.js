// Локальный сервер без зависимостей: статика из public/ и JSON API.
// Запуск: node server.js  →  http://127.0.0.1:3000
// Переменные окружения (все необязательны):
//   PORT, HOST
//   PANDASCORE_TOKEN          — токен PandaScore (бесплатный тариф): матчи DreamLeague Season 30
//   ODDS_UPSTREAM_MATCHES_URL — внешний JSON со списком матчей (используется, если токена нет)
//   ODDS_UPSTREAM_ODDS_URL    — шаблон с {match} и {map}, например https://example.com/odds/{match}/{map}.json

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getMatches, getMapOdds } from './server/odds-service.js';
import { getPolymarketMapOdds } from './server/polymarket.js';
import { MAX_MAPS } from './public/js/core/markets.js';
import { addBet, clearBets, deleteBet, listBets, setBetStatus } from './server/bets.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // Разрешаем только собственный origin и CDN, на которые ссылается index.html
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; " +
    "style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; " +
    "media-src 'self' data:; object-src 'none'; base-uri 'self'",
};

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': MIME['.json'],
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
  });
  res.end(payload);
}

async function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.normalize(path.join(PUBLIC_DIR, decodeURIComponent(rel)));
  // Защита от выхода за пределы public/
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, SECURITY_HEADERS).end('Forbidden');
    return;
  }
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error('not a file');
    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
      ...SECURITY_HEADERS,
    });
    if (req.method === 'HEAD') res.end();
    else res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': MIME['.txt'], ...SECURITY_HEADERS }).end('Not found');
  }
}

/** Тело запроса как JSON, не больше limit байт. */
function readJsonBody(req, limit = 10_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('Слишком большой запрос'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('Некорректный JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

async function handleBets(req, res, url) {
  try {
    const statusRoute = url.pathname.match(/^\/api\/bets\/([\w-]{1,64})$/);
    if (req.method === 'PATCH' && statusRoute) {
      const body = await readJsonBody(req);
      const bet = await setBetStatus(statusRoute[1], body?.status);
      if (bet?.error) return sendJson(res, 400, { error: bet.error });
      if (!bet) return sendJson(res, 404, { error: 'Ставка не найдена' });
      return sendJson(res, 200, { bet });
    }
    if (req.method === 'DELETE' && statusRoute) {
      if (!(await deleteBet(statusRoute[1]))) return sendJson(res, 404, { error: 'Ставка не найдена' });
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'GET') return sendJson(res, 200, { bets: await listBets() });
    if (req.method === 'POST') {
      const result = await addBet(await readJsonBody(req));
      if (result.error) return sendJson(res, 400, { error: result.error });
      return sendJson(res, 201, { bet: result.bet });
    }
    if (req.method === 'DELETE') {
      await clearBets();
      return sendJson(res, 200, { bets: [] });
    }
    return sendJson(res, 405, { error: 'Метод не поддерживается' });
  } catch (err) {
    if (err.status) return sendJson(res, err.status, { error: err.message });
    throw err;
  }
}

async function handleApi(req, res, url) {
  if (url.pathname === '/api/bets' || url.pathname.startsWith('/api/bets/')) return handleBets(req, res, url);
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Только GET' });

  if (url.pathname === '/api/matches') {
    const data = await getMatches({
      forceMock: url.searchParams.get('mode') === 'mock',
      refresh: url.searchParams.get('refresh') === '1',
    });
    return sendJson(res, 200, { tournament: 'DreamLeague Season 30', ...data });
  }

  if (url.pathname === '/api/odds') {
    const match = url.searchParams.get('match') || '';
    const map = Number(url.searchParams.get('map'));
    const mode = url.searchParams.get('mode') === 'mock' ? 'mock' : 'auto';

    if (!/^[\w-]{1,64}$/.test(match)) return sendJson(res, 400, { error: 'Некорректный match' });
    if (!Number.isInteger(map) || map < 1 || map > MAX_MAPS) return sendJson(res, 400, { error: `map должен быть от 1 до ${MAX_MAPS}` });

    const result = await getMapOdds(match, map, { mode });
    if (result.error) return sendJson(res, result.status || 404, { error: result.error });
    return sendJson(res, 200, { match, map, ...result });
  }

  if (url.pathname === '/api/polymarket') {
    const match = url.searchParams.get('match') || '';
    const map = Number(url.searchParams.get('map'));
    if (!/^[\w-]{1,64}$/.test(match)) return sendJson(res, 400, { error: 'Некорректный match' });
    if (!Number.isInteger(map) || map < 1 || map > MAX_MAPS) return sendJson(res, 400, { error: `map должен быть от 1 до ${MAX_MAPS}` });

    const { matches } = await getMatches();
    const m = matches.find((x) => x.id === match);
    if (!m) return sendJson(res, 404, { error: 'Матч не найден' });

    const result = await getPolymarketMapOdds(m, map);
    return sendJson(res, 200, { match, ...result });
  }

  return sendJson(res, 404, { error: 'Нет такого маршрута' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, SECURITY_HEADERS).end('Method not allowed');
        return;
      }
      await serveStatic(req, res, url.pathname);
    }
  } catch (err) {
    console.error('[server]', err);
    if (!res.headersSent) sendJson(res, 500, { error: 'Внутренняя ошибка сервера' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Колесо Фортуны запущено: http://${HOST}:${PORT}`);
});
