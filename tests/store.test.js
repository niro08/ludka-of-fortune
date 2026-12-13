import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readJson, writeJsonFile, serialize } from '../server/store.js';
import { normalizeBet, addBet, listBets, clearBets, setBetStatus, deleteBet } from '../server/bets.js';
import { isFresh } from '../server/odds-service.js';

async function tmpFile(name) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'lof-test-'));
  return path.join(dir, name);
}

test('readJson: нет файла → fallback; повреждённый файл → fallback', async () => {
  const file = await tmpFile('a.json');
  assert.deepEqual(await readJson(file, []), []);
  await writeFile(file, '{не json', 'utf8');
  assert.deepEqual(await readJson(file, ['x']), ['x']);
});

test('writeJsonFile: запись и чтение без остатков временного файла', async () => {
  const file = await tmpFile('b.json');
  await writeJsonFile(file, { a: 1, list: [1, 2] });
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { a: 1, list: [1, 2] });
  assert.deepEqual(await readJson(file, null), { a: 1, list: [1, 2] });
});

test('serialize: операции над одним файлом идут по очереди', async () => {
  const file = await tmpFile('c.json');
  const order = [];
  await Promise.all([
    serialize(file, async () => { await new Promise((r) => setTimeout(r, 20)); order.push(1); }),
    serialize(file, async () => { order.push(2); }),
  ]);
  assert.deepEqual(order, [1, 2]);
});

test('isFresh: в пределах срока свежо, старше или в будущем — нет', () => {
  const now = Date.parse('2026-12-12T12:00:00Z');
  assert.equal(isFresh('2026-12-12T11:50:00Z', 15 * 60_000, now), true);
  assert.equal(isFresh('2026-12-12T11:00:00Z', 15 * 60_000, now), false);
  assert.equal(isFresh('2026-12-12T13:00:00Z', 15 * 60_000, now), false);
  assert.equal(isFresh('не дата', 15 * 60_000, now), false);
});

test('normalizeBet: выигрыш считается на сервере, мусор отклоняется', () => {
  const ok = normalizeBet({ team1: 'A', team2: 'B', map: 2, event: 'П1 (Карта 2)', odds: '1,95', amount: 2750, matchId: 'ps-1' });
  assert.equal(ok.bet.odds, 1.95);
  assert.equal(ok.bet.win, 5362.5);
  assert.equal(ok.bet.matchId, 'ps-1');
  assert.ok(ok.bet.id.length > 10);

  assert.match(normalizeBet({ team1: 'A', team2: 'B', map: 6, event: 'x', odds: 2, amount: 100 }).error, /map/);
  assert.equal(normalizeBet({ team1: 'A', team2: 'B', map: 5, event: 'x', odds: 2, amount: 100 }).error, undefined);
  assert.match(normalizeBet({ team1: 'A', team2: 'B', map: 1, event: 'x', odds: 0.5, amount: 100 }).error, /коэффициент/);
  assert.match(normalizeBet({ team1: 'A', team2: 'B', map: 1, event: 'x', odds: 2, amount: -5 }).error, /сумма/);
  assert.match(normalizeBet({ team1: '', team2: 'B', map: 1, event: 'x', odds: 2, amount: 5 }).error, /команды/);
});

test('addBet / listBets / clearBets: новые сверху, очистка', async () => {
  const file = await tmpFile('bets.json');
  const base = { team1: 'A', team2: 'B', map: 1, event: 'Убийства ТБ 49.5', odds: 2, amount: 100 };
  await addBet(base, file);
  await addBet({ ...base, amount: 300 }, file);
  const list = await listBets(file);
  assert.equal(list.length, 2);
  assert.equal(list[0].amount, 300);
  assert.equal(list[0].win, 600);
  assert.equal((await addBet({ ...base, odds: 'x' }, file)).error, 'Некорректный коэффициент');
  await clearBets(file);
  assert.deepEqual(await listBets(file), []);
});

test('setBetStatus: меняет статус, по умолчанию ставка ожидает результата', async () => {
  const file = await tmpFile('status.json');
  const { bet } = await addBet({ team1: 'A', team2: 'B', map: 1, event: 'П1', odds: 2, amount: 100 }, file);
  assert.equal(bet.status, 'pending');
  const won = await setBetStatus(bet.id, 'won', file);
  assert.equal(won.status, 'won');
  assert.equal((await listBets(file))[0].status, 'won');
  assert.equal((await setBetStatus(bet.id, 'lost', file)).status, 'lost');
  assert.equal((await setBetStatus(bet.id, 'maybe', file)).error, 'status должен быть pending, won или lost');
  assert.equal(await setBetStatus('нет-такой', 'won', file), null);
});

test('deleteBet: удаляет только указанную ставку, неизвестный id — false', async () => {
  const file = await tmpFile('delete.json');
  const a = (await addBet({ team1: 'A', team2: 'B', map: 1, event: 'П1', odds: 2, amount: 100 }, file)).bet;
  const b = (await addBet({ team1: 'A', team2: 'B', map: 2, event: 'П2', odds: 2, amount: 50 }, file)).bet;
  assert.equal(await deleteBet(a.id, file), true);
  assert.deepEqual((await listBets(file)).map((x) => x.id), [b.id]);
  assert.equal(await deleteBet(a.id, file), false);
  assert.equal(await deleteBet('нет-такой', file), false);
  assert.equal((await listBets(file)).length, 1);
});
