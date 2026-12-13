// История ставок: проверка входных данных, расчёт выигрыша и хранение в data/bets.json.
import { randomUUID } from 'node:crypto';
import { MAX_MAPS, parseOdds, potentialWin } from '../public/js/core/markets.js';
import { dataFile, readJson, serialize, writeJsonFile } from './store.js';

const BETS_FILE = 'bets.json';
const MAX_AMOUNT = 1_000_000_000;
/** pending — ещё не известно, won — зашла, lost — не зашла. */
export const BET_STATUSES = ['pending', 'won', 'lost'];

/**
 * Проверяет запись ставки и дополняет её серверными полями (id, время, выигрыш).
 * Выигрыш пересчитывается на сервере: клиенту не доверяем.
 */
export function normalizeBet(input, now = new Date()) {
  const text = (v, max) => {
    const s = String(v ?? '').trim();
    return s && s.length <= max ? s : null;
  };
  const team1 = text(input?.team1, 60);
  const team2 = text(input?.team2, 60);
  const event = text(input?.event, 160);
  const map = Number(input?.map);
  const odds = parseOdds(input?.odds);
  const amount = Number(input?.amount);

  if (!team1 || !team2) return { error: 'Не указаны команды матча' };
  if (!event) return { error: 'Не указано событие' };
  if (!Number.isInteger(map) || map < 1 || map > MAX_MAPS) return { error: `map должен быть от 1 до ${MAX_MAPS}` };
  if (odds === null) return { error: 'Некорректный коэффициент' };
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) return { error: 'Некорректная сумма' };

  return {
    bet: {
      id: randomUUID(),
      placedAt: now.toISOString(),
      matchId: text(input?.matchId, 64) ?? '',
      team1,
      team2,
      map,
      event,
      odds,
      amount,
      win: potentialWin(amount, odds),
      status: 'pending',
    },
  };
}

/** Все ставки, новые сверху. */
export async function listBets(file = dataFile(BETS_FILE)) {
  const bets = await readJson(file, []);
  return Array.isArray(bets) ? bets.slice().reverse() : [];
}

export async function addBet(input, file = dataFile(BETS_FILE)) {
  const result = normalizeBet(input);
  if (result.error) return result;
  await serialize(file, async () => {
    const bets = await readJson(file, []);
    bets.push(result.bet);
    await writeJsonFile(file, bets);
  });
  return { bet: result.bet };
}

/** Меняет статус ставки. Возвращает обновлённую ставку, null если не найдена или { error } при плохом статусе. */
export async function setBetStatus(id, status, file = dataFile(BETS_FILE)) {
  if (!BET_STATUSES.includes(status)) return { error: 'status должен быть pending, won или lost' };
  let updated = null;
  await serialize(file, async () => {
    const bets = await readJson(file, []);
    const bet = bets.find((b) => b.id === id);
    if (!bet) return;
    bet.status = status;
    updated = bet;
    await writeJsonFile(file, bets);
  });
  return updated;
}

export async function clearBets(file = dataFile(BETS_FILE)) {
  await serialize(file, () => writeJsonFile(file, []));
}

/** Удаляет одну ставку. Возвращает true, если ставка была. */
export async function deleteBet(id, file = dataFile(BETS_FILE)) {
  let removed = false;
  await serialize(file, async () => {
    const bets = await readJson(file, []);
    const rest = bets.filter((b) => b.id !== id);
    if (rest.length === bets.length) return;
    removed = true;
    await writeJsonFile(file, rest);
  });
  return removed;
}
