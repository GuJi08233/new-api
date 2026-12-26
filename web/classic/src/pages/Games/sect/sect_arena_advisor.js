/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

import { getArenaRank, RESOURCES } from './text';
import {
  edgeFactor,
  elementEdge,
  tournamentAdvisorView,
  tournamentCandidates,
  tournamentName,
} from './tournament_advisor';

// pkg/wendao/{content,sect,tournament}.go: BuildingOrder, Sect.Cap,
// teamFighters, fighterAt, hit and resolve.
const MAX_HALL = 10;
const MAX_DISCIPLES = 2 + MAX_HALL;
const BUILDINGS = 6;
const TEAM_SIZE = 3;
const ELEMENTS = 5;
const HP_PER_POWER = 8;
const DUEL_TURNS = 12;
const ROUND_REGEN = 5;
// controller/game_sect_arena.go, model/sect_arena.go and pkg/wendao/arena.go
const OPPONENTS = 6;
const START_RATING = 1000;
const ELO_K = 32;
const DAILY_RUNS = 5;
const GOALS = [
  { id: 1, kind: 'battles', target: 5 },
  { id: 2, kind: 'wins', target: 5 },
  { id: 3, kind: 'battles', target: 12 },
  { id: 4, kind: 'peak', target: 1150 },
];

const valid = (n, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
function bounded(items, limit) {
  if (!Array.isArray(items)) return [];
  return items.length > limit ? items.slice(0, limit) : items;
}

// DisplayName and Username allow 20 code points (at most 40 UTF-16 units).
export function arenaPlayerName(names, id) {
  if (!valid(id, 1)) return '—';
  const name = names?.[id];
  return typeof name === 'string' && name.length <= 40 && name.trim()
    ? name
    : '#' + id;
}

function arenaFighter(f, power) {
  return {
    id: valid(f?.id, 1) ? f.id : null,
    name: tournamentName(f?.name),
    element: valid(f?.element, 0, ELEMENTS - 1) ? f.element : null,
    realm: valid(f?.realm, 0, 6) ? f.realm : null,
    layer: valid(f?.layer, 1, 9) ? f.layer : null,
    power: validPower(power) ? power : null,
  };
}

// Keep all legal IDs, even without display stats. Defenders can be away or
// injured. Only the attack picker applies the tournament home check.
export function arenaRoster(disciples) {
  const seen = new Set();
  const roster = [];
  for (const d of bounded(disciples, MAX_DISCIPLES)) {
    if (!valid(d?.id, 1) || seen.has(d.id)) continue;
    seen.add(d.id);
    roster.push({
      ...arenaFighter(d, d.combat_power ?? d.power),
      mission: d.mission,
      outpost: d.outpost,
      injured: d.injured,
    });
  }
  return roster;
}

export function arenaCandidates(disciples, recoveredAt) {
  return tournamentCandidates(arenaRoster(disciples), recoveredAt);
}

// Bound the existing lobby lists at their GET limits as well. Malformed
// display data must neither crash the pickers nor shorten an enemy lineup.
function arenaLineups(entries, self) {
  const seen = new Set();
  const opponents = [];
  for (const entry of bounded(entries, OPPONENTS)) {
    const id = entry?.row?.user_id;
    if (!valid(id, 1) || id === self || seen.has(id)) continue;
    seen.add(id);
    const defenders = entry.defenders;
    if (!Array.isArray(defenders) || !valid(defenders.length, 1, TEAM_SIZE))
      continue;
    opponents.push({
      row: {
        user_id: id,
        rating: valid(entry.row.rating) ? entry.row.rating : null,
      },
      defenders: Array.from(defenders, (f) => arenaFighter(f, f?.power)),
    });
  }
  return opponents;
}

export function arenaLobbyView(data) {
  const me = data?.me;
  const row = me?.row;
  const self = valid(data?.self, 1) ? data.self : row?.user_id;
  return {
    self,
    names: data?.names,
    rank: data?.rank,
    season: data?.season,
    me: me && {
      row: row && {
        user_id: row.user_id,
        rating: valid(row.rating) ? row.rating : null,
        power: valid(row.power) ? row.power : null,
        wins: valid(row.wins) ? row.wins : '—',
        losses: valid(row.losses) ? row.losses : '—',
        defend_wins: valid(row.defend_wins) ? row.defend_wins : '—',
        defend_losses: valid(row.defend_losses) ? row.defend_losses : '—',
      },
      rank: me.rank,
      lineup: Array.isArray(me.lineup)
        ? [
            ...new Set(
              bounded(me.lineup, TEAM_SIZE).filter((id) => valid(id, 1)),
            ),
          ]
        : undefined,
    },
    daily_runs:
      data?.daily_runs == null || data.daily_runs === DAILY_RUNS
        ? DAILY_RUNS
        : null,
    opponents: arenaLineups(data?.opponents, self),
    top: bounded(data?.top, 20)
      .filter((r) => valid(r?.user_id, 1))
      .map((r) => ({
        user_id: r.user_id,
        rating: valid(r.rating) ? r.rating : null,
        wins: valid(r.wins) ? r.wins : '—',
        defend_wins: valid(r.defend_wins) ? r.defend_wins : '—',
      })),
    battles: bounded(data?.battles, 10).filter(
      (r) =>
        valid(r?.id, 1) &&
        valid(r.attacker, 1) &&
        valid(r.defender, 1) &&
        (r.attacker === self || r.defender === self) &&
        typeof r.win === 'boolean' &&
        valid(r.attacker_delta, -ELO_K, ELO_K) &&
        valid(r.defender_delta, -ELO_K, ELO_K),
    ),
  };
}

// Only a recovery or expiry of the game-center day changes the inputs between
// snapshots. Never use the UTC drill day for game-center accounting.
export function sectArenaAdvisorView(input) {
  const sect = input?.sect;
  const overview = input?.overview;
  const { recoveredAt } = tournamentAdvisorView({
    sect: {
      disciples: bounded(sect?.disciples, MAX_DISCIPLES),
      now: sect?.now,
    },
    now: input?.now,
  });
  const daily = sect?.daily;
  const expired =
    valid(daily?.reset_at, 1) &&
    (valid(input?.now, daily.reset_at) || valid(sect?.now, daily.reset_at));
  const hall = bounded(sect?.buildings, BUILDINGS).find(
    (b) => b?.key === 'hall',
  )?.level;
  return {
    founded: sect?.founded,
    disciples: sect?.founded === false ? undefined : sect?.disciples,
    recoveredAt,
    hall: valid(hall, 1, MAX_HALL) ? hall : null,
    day: expired ? null : daily?.day,
    arena: sect?.arena,
    dailyRuns: overview?.daily_runs,
    // A new challenger is entered at 1000. Their monthly peak is still
    // supplied separately (zero before entering the ladder).
    rating: overview?.me === null ? START_RATING : overview?.me?.row?.rating,
    unranked: overview?.me === null,
    self: valid(overview?.self, 1) ? overview.self : overview?.me?.row?.user_id,
    opponents: overview?.opponents,
    names: overview?.names,
    season: expired ? null : overview?.season,
  };
}

function gameDay(value) {
  if (
    typeof value !== 'string' ||
    value.length !== 10 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  )
    return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value)
    ? value
    : null;
}

function remainingRuns({ day, arena, dailyRuns = DAILY_RUNS }) {
  if (dailyRuns !== DAILY_RUNS || !gameDay(day) || !arena) return null;
  if (arena.day === '' || (gameDay(arena.day) && arena.day < day))
    return DAILY_RUNS;
  if (arena.day !== day || !valid(arena.day_runs)) return null;
  return Math.max(0, DAILY_RUNS - arena.day_runs);
}

function seasonGoalRows(season) {
  const rows = bounded(season?.goals, GOALS.length);
  return GOALS.map((goal) =>
    rows.find(
      (g) =>
        g?.id === goal.id && g.kind === goal.kind && g.target === goal.target,
    ),
  );
}

// Claim controls need an explicit server confirmation and a matching target.
// Optional rewards never flow into React or a translation lookup unchecked.
export function arenaSeasonView(season) {
  const goals = [];
  for (const row of seasonGoalRows(season)) {
    if (!valid(row?.progress)) continue;
    const reward = {};
    for (const key of RESOURCES) {
      if (valid(row.reward?.[key], 1)) reward[key] = row.reward[key];
    }
    goals.push({
      id: row.id,
      kind: row.kind,
      target: row.target,
      progress: Math.min(row.progress, row.target),
      reached: row.reached === true && row.progress >= row.target,
      claimed: typeof row.claimed === 'boolean' ? row.claimed : null,
      reward,
      pill: ['qi', 'break'].includes(row.pill) ? row.pill : null,
      pill_count: valid(row.pill_count, 1) ? row.pill_count : 0,
      rare: row.rare === 'zhuguo' ? row.rare : null,
      rare_count: valid(row.rare_count, 1) ? row.rare_count : 0,
    });
  }
  if (!goals.length) return null;
  return {
    season:
      typeof season.season === 'string' &&
      season.season.length === 7 &&
      /^\d{4}-(0[1-9]|1[0-2])$/.test(season.season)
        ? season.season
        : '—',
    battles: valid(season.battles) ? season.battles : '—',
    wins: valid(season.wins) ? season.wins : '—',
    peak: valid(season.peak) ? season.peak : '—',
    goals,
  };
}

// ArenaSeasonSummary is rolled on read. If the lobby predates a month
// change, use only the current month's stats, never last month's claim bits.
function monthlyGoals({ day, arena, season, rating, unranked }) {
  const month = gameDay(day)?.slice(0, 7);
  const summary =
    month && season?.season && season.season !== month ? null : season;
  const saved = month && arena?.season === month ? arena : null;
  if (!summary && !saved) return [];
  const goals = seasonGoalRows(summary);
  const claimed = summary?.claimed ?? saved?.season_claimed;
  const result = [];
  for (const goal of GOALS) {
    const row = goals[goal.id - 1];
    // Zero-valued season fields are omitted from ArenaStats.
    let progress =
      row?.progress ??
      summary?.[goal.kind] ??
      (saved ? (saved['season_' + goal.kind] ?? 0) : null);
    if (!valid(progress)) continue;
    // ArenaSeasonSummary rolls the peak up even after an off-screen defense.
    if (goal.kind === 'peak' && !unranked && valid(rating)) {
      progress = Math.max(progress, rating);
    }
    if (row?.claimed == null && claimed != null && !valid(claimed, 0, 15))
      continue;
    const taken = row?.claimed ?? ((claimed ?? 0) & (1 << (goal.id - 1))) !== 0;
    const reached = progress >= goal.target;
    if (
      typeof taken !== 'boolean' ||
      (row?.reached != null && row.reached !== reached)
    )
      continue;
    result.push({
      ...goal,
      remaining: Math.max(0, goal.target - progress),
      claimed: taken,
    });
  }
  return result;
}

// SectArenaEloDelta rounds ties away from zero. The rating cannot go below
// zero. Elo expectation is used for points only.
function ratingChange(rating, other) {
  if (!valid(rating) || !valid(other)) return null;
  const expected = 1 / (1 + Math.pow(10, (other - rating) / 400));
  return {
    win: Math.round(ELO_K * (1 - expected)),
    loss: Math.max(0, rating - Math.round(ELO_K * expected)) - rating,
  };
}

// The largest product used by the timeout test is maxHp * maxHp.
function validPower(power) {
  if (!valid(power, 1)) return false;
  const hp = power * HP_PER_POWER;
  return Number.isSafeInteger(hp * hp);
}

function matchup(fighter, defender) {
  const edge = elementEdge(fighter.element, defender.element);
  const outgoing = edgeFactor(edge);
  const incoming = edgeFactor(-edge);
  // Keep tenths exact. This is the difference before either damage roll.
  const gap =
    (fighter.power * (outgoing * 10) - defender.power * (incoming * 10)) / 10;
  return { fighter, outgoing, incoming, gap };
}

const strike = (power, factor, roll) =>
  Math.max(1, Math.round((power * factor * roll) / 100));

// Fixed rolls let us jump to the first KO or the turn limit. resolve
// checks the defender first (a double KO wins at 1 HP). A timeout tie loses.
function strikeDuel(match, hp, enemyHp, dealt, taken) {
  const maxHp = match.fighter.hp;
  const turns = Math.min(
    DUEL_TURNS,
    Math.ceil(enemyHp / dealt),
    Math.ceil(hp / taken),
  );
  const left = hp - taken * turns;
  const enemyLeft = enemyHp - dealt * turns;
  const won = enemyLeft <= 0 || left * enemyHp > enemyLeft * maxHp;
  const remaining = Math.max(won ? 1 : 0, left);
  return {
    match,
    dealt,
    taken,
    won,
    left: remaining,
    margin: remaining / maxHp - Math.max(0, enemyLeft) / enemyHp,
  };
}

// Benchmark only: both sides repeatedly strike. Only the top three fresh
// fighters per round are needed: at most two are used in the other rounds,
// leaving a fresh, at least equally good replacement for any lower pick.
// Evaluate at most 3³ sequences including reuse, keeping injuries and regen.
function strikePlan(rounds, dealtRoll, takenRoll) {
  const options = rounds.map(({ defender, matches }) => {
    const best = [];
    for (const match of matches) {
      const { fighter, outgoing, incoming } = match;
      const dealt = strike(fighter.power, outgoing, dealtRoll);
      const taken = strike(defender.power, incoming, takenRoll);
      const duel = strikeDuel(match, fighter.hp, defender.hp, dealt, taken);
      let pos = best.length;
      while (pos && best[pos - 1].margin < duel.margin) pos--;
      if (pos === rounds.length) continue;
      best.splice(pos, 0, duel);
      if (best.length > rounds.length) best.pop();
    }
    return best;
  });
  const path = [];
  let best = null;
  function pick(index, margin) {
    const enemyHp = rounds[index].defender.hp;
    for (const fresh of options[index]) {
      const { match, dealt, taken } = fresh;
      const fighter = match.fighter;
      let duel = fresh;
      for (let i = index - 1; i >= 0; i--) {
        if (path[i].match.fighter !== fighter) continue;
        const regen = Math.floor((fighter.hp * ROUND_REGEN) / 100);
        const hp = Math.min(fighter.hp, path[i].left + regen * (index - i));
        duel = strikeDuel(match, hp, enemyHp, dealt, taken);
        break;
      }
      const { won } = duel;
      const score = Math.min(margin, duel.margin);
      if (best?.wins === rounds.length && score <= best.margin) continue;
      path[index] = duel;
      if (won && index + 1 < rounds.length) {
        pick(index + 1, score);
        continue;
      }
      const wins = won ? index + 1 : index;
      if (
        !best ||
        wins > best.wins ||
        (wins === best.wins && score > best.margin)
      ) {
        best = {
          wins,
          margin: score,
          order: path.slice(0, index + 1).map((p) => p.match),
        };
      }
    }
  }
  pick(0, 1);
  return best;
}

// The number of defenders, not the cached ladder power, determines the
// length and payout of the challenge. Each defender starts at full HP.
function forecast(defenders, fighters) {
  const rounds = [];
  let power = 0;
  for (const f of defenders) {
    if (f.power === null || f.element === null) return null;
    if (f.id !== null && rounds.some((r) => r.defender.id === f.id))
      return null;
    power += f.power;
    const defender = { ...f, hp: f.power * HP_PER_POWER };
    const matches = fighters.map((fighter) => matchup(fighter, defender));
    rounds.push({ defender, matches });
  }
  let plan = strikePlan(rounds, 90, 110);
  let band = 'strong';
  if (plan.wins < rounds.length) {
    plan = strikePlan(rounds, 100, 100);
    band = plan.wins === rounds.length ? 'close' : 'risk';
  }
  const team = [];
  for (const match of plan.order) {
    if (!team.includes(match.fighter)) team.push(match.fighter);
  }
  return { power, rounds, team, band, ...plan };
}

export function deriveSectArenaAdvisor(input) {
  const view =
    input?.sect || input?.overview
      ? sectArenaAdvisorView(input)
      : (input ?? {});
  if (view.founded === false) return { state: 'unfounded' };
  const rating = valid(view.rating) ? view.rating : null;
  const rank = rating === null ? null : getArenaRank(rating);
  const next = rank?.next ? getArenaRank(rank.next) : null;
  const remaining = remainingRuns(view);
  const home = arenaCandidates(view.disciples, view.recoveredAt);
  const fighters = home
    .filter((d) => d.element !== null && d.power)
    .map((d) => ({ ...d, hp: d.power * HP_PER_POWER }));
  const opponents = [];
  const list = bounded(view.opponents, OPPONENTS);
  const lineups = fighters.length ? arenaLineups(list, view.self) : [];
  for (const { row, defenders } of lineups) {
    const id = row.user_id;
    const plan = forecast(defenders, fighters);
    if (!plan) continue;
    const rewards = [];
    if (remaining > 0) {
      for (let wins = 1; wins <= defenders.length; wins++) {
        rewards.push({
          wins,
          rep: 4 * wins + (wins === defenders.length ? 8 : 0),
          stone: valid(view.hall, 1, MAX_HALL) ? 20 * view.hall * wins : null,
        });
      }
    }
    opponents.push({
      ...plan,
      id,
      name: arenaPlayerName(view.names, id),
      change: ratingChange(rating, row.rating),
      rewards,
    });
  }
  const bands = { strong: 0, close: 1, risk: 2 };
  opponents.sort(
    (a, b) =>
      bands[a.band] - bands[b.band] ||
      b.margin - a.margin ||
      a.rounds.length - b.rounds.length,
  );
  return {
    state: !home.length
      ? 'empty'
      : !list.length
        ? 'noOpponents'
        : !opponents.length
          ? 'missing'
          : 'ready',
    partial:
      home.length !== fighters.length || opponents.length !== list.length,
    rating,
    rank: rank?.key,
    next: next?.key,
    gap: next ? next.min - rating : null,
    remaining,
    goals: monthlyGoals(view),
    opponents,
  };
}
