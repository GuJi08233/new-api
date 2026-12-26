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

import { getMissionText, PILLS, RESOURCES } from './text';

// pkg/wendao/content.go (MaxBuildingLevel, Elements, Missions) and
// sect.go (Cap, MissionSlots). Bound reads before iterating even sparse arrays.
const MAX_LEVEL = 10;
const MAX_DISCIPLES = 2 + MAX_LEVEL;
const MAX_SLOTS = 1 + Math.floor(MAX_LEVEL / 3);
const MAX_TEAM = 3;
const SECONDS_PER_DAY = 24 * 3600;
// Keep the team power numerator and daily expected reward scores exact
// even on malformed snapshots (four resources, at most 2.175x, four slots).
const MAX_POWER = Math.floor(Number.MAX_SAFE_INTEGER / (70 * MAX_TEAM));
const MAX_REWARD = Math.floor(
  Number.MAX_SAFE_INTEGER /
    (SECONDS_PER_DAY * 100 * 3 * RESOURCES.length * MAX_SLOTS),
);
const ELEMENT_BONUS = 10; // content.go missionElement
const LIBRARY_BONUS = 2; // content.go libraryMission
const missionKeys = new Set(Object.keys(getMissionText((key) => key)));
const valid = (n, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
const percent = (n) => (valid(n, 0, 100) ? n : 0);
const bounded = (list, limit) =>
  Array.isArray(list) ? list.slice(0, limit) : [];

// Only snapshot references and scalars cross React.memo. In particular, now
// here is the server's View.Now, never the parent component's ticking prop.
export function missionAdvisorView(input) {
  const sect = input?.sect ?? input;
  return {
    founded: sect?.founded,
    snapshotAt: sect?.now,
    buildings: sect?.buildings,
    slots: sect?.mission_slots,
    missions: sect?.missions,
    disciples: sect?.disciples,
    expeditionTeam: sect?.expedition?.active?.team,
    catalog: sect?.catalog,
    bonusPct:
      percent(sect?.officer_bonus?.mission_pct) +
      percent(sect?.chronicle_bonus?.combat_pct) +
      percent(sect?.grand_array?.bonus?.mission_pct) +
      percent(sect?.manual_bonuses?.mission_pct),
    injuryPct: percent(sect?.manual_bonuses?.injury_reduce_pct),
  };
}

function missionCapacity(view) {
  const buildings = bounded(view.buildings, 6); // content.go BuildingOrder
  const hall = buildings.find((b) => b?.key === 'hall')?.level;
  const level = buildings.find((b) => b?.key === 'library')?.level;
  const library = valid(level, 0, MAX_LEVEL) ? level : 0;
  // An older view may supply either field. Never exceed either known limit.
  const reported = valid(view.slots, 1, MAX_SLOTS) ? view.slots : 0;
  const slots = valid(hall, 1, MAX_LEVEL)
    ? Math.min(reported || MAX_SLOTS, 1 + Math.floor(hall / 3))
    : hall == null
      ? reported
      : 0;
  return { hall, library, slots };
}

export function validDiscipleName(name) {
  return (
    Array.isArray(name) &&
    (name.length === 2 || name.length === 3) &&
    valid(name[0], 0, 31) &&
    valid(name[1], 0, 47) &&
    (name.length === 2 || valid(name[2], -1, 47))
  );
}

function validSpec(spec) {
  return (
    missionKeys.has(spec?.key) &&
    valid(spec.size, 1, MAX_TEAM) &&
    (spec.hall == null || valid(spec.hall, 1, MAX_LEVEL)) &&
    valid(spec.power, 1, MAX_POWER) &&
    valid(spec.seconds, 1)
  );
}

function awayDisciples(view, missions) {
  const away = new Set(bounded(view.expeditionTeam, MAX_TEAM));
  for (const mission of missions) {
    for (const id of bounded(mission?.team, MAX_TEAM)) away.add(id);
  }
  return away;
}

// The picker can dispatch by ID even without a power or reward preview.
// Keep active teams actionable even when an older view omits their start,
// members or catalog entry. Unrenderable rows still occupy a server slot.
export function missionBoard(sect) {
  const view = missionAdvisorView(sect);
  const { hall, library, slots } = missionCapacity(view);
  const active = bounded(view.missions, MAX_SLOTS);
  const away = awayDisciples(view, active);
  const missions = [];
  const activeIds = new Set();
  const running = new Set();
  for (const m of active) {
    if (typeof m?.key === 'string') running.add(m.key);
    if (!valid(m?.id, 1) || activeIds.has(m.id)) continue;
    activeIds.add(m.id);
    missions.push({
      id: m.id,
      key: typeof m.key === 'string' ? m.key : null,
      start: valid(m.start) ? m.start : null,
      end: valid(m.end) ? m.end : null,
      team: bounded(m.team, MAX_TEAM),
      manual_cult_pct: valid(m.manual_cult_pct) ? m.manual_cult_pct : null,
      manual_mission_pct: percent(m.manual_mission_pct),
      manual_injury_pct: percent(m.manual_injury_pct),
    });
  }
  const disciples = [];
  const ids = new Set();
  for (const d of bounded(view.disciples, MAX_DISCIPLES)) {
    if (!valid(d?.id, 1) || ids.has(d.id)) continue;
    ids.add(d.id);
    disciples.push({
      id: d.id,
      name: validDiscipleName(d.name) ? d.name : null,
      away:
        away.has(d.id) ||
        (d.mission ?? 0) !== 0 ||
        (d.outpost ?? 0) !== 0 ||
        !valid(d.injured ?? 0),
      injured: valid(d.injured) ? d.injured : 0,
      power: valid(d.power, 1, MAX_POWER) ? d.power : null,
      element: valid(d.element, 0, 4) ? d.element : null,
      realm: valid(d.realm, 0, 6) ? d.realm : null,
      layer: valid(d.layer, 1, 9) ? d.layer : null,
    });
  }
  const catalog = [];
  const keys = new Set();
  for (const spec of bounded(view.catalog, missionKeys.size)) {
    if (typeof spec?.key !== 'string' || !spec.key || keys.has(spec.key))
      continue;
    keys.add(spec.key);
    catalog.push({
      key: spec.key,
      running: running.has(spec.key),
      unlocked: spec.unlocked === true,
      size: valid(spec.size, 1, MAX_TEAM) ? spec.size : 1,
      power: valid(spec.power, 1, MAX_POWER) ? spec.power : null,
      seconds: valid(spec.seconds, 1) ? spec.seconds : null,
      element: valid(spec.element, 0, 4) ? spec.element : -1,
      hall: valid(spec.hall, 1, MAX_LEVEL) ? spec.hall : '–',
      drops: bounded(spec.drops, PILLS.length).filter(
        (d) => PILLS.includes(d?.pill) && valid(d.pct, 1, 100),
      ),
      reward: Object.fromEntries(
        RESOURCES.filter((key) => valid(spec.reward?.[key], 1, MAX_REWARD)).map(
          (key) => [key, spec.reward[key]],
        ),
      ),
    });
  }
  return {
    view,
    library,
    mission_slots: slots,
    used: active.length,
    slotsFull:
      view.founded === false ||
      hall === 0 ||
      active.length >= (slots || MAX_SLOTS),
    bonusPct: view.bonusPct,
    missions,
    disciples,
    catalog,
  };
}

// MissionChance clamps before Sect.claim adds the four sect bonuses.
// The server already included the library power multiplier in d.power.
function successChance(power, target, matches, library, bonusPct) {
  const raw =
    Math.round((70 * power) / target) +
    matches * ELEMENT_BONUS +
    library * LIBRARY_BONUS;
  const base = Math.min(95, Math.max(10, raw));
  return Math.min(95, Math.max(10, base + bonusPct));
}

export function missionChance(spec, team, library = 0, bonusPct = 0) {
  if (
    !valid(spec?.power, 1, MAX_POWER) ||
    !Array.isArray(team) ||
    !team.length ||
    team.length > MAX_TEAM
  )
    return 0;
  let power = 0;
  let matches = 0;
  for (const d of team) {
    if (!valid(d?.power, 1, MAX_POWER)) return 0;
    power += d.power;
    if (valid(spec.element, 0, 4) && d.element === spec.element) matches++;
  }
  return successChance(
    power,
    spec.power,
    matches,
    valid(library, 0, MAX_LEVEL) ? library : 0,
    valid(bonusPct, 0, 400) ? bonusPct : 0,
  );
}

function missionRoster(view, missions) {
  const at = valid(view.snapshotAt) ? view.snapshotAt : 0;
  const away = awayDisciples(view, missions);
  const seen = new Set();
  const idle = [];
  let traveling = 0;
  let stationed = 0;
  let injured = 0;
  for (const d of bounded(view.disciples, MAX_DISCIPLES)) {
    if (!valid(d?.id, 1) || seen.has(d.id)) continue;
    seen.add(d.id);
    // -1 is ExpeditionMissionMarker. A returned, unclaimed team is still away.
    if (away.has(d.id) || d.mission === -1 || valid(d.mission, 1)) {
      traveling++;
    } else if (valid(d.outpost, 1)) {
      stationed++;
    } else if (valid(d.injured, at + 1)) {
      injured++;
    } else if (
      (d.mission ?? 0) === 0 &&
      (d.outpost ?? 0) === 0 &&
      valid(d.injured ?? 0, 0, at) &&
      valid(d.power, 1, MAX_POWER)
    ) {
      idle.push(d);
    }
  }
  return { idle, traveling, stationed, injured };
}

// dispatch permits 1..spec.size members, not just a full party. At most
// C(12,1) + C(12,2) + C(12,3) = 298 teams, shared by the entire catalog.
function missionTeams(idle) {
  const teams = [];
  for (const [i, d] of idle.entries()) {
    const bit = 1 << i;
    const lucky = Number(d.trait === 'lucky');
    const clever = Number(d.trait === 'clever');
    const end = teams.length;
    teams.push({ mask: bit, members: [d], power: d.power, lucky, clever });
    for (let j = 0; j < end; j++) {
      const prev = teams[j];
      if (prev.members.length === MAX_TEAM) continue;
      teams.push({
        mask: prev.mask | bit,
        members: [...prev.members, d],
        power: prev.power + d.power,
        lucky: prev.lucky + lucky,
        clever: prev.clever + clever,
      });
    }
  }
  return teams;
}

// Cost.scale rounds each resource separately. Repeated addition also matches
// Go's float64 bonus += cleverReward at half-integer rounding boundaries.
function scaledRewards(reward, size) {
  const amounts = [];
  let bonus = 1;
  for (let i = 0; i <= size; i++, bonus += 0.15) {
    const outcomes = [];
    for (const factor of [bonus * 1.5, bonus, bonus * 0.3]) {
      const items = {};
      let total = 0;
      for (const key of RESOURCES) {
        const amount = reward?.[key];
        if (!valid(amount, 1, MAX_REWARD)) continue;
        items[key] = Math.round(amount * factor);
        total += items[key];
      }
      outcomes.push({ items, total });
    }
    amounts.push(outcomes);
  }
  return amounts;
}

function compareTeams(a, b) {
  return (
    b.score - a.score ||
    a.team.members.length - b.team.members.length ||
    a.team.power - b.team.power ||
    b.matches - a.matches ||
    a.team.mask - b.team.mask
  );
}

function missionOptions(spec, teams, library, bonusPct, scores, solo) {
  const rewards = scaledRewards(spec.reward, spec.size);
  if (!rewards[0][1].total) return [];
  const options = [];
  const element = valid(spec.element, 0, 4) ? spec.element : null;
  candidates: for (const team of teams) {
    if (team.members.length > spec.size) continue;
    let matches = 0;
    if (element !== null) {
      for (const d of team.members) if (d.element === element) matches++;
    }
    const chance = successChance(
      team.power,
      spec.power,
      matches,
      library,
      bonusPct,
    );
    // Sect.claim tests the great win first on the SAME roll. Multiple lucky
    // disciples can push this threshold above the 10% minimum.
    const great = Math.floor(chance / 3) + team.lucky * 5;
    const normal = Math.max(0, chance - great);
    const failure = 100 - normal - great;
    const outcomes = rewards[team.clever];
    // All nine Go durations divide a day. Keep totals in hundredths per
    // day so equal hourly yields stay equal across different durations.
    const total =
      great * outcomes[0].total +
      normal * outcomes[1].total +
      failure * outcomes[2].total;
    const score = (total * SECONDS_PER_DAY) / spec.seconds;
    // Every subset was visited earlier. If dropping a member costs nothing
    // (e.g. already at 95%), keep that disciple free for another mission.
    scores[team.mask] = score;
    for (let bits = team.mask; bits; bits &= bits - 1) {
      if (scores[team.mask ^ (bits & -bits)] >= score) continue candidates;
    }
    const option = {
      spec,
      team,
      matches,
      chance,
      great,
      normal,
      failure,
      outcomes,
      score,
      expected: total / 100,
    };
    if (!solo) options.push(option);
    else if (!options.length || compareTeams(option, options[0]) < 0)
      options[0] = option;
  }
  return solo ? options : options.sort(compareTeams);
}

// Materialize per-resource yields and pill chances only for displayed teams.
function forecast(option) {
  const {
    spec,
    team,
    matches,
    chance,
    great,
    normal,
    failure,
    outcomes,
    score,
  } = option;
  const resources = {};
  for (const key of Object.keys(outcomes[1].items)) {
    resources[key] =
      (great * outcomes[0].items[key] +
        normal * outcomes[1].items[key] +
        failure * outcomes[2].items[key]) /
      100;
  }
  const drops = [];
  for (const drop of bounded(spec.drops, PILLS.length)) {
    if (!PILLS.includes(drop?.pill) || !valid(drop.pct, 1, 100)) continue;
    const improved = Math.min(100, Math.floor((drop.pct * 3) / 2));
    drops.push({
      pill: drop.pill,
      pct: (normal * drop.pct + great * improved) / 100,
    });
  }
  return {
    key: spec.key,
    seconds: spec.seconds,
    team: team.members,
    power: team.power,
    elementBonus: matches * ELEMENT_BONUS,
    chance,
    great,
    failure,
    expected: option.expected,
    hourly: score / (24 * 100),
    resources,
    drops,
  };
}

// Use disjoint high-yield teams as a feasible lower bound for the planner.
function greedyDispatch(ranked, count, ceiling, truncated) {
  let best = { score: 0, size: 0, power: 0 };
  const candidate = [];
  const leaders = ranked[0];
  const trials = truncated ? Math.min(leaders.length, 16) : leaders.length;
  for (let t = 0; t < trials; t++) {
    const lead = leaders[t];
    if (lead.score + ceiling - leaders[0].score < best.score) break;
    let mask = lead.team.mask;
    let score = lead.score;
    let power = lead.team.power;
    let size = lead.team.members.length;
    let selected = 1;
    candidate.length = 0;
    candidate.push(lead);
    while (candidate.length < count) {
      let choice;
      let bit;
      for (let i = 1; i < ranked.length; i++) {
        if (selected & (1 << i)) continue;
        const options = ranked[i];
        if (choice && options[0].score < choice.score) break;
        for (let j = 0; j < options.length; j++) {
          const option = options[j];
          if (mask & option.team.mask) continue;
          if (!choice || compareTeams(option, choice) < 0) {
            choice = option;
            bit = 1 << i;
          }
          break;
        }
      }
      if (!choice) break;
      candidate.push(choice);
      mask |= choice.team.mask;
      selected |= bit;
      score += choice.score;
      power += choice.team.power;
      size += choice.team.members.length;
    }
    if (betterPlan(score, size, power, best)) {
      best = { score, size, power, teams: candidate.slice() };
    }
    if (best.score === ceiling) break;
  }
  return best;
}

// A slot is optional: splitting a strong team can lower the total yield.
// Seed the plan with disjoint teams. The top independent scores ignoring
// conflicts give an upper bound for every partial plan.
function dispatchPlan(ranked, count, idle, truncated) {
  if (count < 2) {
    return {
      recommendations: count ? [forecast(ranked[0][0])] : [],
      limited: false,
    };
  }
  const prefix = [0];
  for (const options of ranked) prefix.push(prefix.at(-1) + options[0].score);
  const bestPossible = prefix[count];
  let best = greedyDispatch(ranked, count, bestPossible, truncated);

  // A plan with individually maximal scores and the weakest possible
  // allocation cannot be improved, even by a tie.
  if (best.score === bestPossible) {
    const minimumSize = ranked
      .slice(0, count)
      .reduce((sum, options) => sum + options[0].team.members.length, 0);
    const minimumPower = idle
      .map((d) => d.power)
      .sort((a, b) => a - b)
      .slice(0, minimumSize)
      .reduce((a, b) => a + b, 0);
    if (best.size === minimumSize && best.power === minimumPower)
      return {
        recommendations: best.teams.sort(compareTeams).map(forecast),
        limited: false,
      };
  }

  // Exact for every legal server roster. In each layer only the highest
  // score for the same occupied IDs can improve any later plan. Descending
  // slot order prevents reusing a mission. At most 4 layers of 4096 masks.
  const plans = Array.from({ length: count }, () => []);
  const indices = Array.from(
    { length: count },
    () => new Uint16Array(1 << idle.length),
  );
  plans[0].push({ mask: 0, score: 0, size: 0, power: 0 });
  // Only over-cap snapshots use a second work limit. Check it once per
  // state (at most 298 comparisons) and flag any incomplete search.
  let budget = truncated ? 16_000 : Infinity;
  missions: for (let i = 0; i < ranked.length; i++) {
    const options = ranked[i];
    const masks = new Uint16Array(options.length);
    const rates = new Float64Array(options.length);
    for (let j = 0; j < options.length; j++) {
      masks[j] = options[j].team.mask;
      rates[j] = options[j].score;
    }
    for (let k = Math.min(i, count - 1); k >= 0; k--) {
      const upper =
        prefix[Math.min(i + count - k, ranked.length)] - prefix[i + 1];
      if (prefix[k] + rates[0] + upper < best.score) continue;
      const next = plans[k + 1];
      const index = indices[k + 1];
      for (const plan of plans[k]) {
        const minimum = best.score - plan.score - upper;
        const used = plan.mask;
        let j = 0;
        for (; j < rates.length && rates[j] >= minimum; j++) {
          if (masks[j] & used) continue;
          const mask = used | masks[j];
          const score = plan.score + rates[j];
          const id = index?.[mask];
          if (id && score <= next[id - 1].score) continue;
          const option = options[j];
          const size = plan.size + option.team.members.length;
          const power = plan.power + option.team.power;
          const state = { mask, score, size, power, option, prev: plan };
          if (betterPlan(score, size, power, best)) best = state;
          if (!next || i === ranked.length - 1) break;
          if (id) next[id - 1] = state;
          else index[mask] = next.push(state);
        }
        budget -= j + 1;
        if (budget <= 0) break missions;
      }
    }
  }
  const result = best.teams ?? [];
  for (let p = best; p.option; p = p.prev) result.push(p.option);
  return {
    recommendations: result.sort(compareTeams).map(forecast),
    limited: budget <= 0,
  };
}

function betterPlan(score, size, power, best) {
  return (
    score > best.score ||
    (score === best.score &&
      (size < best.size || (size === best.size && power < best.power)))
  );
}

export function deriveMissionAdvisor(input) {
  const view = input?.bonusPct == null ? missionAdvisorView(input) : input;
  const { hall, library, slots } = missionCapacity(view);
  const missions = bounded(view.missions, MAX_SLOTS);
  const used = missions.length;
  const free = Math.max(0, slots - used);
  const { idle, traveling, stationed, injured } = missionRoster(view, missions);
  const taken = new Set(missions.map((m) => m?.key));
  const ranked = [];
  const bonusPct = valid(view.bonusPct, 0, 400) ? view.bonusPct : 0;
  if (
    view.founded !== false &&
    (hall == null || valid(hall, 1, MAX_LEVEL)) &&
    idle.length
  ) {
    const teams = missionTeams(idle);
    const scores = new Float64Array(1 << idle.length);
    for (const spec of bounded(view.catalog, missionKeys.size)) {
      if (
        !validSpec(spec) ||
        taken.has(spec.key) ||
        spec.unlocked !== true ||
        (valid(hall) && valid(spec.hall) && hall < spec.hall)
      )
        continue;
      const options = missionOptions(
        spec,
        teams,
        library,
        bonusPct,
        scores,
        free < 2,
      );
      if (!options.length) continue;
      taken.add(spec.key);
      ranked.push(options);
    }
    ranked.sort((a, b) => compareTeams(a[0], b[0]));
  }
  const count = Math.min(free, ranked.length, idle.length);
  const truncated =
    (Array.isArray(view.disciples) && view.disciples.length > MAX_DISCIPLES) ||
    (Array.isArray(view.catalog) && view.catalog.length > missionKeys.size);
  return {
    slots,
    used,
    free,
    available: idle.length,
    traveling,
    stationed,
    injured,
    libraryBonus: library * LIBRARY_BONUS,
    bonusPct,
    // sect.go missionInjury and manual.go reducedInjuryDuration.
    injurySeconds: Math.max(
      60,
      Math.round(
        (2 * 3600 * (100 - Math.min(80, percent(view.injuryPct)))) / 100,
      ),
    ),
    ranking: ranked.map((options) => forecast(options[0])),
    ...dispatchPlan(ranked, count, idle, truncated),
    truncated,
  };
}
