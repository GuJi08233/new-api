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

// pkg/wendao/tournament.go. The server sends final combat_power in DiscipleView
// (view.go), including all sect bonuses and the charm, rounded together.
export const TOURNAMENT_ROUNDS = 5;
const DAILY_REWARD_RUNS = 3;
const TEAM_SIZE = 3;
const MAX_DISCIPLES = 2 + 10; // Sect.Cap and MaxBuildingLevel in content.go
const POUCH_PILLS = 3;
const HP_PER_POWER = 8;
const DUEL_TURNS = 12;
const MAX_QI = 5;
export const SPELL_QI = 2;
const HEAL_PILL_PCT = 35; // pkg/wendao/content.go
const counters = [1, 4, 3, 0, 2];
const damage = { strike: 1, spell: 2, heavy: 2.6 };
const intents = ['strike', 'spell', 'guard', 'charge', 'heavy'];
const moves = ['strike', 'spell', 'guard', 'pill'];

const valid = (n, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
const element = (n) => (valid(n, 0, counters.length - 1) ? n : null);
const list = (values) => (Array.isArray(values) ? values : []);
const atSect = (d) => (d.mission ?? 0) === 0 && (d.outpost ?? 0) === 0;

export function elementEdge(attacker, defender) {
  if (element(attacker) === null || element(defender) === null) return null;
  if (counters[attacker] === defender) return 1;
  if (counters[defender] === attacker) return -1;
  return 0;
}

export const edgeFactor = (edge) => (edge === 1 ? 1.3 : edge === -1 ? 0.8 : 1);

// A bad display field must not invalidate a move or change a pick index.
// The forecast reads the raw snapshot separately and needs stricter checks.
function boardFighter(f) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
  return {
    id: valid(f.id, 1) ? f.id : undefined,
    name: tournamentName(f.name),
    element: element(f.element),
    sect: valid(f.sect) ? f.sect : undefined,
    realm: valid(f.realm) ? f.realm : undefined,
    layer: valid(f.layer, 1) ? f.layer : undefined,
    power: valid(f.power, 1) ? f.power : undefined,
    hp: f.hp == null || valid(f.hp) ? f.hp : 0,
    max_hp: valid(f.max_hp, 1) ? f.max_hp : undefined,
    qi: f.qi == null || valid(f.qi, 0, MAX_QI) ? f.qi : 0,
  };
}

export function tournamentName(name) {
  return Array.isArray(name) &&
    valid(name.length, 2, 3) &&
    valid(name[0]) &&
    valid(name[1]) &&
    (name.length === 2 || valid(name[2], -1))
    ? name
    : undefined;
}

export function tournamentBoardView(tour) {
  if (tour?.phase !== 'pick' && tour?.phase !== 'duel') return null;
  const fighters = list(tour.fighters).slice(0, TEAM_SIZE).map(boardFighter);
  if (!fighters.some(Boolean)) return null;
  const current = tour.current ?? (fighters.length === 1 ? 0 : undefined);
  if (tour.phase === 'duel' && (!valid(current) || !fighters[current]))
    return null;

  const last = tour.last;
  const hasTurn =
    last &&
    (moves.includes(last.mine) || last.mine === 'meditate') &&
    intents.includes(last.theirs) &&
    [last.dealt, last.taken, last.healed, last.counter, last.struck].every(
      (n) => n == null || valid(n),
    );
  const rounds = valid(tour.rounds, 1, TOURNAMENT_ROUNDS)
    ? tour.rounds
    : TOURNAMENT_ROUNDS;
  const turns = valid(tour.turns, 1) ? tour.turns : DUEL_TURNS;
  return {
    phase: tour.phase,
    fighters,
    current,
    opponent: boardFighter(tour.opponent) ?? {},
    last: hasTurn ? last : null,
    round: valid(tour.round, 0, rounds - 1) ? tour.round : 0,
    rounds,
    turn: valid(tour.turn, 0, turns - 1) ? tour.turn : 0,
    turns,
    wins: valid(tour.wins, 0, rounds) ? tour.wins : 0,
    pills:
      tour.pills == null || valid(tour.pills, 0, POUCH_PILLS) ? tour.pills : 0,
    edges: list(tour.edges),
    intent: intents.includes(tour.intent) ? tour.intent : '—',
  };
}

// Split page wrappers into stable scalars and snapshot references. Only a
// recovery changes eligibility between two updates of the disciple list.
export function tournamentAdvisorView(input) {
  const tour = input?.tour;
  if (tour != null) {
    return {
      phase: ['pick', 'duel', 'over'].includes(tour.phase)
        ? tour.phase
        : 'missing',
      fighters: tour.fighters,
      opponent: tour.opponent,
      current: tour.current,
      intent: tour.intent,
      pills: tour.pills,
      turn: tour.turn,
      turns: tour.turns,
    };
  }
  const sect = input?.sect;
  const rules = input?.rules;
  const now = Math.max(
    valid(input?.now) ? input.now : 0,
    valid(sect?.now) ? sect.now : 0,
  );
  let recoveredAt = 0;
  for (const d of list(sect?.disciples)) {
    if (valid(d?.injured, 1, now) && d.injured > recoveredAt && atSect(d)) {
      recoveredAt = d.injured;
    }
  }
  return {
    phase: 'signup',
    disciples: sect?.disciples,
    recoveredAt,
    rounds: valid(rules?.rounds, 1, TOURNAMENT_ROUNDS)
      ? rules.rounds
      : TOURNAMENT_ROUNDS,
    dailyRewardRuns: valid(rules?.daily_reward_runs, 1, DAILY_REWARD_RUNS)
      ? rules.daily_reward_runs
      : DAILY_REWARD_RUNS,
    stock: valid(sect?.pills?.heal) ? sect.pills.heal : 0,
    teamSize: valid(rules?.team_size, 1, TEAM_SIZE)
      ? rules.team_size
      : TEAM_SIZE,
    pouch: valid(rules?.pouch_pills, 0, POUCH_PILLS)
      ? rules.pouch_pills
      : POUCH_PILLS,
  };
}

// Sect.teamFighters and Disciple.home. Missing power affects the forecast,
// never the right to sign up. Keep all legal rosters, even with just one
// element. On oversized saves retain the strongest per element (plus unknown)
// so a rare counter at the very end can still be selected. Only the bounded
// shortlist is sorted and rendered. Equal power keeps the original order.
export function tournamentCandidates(disciples, recoveredAt) {
  const at = valid(recoveredAt) ? recoveredAt : 0;
  const seen = new Set();
  const groups = Array.from({ length: counters.length + 1 }, () => []);
  for (const [index, d] of list(disciples).entries()) {
    if (!valid(d?.id, 1) || seen.has(d.id)) continue;
    seen.add(d.id);
    if (!atSect(d) || !valid(d.injured ?? 0, 0, at)) continue;
    const power = d.combat_power ?? d.power;
    const score =
      valid(power, 1) && Number.isSafeInteger(power * HP_PER_POWER) ? power : 0;
    const group = groups[element(d.element) ?? counters.length];
    let pos = group.length;
    while (pos > 0 && group[pos - 1].score < score) pos--;
    if (pos === MAX_DISCIPLES) continue;
    group.splice(pos, 0, { d, score, index });
    if (group.length > MAX_DISCIPLES) group.pop();
  }
  return groups
    .flat()
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ d, score }) => ({
      id: d.id,
      name: tournamentName(d.name),
      realm: valid(d.realm) ? d.realm : undefined,
      layer: valid(d.layer, 1) ? d.layer : undefined,
      element: element(d.element),
      power: score || undefined,
    }));
}

function lineup(view) {
  const teamSize = valid(view.teamSize, 1, TEAM_SIZE)
    ? view.teamSize
    : TEAM_SIZE;
  const stock = valid(view.stock) ? view.stock : 0;
  const pouch = valid(view.pouch, 0, POUCH_PILLS) ? view.pouch : POUCH_PILLS;
  const home = tournamentCandidates(view.disciples, view.recoveredAt);
  const ranked = home.filter((d) => d.power);
  if (home.length && !ranked.length) return { phase: 'missing' };

  // Select one representative per element first, then fill unused slots.
  // Filter in ranked order so even ties between reserves and leads stay stable.
  const covered = new Set();
  const selected = new Set();
  for (const d of ranked) {
    if (d.element === null || covered.has(d.element)) continue;
    covered.add(d.element);
    selected.add(d.id);
    if (selected.size === teamSize) break;
  }
  for (const d of ranked) {
    if (selected.size === teamSize) break;
    selected.add(d.id);
  }
  const team = ranked
    .filter((d) => selected.has(d.id))
    .map((d) => ({
      ...d,
      hp: d.power * HP_PER_POWER,
      beats: d.element === null ? null : counters[d.element],
    }));
  return {
    phase: 'signup',
    team,
    coverage: covered.size,
    stock,
    carry: Math.min(stock, pouch),
  };
}

// Tournament.hit draws inclusive integer percentages (Rng.Range in rng.go).
// Apply guard/charge *after* the roll, before the single final rounding.
function hit(power, edge, move, defense, roll) {
  if (!damage[move]) return 0;
  let amount = (power * damage[move] * edgeFactor(edge) * roll) / 100;
  if (defense === 'guard') amount *= move === 'spell' ? 0.6 : 0.3;
  if (defense === 'charge') amount *= 1.25;
  return Math.max(1, Math.round(amount));
}

function counter(power, edge, move) {
  if (move !== 'strike' && move !== 'heavy') return 0;
  return Math.max(1, Math.round(power * 0.4 * edgeFactor(edge)));
}

// Tournament.Play, gainQi and resolve. Check the two extreme rolls for
// each side. A simultaneous knockout goes to the disciple, a timeout tie
// to the opponent. Win regeneration happens after the turn is decided.
function preview(move, me, opponent, intent, pills, finalTurn) {
  if (move === 'spell' && me.qi < SPELL_QI) return { move, blocked: 'qi' };
  if (move === 'pill') {
    if (pills === null) return { move, blocked: 'missing' };
    if (!pills) return { move, blocked: 'pills' };
    if (me.hp === me.maxHp) return { move, blocked: 'full' };
  }

  const qiDelta = { strike: 1, spell: -SPELL_QI, guard: 1, pill: 0 }[move];
  const qi = Math.min(MAX_QI, me.qi + qiDelta);
  const heal =
    move === 'pill'
      ? Math.min(me.maxHp - me.hp, Math.floor((me.maxHp * HEAL_PILL_PCT) / 100))
      : 0;
  const reflected = move === 'guard' ? counter(me.power, me.edge, intent) : 0;
  const struck =
    intent === 'guard' ? counter(opponent.power, -me.edge, move) : 0;
  const dealt = [90, 110].map(
    (roll) => hit(me.power, me.edge, move, intent, roll) + reflected,
  );
  const taken = [90, 110].map(
    (roll) => hit(opponent.power, -me.edge, intent, move, roll) + struck,
  );

  const outcome = (outgoing, incoming) => {
    const hp = me.hp + heal - incoming;
    const enemyHp = opponent.hp - outgoing;
    if (enemyHp <= 0) return 'win';
    if (hp <= 0) return 'loss';
    if (!finalTurn) return null;
    return hp * opponent.maxHp > enemyHp * me.maxHp ? 'win' : 'loss';
  };
  const best = outcome(dealt[1], taken[0]);
  const worst = outcome(dealt[0], taken[1]);
  return {
    move,
    dealt,
    taken,
    reflected,
    struck,
    heal,
    qi,
    qiChange: qi - me.qi,
    win: worst === 'win',
    risk: best === 'loss' ? 'loss' : worst === 'loss' ? 'danger' : null,
  };
}

function fighterView(fighter) {
  if (
    !valid(fighter?.power, 1) ||
    !valid(fighter.max_hp, 1) ||
    !valid(fighter.hp, 1, fighter.max_hp) ||
    !Number.isSafeInteger(fighter.power * HP_PER_POWER) ||
    !Number.isSafeInteger(fighter.max_hp * HEAL_PILL_PCT)
  )
    return null;
  return {
    power: fighter.power,
    hp: fighter.hp,
    maxHp: fighter.max_hp,
    element: element(fighter.element),
  };
}

export function deriveTournamentAdvisor(input) {
  const view = input?.phase != null ? input : tournamentAdvisorView(input);
  if (view.phase === 'signup') return lineup(view);
  if (view.phase === 'over') return { phase: 'over' };
  const missing = { phase: 'missing' };
  if (view.phase !== 'pick' && view.phase !== 'duel') return missing;

  const opponent = fighterView(view.opponent);
  if (!opponent) return missing;
  const pills = valid(view.pills, 0, POUCH_PILLS) ? view.pills : null;
  const team = [];
  // Preserve original indices even if malformed or defeated entries drop out.
  for (const [index, f] of list(view.fighters).slice(0, TEAM_SIZE).entries()) {
    const fighter = fighterView(f);
    if (!fighter || !valid(f.id, 1) || team.some((other) => other.id === f.id))
      continue;
    team.push({
      ...fighter,
      index,
      id: f.id,
      name: tournamentName(f.name),
      qi: valid(f.qi, 0, MAX_QI) ? f.qi : null,
      edge: elementEdge(fighter.element, opponent.element),
    });
  }
  team.sort(
    (a, b) =>
      (b.edge ?? -2) - (a.edge ?? -2) || b.power - a.power || b.hp - a.hp,
  );
  if (!team.length) return missing;
  if (view.phase === 'pick') return { phase: 'pick', team, opponent, pills };

  const me = team.find((f) => f.index === view.current);
  if (!me) return missing;
  const intent = intents.includes(view.intent) ? view.intent : null;
  const turns = view.turns ?? DUEL_TURNS;
  const turn = view.turn ?? 0;
  const validTurn = valid(turns, 1, DUEL_TURNS) && valid(turn, 0, turns - 1);
  const finalTurn = validTurn && turn === turns - 1;
  const ready =
    intent &&
    me.edge !== null &&
    me.qi !== null &&
    validTurn &&
    Number.isSafeInteger(me.maxHp * opponent.maxHp);
  return {
    phase: 'duel',
    me,
    opponent,
    intent,
    pills,
    finalTurn,
    bench: team.filter((f) => f.index !== me.index && f.edge === 1),
    moves: ready
      ? moves.map((move) =>
          preview(move, me, opponent, intent, pills, finalTurn),
        )
      : [],
  };
}
