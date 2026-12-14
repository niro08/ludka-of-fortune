import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapPandaScoreMatches, tournamentName, todayTomorrowWindow, buildUpcomingUrl, buildPastUrl } from '../server/odds-service.js';

// Фикстура по схеме PandaScore (/dota2/matches). Живой ответ с токеном не проверялся.
const RAW = [
  {
    id: 101,
    name: 'Team Spirit vs Team Falcons',
    status: 'running',
    scheduled_at: '2026-12-12T10:00:00Z',
    begin_at: '2026-12-12T10:02:00Z',
    number_of_games: 3,
    league: { name: 'DreamLeague' },
    serie: { full_name: 'Season 30', name: 'Season 30' },
    tournament: { name: 'Group Stage' },
    opponents: [{ opponent: { name: 'Team Spirit' } }, { opponent: { name: 'Team Falcons' } }],
  },
  {
    id: 102,
    name: 'Other vs Other',
    status: 'not_started',
    scheduled_at: '2026-12-12T12:00:00Z',
    number_of_games: 3,
    league: { name: 'ESL One' },
    serie: { full_name: 'Season 1' },
    tournament: { name: 'Main' },
    opponents: [{ opponent: { name: 'A' } }, { opponent: { name: 'B' } }],
  },
  {
    id: 103,
    name: 'TBD vs TBD',
    status: 'not_started',
    scheduled_at: '2026-12-12T14:00:00Z',
    number_of_games: 3,
    league: { name: 'DreamLeague' },
    serie: { full_name: 'Season 30' },
    tournament: { name: 'Playoffs' },
    opponents: [],
  },
  {
    id: 104,
    name: 'Liquid vs BB Team',
    status: 'not_started',
    scheduled_at: '2026-12-13T09:00:00Z',
    number_of_games: 3,
    league: { name: 'DreamLeague' },
    serie: { full_name: 'Season 29' },
    tournament: { name: 'Group' },
    opponents: [{ opponent: { name: 'Liquid' } }, { opponent: { name: 'BB Team' } }],
  },
];

test('mapPandaScoreMatches: мусор и пустой ответ не падают', () => {
  assert.deepEqual(mapPandaScoreMatches(null), []);
  assert.deepEqual(mapPandaScoreMatches({ error: 'x' }), []);
  assert.deepEqual(mapPandaScoreMatches([{}]), []);
});

test('todayTomorrowWindow: от начала сегодня до конца завтра (локально), в UTC', () => {
  const now = new Date(2026, 11, 12, 15, 30); // 12 декабря 2026, 15:30 локального времени
  const { from, to } = todayTomorrowWindow(now);
  assert.equal(from, new Date(2026, 11, 12, 0, 0, 0, 0).toISOString());
  assert.equal(to, new Date(2026, 11, 13, 23, 59, 59, 999).toISOString());
});

test('buildUpcomingUrl: запрос ограничен окном сегодня + завтра и сортируется по времени', () => {
  const now = new Date(2026, 11, 12, 15, 30);
  const u = new URL(buildUpcomingUrl(now));
  assert.equal(u.pathname, '/dota2/matches/upcoming');
  assert.equal(u.searchParams.get('sort'), 'scheduled_at');
  assert.equal(u.searchParams.get('per_page'), '100');
  const [from, to] = u.searchParams.get('range[scheduled_at]').split(',');
  assert.equal(from, todayTomorrowWindow(now).from);
  assert.equal(to, todayTomorrowWindow(now).to);
});

test('buildPastUrl: прошедшие матчи за сегодня (от начала дня до сейчас), новые сверху', () => {
  const now = new Date(2026, 11, 12, 15, 30, 0);
  const url = new URL(buildPastUrl(now));
  assert.equal(url.pathname.endsWith('/dota2/matches/past'), true);
  assert.equal(url.searchParams.get('sort'), '-scheduled_at');
  const [from, to] = url.searchParams.get('range[scheduled_at]').split(',');
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  assert.equal(from, start.toISOString());
  assert.equal(to, now.toISOString());
});

test('mapPandaScoreMatches: завершённый матч — статус finished и счёт в порядке команд', () => {
  const raw = [{
    id: 301,
    status: 'finished',
    scheduled_at: '2026-12-12T08:00:00Z',
    league: { name: 'DreamLeague' },
    serie: { full_name: 'Season 30' },
    tournament: { name: 'Групповой этап' },
    number_of_games: 3,
    opponents: [{ opponent: { id: 11, name: 'Team A' } }, { opponent: { id: 22, name: 'Team B' } }],
    results: [{ team_id: 22, score: 1 }, { team_id: 11, score: 2 }],
  }];
  const [m] = mapPandaScoreMatches(raw);
  assert.equal(m.status, 'finished');
  assert.equal(m.score, '2:1');
  assert.equal(m.team1, 'Team A');
});

test('mapPandaScoreMatches: матчи всех турниров с двумя командами, TBD отбрасываются', () => {
  const out = mapPandaScoreMatches(RAW);
  assert.deepEqual(out.map((m) => m.id), ['ps-101', 'ps-102', 'ps-104']);
  const m = out[0];
  assert.equal(m.team1, 'Team Spirit');
  assert.equal(m.team2, 'Team Falcons');
  assert.equal(m.format, 'Bo3');
  assert.equal(m.status, 'live');
  assert.equal(m.stage, 'Group Stage');
  assert.equal(m.startsAt, '2026-12-12T10:00:00Z');
});

test('mapPandaScoreMatches: турнир — лига и серия', () => {
  const out = mapPandaScoreMatches(RAW);
  assert.deepEqual(out.map((m) => m.tournament), ['DreamLeague Season 30', 'ESL One Season 1', 'DreamLeague Season 29']);
  assert.equal(out[2].status, 'upcoming');
});

test('tournamentName: без повтора названия и без пустых частей', () => {
  assert.equal(tournamentName({ league: { name: 'BLAST' }, serie: { full_name: 'Slam VI' } }), 'BLAST Slam VI');
  assert.equal(tournamentName({ league: { name: 'ESL One' }, serie: { full_name: 'ESL One Birmingham' } }), 'ESL One Birmingham');
  assert.equal(tournamentName({ league: { name: 'DreamLeague' }, serie: { full_name: 'DreamLeague Season 30' } }), 'DreamLeague Season 30');
  assert.equal(tournamentName({ league: { name: 'Riyadh Masters' } }), 'Riyadh Masters');
  assert.equal(tournamentName({ serie: { full_name: 'Season 5' } }), 'Season 5');
  assert.equal(tournamentName({}), '');
});
