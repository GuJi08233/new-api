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

import { inventoryState, PRODUCED_RESOURCE_KEYS as keys } from './sect_economy';

// pkg/wendao/outpost.go, outpostRate. Region 0 is the main sect.
// Unlike patrols, neither element, talent nor layer changes production.
const BASE = [
  null,
  { stone: 16, herb: 6, ore: 12 },
  { stone: 20, herb: 8, ore: 16 },
  { stone: 24, herb: 20, ore: 8 },
  { stone: 30, herb: 10, ore: 20 },
  { stone: 38, herb: 16, ore: 26 },
];
const YIELD_PCT = [0, 100, 135, 175];
const OFFLINE_SECONDS = 12 * 3600;
const list = (value) => (Array.isArray(value) ? value : []);
const valid = (value, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= min && value <= max;
const rate = (value, fallback = 0) =>
  Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER
    ? value
    : fallback;
const emptyRates = () => ({ stone: 0, herb: 0, ore: 0 });

// Only pass snapshot fields across the memo boundary. No live clock, actions
// or freshly allocated defaults. "occupied" is a list of disciple IDs.
export function outpostAdvisorView(input) {
  const sect = input?.sect;
  const outposts = input?.outposts;
  return {
    founded: sect?.founded,
    snapshotAt: sect?.now,
    res: sect?.res,
    rates: sect?.rates,
    buildings: sect?.buildings,
    disciples: sect?.disciples,
    expeditionTeam: sect?.expedition?.active?.team,
    expeditionBusy: sect?.expedition?.busy,
    occupied: input?.occupied ?? input?.lineage?.busy,
    busy: outposts?.busy,
    regions: outposts?.regions,
    minRealm: outposts?.min_realm,
    total: outposts?.total,
    allianceLevel: sect?.alliance_level,
    arrayPct: sect?.grand_array?.bonus?.outpost_pct,
    buildingPct: sect?.grand_array?.bonus?.stone_ore_pct,
    herbPct: sect?.grand_array?.bonus?.herb_prod_pct,
    manualPct: sect?.manual_bonuses?.prod_pct,
  };
}

function yieldFactor(d, levelMultiplier = 1) {
  const base = (1 + 0.25 * d.realm) * levelMultiplier;
  return d.trait === 'clever' ? base * 1.3 : base;
}

function contribution(d, post, alliance, arrayMultiplier) {
  const bonus = yieldFactor(d, post.multiplier) * alliance * arrayMultiplier;
  const base = BASE[post.region];
  return {
    stone: base.stone * bonus,
    herb: base.herb * bonus,
    ore: base.ore * bonus,
  };
}

const productive = (d, at) =>
  d?.mission === 0 && valid(d.injured, 0, at) && valid(d.realm, 0, 6);

const safeProduct = (...values) => {
  let result = 1;
  for (const value of values) {
    result *= Number.isFinite(value) ? value : 0;
    if (!Number.isFinite(result) || result < 0) return 0;
  }
  return result;
};

const building = (view, key) =>
  list(view.buildings).find((entry) => entry?.key === key) || null;

const buildingRate = (view, key, resource) => {
  const field = resource === 'stone' ? 'stone_h' : `${resource}_h`;
  return rate(building(view, key)?.current?.[field]);
};

const workerFactor = (d) =>
  safeProduct(0.2 + 0.1 * d.realm, d.trait === 'clever' ? 1.3 : 1);

const mainWorkerLoss = (d, view, alliance) => {
  if (!d || !productive(d, Number.MAX_SAFE_INTEGER)) return emptyRates();
  const factor = workerFactor(d);
  const manual = 1 + rate(view.manualPct) / 100;
  const stoneOre = safeProduct(1 + rate(view.buildingPct) / 100, manual);
  const herb = safeProduct(1 + rate(view.herbPct) / 100, manual);
  const result = emptyRates();
  if (d.job === 'array')
    result.stone = safeProduct(
      buildingRate(view, 'array', 'stone'),
      factor,
      alliance,
      stoneOre,
    );
  if (d.job === 'field')
    result.herb = safeProduct(
      buildingRate(view, 'field', 'herb'),
      factor,
      alliance,
      herb,
    );
  if (d.job === 'mine')
    result.ore = safeProduct(
      buildingRate(view, 'mine', 'ore'),
      factor,
      alliance,
      stoneOre,
    );
  return result;
};

const inferAlliance = (actual, base) => {
  if (base <= 0 || actual <= 0) return null;
  const level = (actual / base - 1) / 0.03;
  const rounded = Math.round(level);
  return valid(rounded, 0, 5) && Math.abs(level - rounded) < 1e-8
    ? 1 + 0.03 * rounded
    : null;
};

// Sect.View omits AllianceLevel. Recover its discrete 0..5 value from a
// producing outpost, or from any non-zero main-sect resource component.
function allianceMultiplier(view, posts, disciples, at, arrayMultiplier) {
  if (valid(view.allianceLevel, 0, 5)) return 1 + 0.03 * view.allianceLevel;
  const outpostBase = emptyRates();
  const outpostActual = emptyRates();
  for (const post of posts) {
    for (const key of keys) outpostActual[key] += rate(post.rate?.[key]);
    for (const id of post.members) {
      const d = disciples.get(id);
      if (productive(d, at))
        for (const key of keys)
          outpostBase[key] += contribution(d, post, 1, arrayMultiplier)[key];
    }
  }
  for (const key of keys) {
    if (view.total?.[key] !== undefined)
      outpostActual[key] = rate(view.total[key]);
    const inferred = inferAlliance(outpostActual[key], outpostBase[key]);
    if (inferred !== null) return inferred;
  }
  const workers = { array: 0, field: 0, mine: 0 };
  for (const d of disciples.values()) {
    if (!productive(d, at) || d.outpost) continue;
    if (Object.prototype.hasOwnProperty.call(workers, d.job))
      workers[d.job] += workerFactor(d);
  }
  const mainBase = {
    stone:
      buildingRate(view, 'hall', 'stone') +
      safeProduct(buildingRate(view, 'array', 'stone'), 1 + workers.array),
    herb: safeProduct(buildingRate(view, 'field', 'herb'), 1 + workers.field),
    ore: safeProduct(buildingRate(view, 'mine', 'ore'), 1 + workers.mine),
  };
  const mainMultiplier = {
    stone: safeProduct(
      1 + rate(view.buildingPct) / 100,
      1 + rate(view.manualPct) / 100,
    ),
    herb: safeProduct(
      1 + rate(view.herbPct) / 100,
      1 + rate(view.manualPct) / 100,
    ),
    ore: safeProduct(
      1 + rate(view.buildingPct) / 100,
      1 + rate(view.manualPct) / 100,
    ),
  };
  for (const key of keys) {
    const actual = Math.max(0, rate(view.rates?.[key]) - outpostActual[key]);
    const inferred = inferAlliance(
      actual,
      safeProduct(mainBase[key], mainMultiplier[key]),
    );
    if (inferred !== null) return inferred;
  }
  return 1;
}

// Each row is one outpost, each column one candidate. The bit mask prevents
// reusing a disciple, and the move count limits the report to its top three.
function bestAssignments(rows) {
  let plans = [{ gain: 0, moves: [], used: new Set() }];
  for (const choices of rows) {
    const nextPlans = new Map();
    const keep = (plan) => {
      const key = [...plan.used].sort((a, b) => a - b).join(',');
      const previous = nextPlans.get(key);
      if (!previous || plan.gain > previous.gain + 1e-9)
        nextPlans.set(key, plan);
    };
    for (const plan of plans) {
      keep(plan);
      if (plan.moves.length >= 3) continue;
      for (const move of choices) {
        if (move.gain <= 1e-9 || plan.used.has(move.disciple.id)) continue;
        const used = new Set(plan.used);
        used.add(move.disciple.id);
        keep({
          gain: plan.gain + move.gain,
          moves: [...plan.moves, move],
          used,
        });
      }
    }
    plans = [...nextPlans.values()];
  }
  const best = plans.reduce((a, b) => (b.gain > a.gain ? b : a));
  return best.moves.sort(
    (a, b) =>
      b.gain - a.gain || a.region - b.region || a.disciple.id - b.disciple.id,
  );
}

export function deriveOutpostAdvisor(input, asOf = input?.now) {
  const view =
    input?.sect || input?.outposts ? outpostAdvisorView(input) : (input ?? {});
  const founded = view.founded === true;
  const at = valid(view.snapshotAt) ? view.snapshotAt : valid(asOf) ? asOf : 0;
  const now = valid(asOf, at) ? asOf : at;
  const elapsed = Math.min(now - at, OFFLINE_SECONDS);
  const total = emptyRates();
  const pending = emptyRates();
  const posts = [];
  const report = {
    founded,
    posts,
    total,
    pending,
    elapsed,
    vacancies: 0,
    available: 0,
    resources: [],
    recommendations: [],
  };
  if (!founded) return report;

  const disciples = new Map();
  for (const d of list(view.disciples)) {
    if (valid(d?.id, 1) && !disciples.has(d.id)) disciples.set(d.id, d);
  }
  const occupied = new Set([
    ...list(view.busy),
    ...list(view.occupied),
    ...list(view.expeditionBusy),
    ...list(view.expeditionTeam),
  ]);
  for (const entry of list(view.regions)) {
    const region = entry?.region;
    if (
      entry?.built !== true ||
      !valid(region, 1, 5) ||
      posts.some((p) => p.region === region)
    )
      continue;
    // Level zero is a legacy level-one outpost. All known residents take a
    // slot, even if injured. The disciple record remains authoritative.
    const level = valid(entry.level, 1, 3) ? entry.level : 1;
    const slots = valid(entry.slots, 1, 4) ? entry.slots : 1 + level;
    const members = new Set();
    for (const d of disciples.values()) {
      if (d.outpost === region) members.add(d.id);
    }
    for (const id of members) occupied.add(id);
    const vacancies = Math.max(0, slots - members.size);
    report.vacancies += vacancies;
    posts.push({
      region,
      members: [...members],
      vacancies,
      rate: entry.rate,
      multiplier: YIELD_PCT[level] / 100,
    });
  }
  if (!posts.length) return report;

  const arrayMultiplier =
    1 + (valid(view.arrayPct, 0, 20) ? view.arrayPct : 0) / 100;
  const alliance = allianceMultiplier(
    view,
    posts,
    disciples,
    at,
    arrayMultiplier,
  );
  // Sect.Tick already settled through View.now. There is no collect action or
  // private warehouse. Only estimate the subsequent fractional contribution
  // in the last 12 hours, resuming an injured resident at the recovery time.
  const startingRates = emptyRates();
  const recoveredRates = emptyRates();
  const recoveredPending = emptyRates();
  for (const post of posts) {
    const calculated = emptyRates();
    const recovered = emptyRates();
    for (const id of post.members) {
      const d = disciples.get(id);
      if (!productive(d, now)) continue;
      const part = contribution(d, post, alliance, arrayMultiplier);
      for (const key of keys) {
        if (d.injured <= at) calculated[key] += part[key];
        else {
          recovered[key] += part[key];
          const recoveredAmount =
            part[key] * (Math.min(elapsed, now - d.injured) / 3600);
          pending[key] += recoveredAmount;
          recoveredPending[key] += recoveredAmount;
        }
      }
    }
    const current = emptyRates();
    for (const key of keys) {
      const starting = rate(post.rate?.[key], calculated[key]);
      startingRates[key] += starting;
      recoveredRates[key] += recovered[key];
      current[key] = starting + recovered[key];
    }
    post.rate = current;
  }
  const recoveredMainPending = emptyRates();
  for (const d of disciples.values()) {
    if (
      (d.outpost !== undefined && d.outpost !== 0) ||
      d.mission !== 0 ||
      !valid(d.injured, 0, now) ||
      d.injured <= at
    )
      continue;
    const recovered = mainWorkerLoss(d, view, alliance);
    const hours = (now - d.injured) / 3600;
    for (const key of keys) recoveredMainPending[key] += recovered[key] * hours;
  }
  report.resources = keys.map((key) => {
    // OutpostView.total is authoritative at snapshot time. Sect.View.rates
    // already includes it, so only add production resumed after that snapshot.
    const initial = rate(view.total?.[key], startingRates[key]);
    total[key] = initial + recoveredRates[key];
    pending[key] += initial * (elapsed / 3600);
    const state = inventoryState(
      { res: view.res },
      key,
      rate(view.rates?.[key], initial) + recoveredRates[key],
    );
    // Main-sect production shares the same storehouse. Once the whole-sect
    // rate fills the remaining capacity, only the same fraction of outpost
    // production can be retained.
    const missing = Math.max(0, state.capacity - state.stock);
    const snapshotRate = rate(view.rates?.[key], initial);
    const totalProduced =
      snapshotRate * (elapsed / 3600) +
      recoveredPending[key] +
      recoveredMainPending[key];
    if (totalProduced > 0 && Number.isFinite(totalProduced)) {
      pending[key] *= Math.min(1, missing / totalProduced);
    } else {
      pending[key] = Math.min(pending[key], missing);
    }
    return {
      ...state,
      regions: posts.filter((p) => p.rate[key] > 0).map((p) => p.region),
    };
  });

  // home(now): mission is an ID, not an index. Zero alone is idle, -1 is
  // ExpeditionMissionMarker. Home workers and officers can be stationed.
  const minRealm = valid(view.minRealm, 1, 6) ? view.minRealm : 1;
  const candidates = [...disciples.values()].filter(
    (d) =>
      productive(d, now) &&
      d.realm >= minRealm &&
      (d.outpost === undefined || d.outpost === 0) &&
      !occupied.has(d.id),
  );
  report.available = candidates.length;
  if (!candidates.length || report.resources.every((r) => r.full))
    return report;

  // Keep every eligible disciple in the assignment search. A main-sect
  // worker can lose more production than a higher-ranked idle disciple, so a
  // gross-yield-only top-three shortlist is not safe.
  candidates.sort((a, b) => yieldFactor(b) - yieldFactor(a) || a.id - b.id);
  const rows = [];
  for (const post of posts) {
    // A report contains at most one move for a given outpost. One vacancy is
    // enough to represent all equivalent empty slots, while each resident is
    // a distinct replacement option.
    const slots = post.vacancies > 0 ? [null] : [];
    for (const id of post.members) {
      const d = disciples.get(id);
      if (d && valid(d.realm, 0, 6)) slots.push(d);
    }
    const choices = [];
    for (const resident of slots) {
      const before = productive(resident, now)
        ? contribution(resident, post, alliance, arrayMultiplier)
        : emptyRates();
      for (const disciple of candidates) {
        const delta = contribution(disciple, post, alliance, arrayMultiplier);
        const lost = mainWorkerLoss(disciple, view, alliance);
        let gain = 0;
        // Go reports gross rates even at capacity. Count the net change after
        // replacing the resident and removing any home-sect worker output.
        for (const { key, full } of report.resources) {
          delta[key] -= before[key] + lost[key];
          if (!full) gain += delta[key];
        }
        choices.push({ region: post.region, disciple, resident, delta, gain });
      }
    }
    if (choices.length) rows.push(choices);
  }
  report.recommendations = bestAssignments(rows);
  return report;
}
