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

import { RESOURCES } from './text';
import { validDiscipleName } from './mission_advisor';

// pkg/wendao/expedition.go — ExpeditionSites. The picker and advisor share
// these defaults for older snapshots without the full site specifications.
const DEFAULT_SITES = [
  {
    key: 'ember_ruin',
    min_hall: 3,
    min_realm: 1,
    power: 85,
    stage_loot: { stone: 180, herb: 90, ore: 60, rep: 15 },
    stage_essence: 12,
    clear_bonus: { stone: 260, herb: 130, ore: 90, rep: 25 },
    clear_essence: 18,
    rare_pool: 'zhuguo',
    rare_pct: 25,
  },
  {
    key: 'frost_palace',
    min_hall: 4,
    min_realm: 2,
    power: 240,
    stage_loot: { stone: 360, herb: 180, ore: 120, rep: 30 },
    stage_essence: 24,
    clear_bonus: { stone: 520, herb: 260, ore: 180, rep: 45 },
    clear_essence: 32,
    rare_pool: 'lingzhi',
    rare_pct: 30,
  },
  {
    key: 'star_isle',
    min_hall: 5,
    min_realm: 3,
    power: 680,
    stage_loot: { stone: 640, herb: 320, ore: 240, rep: 50 },
    stage_essence: 40,
    clear_bonus: { stone: 920, herb: 460, ore: 360, rep: 75 },
    clear_essence: 55,
    rare_pool: 'lotus',
    rare_pct: 35,
  },
];

// content.go (MaxBuildingLevel, BuildingOrder, MaxRealm), sect.go (Cap,
// MissionSlots), officers.go (OfficerPosts), expedition.go (ExpeditionRulesOf).
const MAX_HALL = 10;
const MAX_DISCIPLES = 2 + MAX_HALL;
const BUILDING_COUNT = 6;
const MAX_OFFICERS = 4;
const MAX_MISSIONS = 1 + Math.floor(MAX_HALL / 3);
const MIN_TEAM = 2;
const MAX_TEAM = 3;
const DAILY_LIMIT = 2;
const DIFFICULTY = [1, 1.25, 1.55];
const REWARD = [1, 1.25, 1.5];
const BOLD_MULTIPLIER = 1.6;
const MIN_BOLD = 20;
const MAX_BOLD = 90;
const MIN_STEADY = 75;
const MAX_STEADY = 98;
// Keep the weighted payout for three wins and the chest within safe integers.
const RUN_WEIGHT = 100 ** DIFFICULTY.length;
const MAX_AMOUNT = Math.floor(
  Number.MAX_SAFE_INTEGER /
    RUN_WEIGHT /
    (1 + REWARD.length * Math.ceil(Math.max(...REWARD) * BOLD_MULTIPLIER)),
);
const LOOT = [...RESOURCES, 'essence'];
const valid = (n, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
const bounded = (items, limit) =>
  Array.isArray(items) ? items.slice(0, limit) : [];
const invalidList = (list, limit) =>
  list != null && (!Array.isArray(list) || list.length > limit);
const validPower = (n) =>
  valid(n, 1, Math.floor(Number.MAX_SAFE_INTEGER / MAX_TEAM));

// Keep only snapshot references and scalars. Empty outpost fallbacks are
// allocated by the parent on each render and must not cross React.memo.
export function expeditionAdvisorView(sect, occupied) {
  const exp = sect?.expedition;
  const hall = bounded(sect?.buildings, BUILDING_COUNT).find(
    (b) => b?.key === 'hall',
  )?.level;
  const unavailable = exp?.busy ?? occupied;
  return {
    founded: sect?.founded,
    hall,
    snapshotAt: sect?.now,
    disciples: sect?.disciples,
    missions: sect?.missions,
    officers: sect?.officers,
    occupied:
      Array.isArray(unavailable) && !unavailable.length
        ? undefined
        : unavailable,
    sites: exp?.sites,
    active: exp?.active,
    runsToday: exp?.runs_today ?? 0,
    legacy: exp == null,
    invalid:
      (exp != null && (typeof exp !== 'object' || Array.isArray(exp))) ||
      (exp?.min_team ?? MIN_TEAM) !== MIN_TEAM ||
      (exp?.max_team ?? MAX_TEAM) !== MAX_TEAM ||
      (exp?.max_stage ?? DIFFICULTY.length) !== DIFFICULTY.length ||
      (exp?.daily_limit ?? DAILY_LIMIT) !== DAILY_LIMIT ||
      (hall != null && !valid(hall, 0, MAX_HALL)) ||
      (sect?.founded != null && typeof sect.founded !== 'boolean') ||
      invalidList(sect?.buildings, BUILDING_COUNT),
  };
}

// Respect the supplied loot table. Only fill omitted fields on a known
// route, never turn a malformed reward or gate into a valid estimate.
function expeditionSites(view, hall, founded) {
  const supplied = bounded(view.sites, DEFAULT_SITES.length);
  const sites = [];
  for (const spec of DEFAULT_SITES) {
    const entry = supplied.find((s) => s?.key === spec.key);
    if (supplied.length && !entry) continue;
    const site = {
      key: spec.key,
      min_hall: entry?.min_hall ?? spec.min_hall,
      min_realm: entry?.min_realm ?? spec.min_realm,
      power: entry?.power ?? spec.power,
      stage_essence: entry?.stage_essence ?? spec.stage_essence,
      clear_essence: entry?.clear_essence ?? spec.clear_essence,
      rare_pool: entry?.rare_pool ?? spec.rare_pool,
      rare_pct: entry?.rare_pct ?? spec.rare_pct,
      stage_loot: {},
      clear_bonus: {},
    };
    if (
      site.min_hall !== spec.min_hall ||
      site.min_realm !== spec.min_realm ||
      site.rare_pool !== spec.rare_pool ||
      !valid(site.rare_pct, 0, 100) ||
      !validPower(site.power) ||
      !valid(site.stage_essence, 1, MAX_AMOUNT) ||
      !valid(site.clear_essence, 0, MAX_AMOUNT)
    )
      continue;
    let validLoot = true;
    for (const field of ['stage_loot', 'clear_bonus']) {
      const cost = entry?.[field];
      if (cost != null && (typeof cost !== 'object' || Array.isArray(cost)))
        validLoot = false;
      for (const key of RESOURCES) {
        const amount = cost?.[key] ?? spec[field][key];
        if (!valid(amount, 0, MAX_AMOUNT)) validLoot = false;
        site[field][key] = amount;
      }
    }
    if (!validLoot) continue;
    const unlocked = entry?.unlocked ?? (view.legacy && hall >= site.min_hall);
    site.unlocked =
      founded && (hall == null || hall >= site.min_hall) && unlocked === true;
    sites.push(site);
  }
  return sites;
}

// Static picker data only. No team search or reward projections here.
export function expeditionBoard(view) {
  const { occupied } = view;
  const hall = valid(view.hall, 0, MAX_HALL) ? view.hall : null;
  const founded =
    hall !== 0 &&
    (view.founded ?? (hall > 0 || Array.isArray(view.sites))) === true;
  const sites = expeditionSites(view, hall, founded);
  const slot = bounded(view.officers, MAX_OFFICERS).find(
    (s) => s?.post === 'guardian' && s.active === true,
  );
  const guardian = valid(slot?.disciple_id, 1) ? slot.disciple_id : null;
  const unavailable = new Set(bounded(occupied, MAX_DISCIPLES));
  const active = expeditionRun(view.active);
  for (const id of active?.team ?? []) unavailable.add(id);
  // Disciple.home reads Mission directly. A stale mission list must not
  // override an explicit zero. Use the list only for compact rosters.
  const missions = bounded(view.missions, MAX_MISSIONS);
  const onMission = new Set();
  for (const mission of missions) {
    for (const id of bounded(mission?.team, MAX_TEAM)) onMission.add(id);
  }
  const unsafe =
    invalidList(occupied, MAX_DISCIPLES) ||
    invalidList(view.disciples, MAX_DISCIPLES) ||
    invalidList(view.missions, MAX_MISSIONS) ||
    missions.some((m) => invalidList(m?.team, MAX_TEAM));
  const seen = new Set();
  const disciples = [];
  for (const d of bounded(view.disciples, MAX_DISCIPLES)) {
    if (!valid(d?.id, 1) || seen.has(d.id)) continue;
    seen.add(d.id);
    const power = d.combat_power ?? d.power;
    disciples.push({
      id: d.id,
      name: validDiscipleName(d.name) ? d.name : null,
      realm: valid(d.realm, 0, 6) ? d.realm : null,
      layer: valid(d.layer, 1, 9) ? d.layer : null,
      charm: valid(d.charm, 1, 3) ? d.charm : 0,
      element: valid(d.element, 0, 4) ? d.element : null,
      lucky: d.trait === 'lucky',
      power: validPower(power) ? power : null,
      withoutGuardian: validPower(d.power_without_guardian)
        ? d.power_without_guardian
        : null,
      injured: valid(d.injured ?? 0) ? (d.injured ?? 0) : null,
      away:
        unsafe ||
        unavailable.has(d.id) ||
        (d.mission == null ? onMission.has(d.id) : d.mission !== 0) ||
        (d.outpost ?? 0) !== 0,
    });
  }
  const runsToday = valid(view.runsToday) ? view.runsToday : null;
  return {
    hall,
    founded,
    active,
    sites,
    disciples,
    guardian,
    runsToday,
    minTeam: MIN_TEAM,
    maxTeam: MAX_TEAM,
    maxStage: DIFFICULTY.length,
    dailyLimit: DAILY_LIMIT,
    limitReached: runsToday == null || runsToday >= DAILY_LIMIT,
    incomplete:
      unsafe ||
      view.invalid ||
      runsToday == null ||
      !sites.length ||
      invalidList(view.sites, DEFAULT_SITES.length) ||
      invalidList(view.officers, MAX_OFFICERS),
  };
}

// Bound the active snapshot before the picker renders its stepper, log
// and chips. Keep the server's run token and stage for the existing guards.
export function expeditionRun(raw) {
  if (raw == null) return null;
  const site = DEFAULT_SITES.find((s) => s.key === raw.site);
  const loot = {};
  for (const key of RESOURCES) {
    if (valid(raw.loot?.[key], 1)) loot[key] = raw.loot[key];
  }
  return {
    site: site?.key,
    stage: valid(raw.stage, 1, DIFFICULTY.length) ? raw.stage : null,
    run_id: raw.run_id,
    team: [...new Set(bounded(raw.team, MAX_TEAM))].filter((id) =>
      valid(id, 1),
    ),
    log: bounded(raw.log, DIFFICULTY.length).filter(
      (entry) =>
        typeof entry === 'string' &&
        /^s[1-3]_(bold_win|bold_fail|steady_win|steady_rough)$/.test(entry),
    ),
    loot,
    essence: valid(raw.essence, 1) ? raw.essence : 0,
    rare: site && raw.rare === site.rare_pool ? raw.rare : null,
    team_power: valid(raw.team_power, 1) ? raw.team_power : '—',
    stage_power: valid(raw.stage_power, 1) ? raw.stage_power : '—',
    bold_chance: valid(raw.bold_chance, MIN_BOLD, MAX_BOLD)
      ? raw.bold_chance
      : '—',
    steady_chance: valid(raw.steady_chance, MIN_STEADY, MAX_STEADY)
      ? raw.steady_chance
      : '—',
  };
}

export function expeditionPower(d, guardianInTeam) {
  return guardianInTeam ? d.withoutGuardian : d.power;
}

// The guardian never fights with their own bonus. The other disciples
// need both powers only if the guardian can also stay home.
export function canRankExpeditionTeam(eligible, guardian) {
  if (eligible.length < MIN_TEAM) return false;
  const canJoin = eligible.some((d) => d.id === guardian);
  if (canJoin && eligible.some((d) => d.withoutGuardian == null)) return false;
  if (canJoin && eligible.length === MIN_TEAM) return true;
  return eligible.every((d) => d.id === guardian || d.power != null);
}

// expeditionStagePower and ExpeditionChances round separately.
export function expeditionChances(power, stagePower, lucky) {
  if (
    !valid(power) ||
    !Number.isSafeInteger(stagePower) ||
    !valid(lucky, 0, MAX_TEAM)
  )
    return null;
  const ratio = power / Math.max(1, stagePower);
  return {
    bold: Math.min(
      Math.max(Math.round(62 * ratio) + lucky * 4, MIN_BOLD),
      MAX_BOLD,
    ),
    steady: Math.min(
      Math.max(Math.round(72 + 20 * ratio) + lucky * 3, MIN_STEADY),
      MAX_STEADY,
    ),
  };
}

// With an active guardian there are exactly two additive cases. For each,
// fill the remaining slots with the highest powers in that case. This also
// compares a pair without the guardian against a trio that loses the buff.
export function strongestExpeditionTeam(eligible, guardian) {
  if (!canRankExpeditionTeam(eligible, guardian)) return null;
  const officer = eligible.find((d) => d.id === guardian);
  const others = eligible.filter((d) => d.id !== guardian);
  let best = null;
  for (const withGuardian of officer ? [false, true] : [false]) {
    if (!withGuardian && others.length < MIN_TEAM) continue;
    const powerOf = (d) => expeditionPower(d, withGuardian);
    others.sort(
      (a, b) => powerOf(b) - powerOf(a) || b.lucky - a.lucky || a.id - b.id,
    );
    const members = withGuardian
      ? [officer, ...others.slice(0, MAX_TEAM - 1)]
      : others.slice(0, MAX_TEAM);
    const power = members.reduce((sum, d) => sum + powerOf(d), 0);
    const lucky = members.filter((d) => d.lucky).length;
    if (
      !best ||
      power > best.power ||
      (power === best.power && lucky > best.lucky)
    ) {
      best = { members, power, lucky, withGuardian };
    }
  }
  return best;
}

// expeditionStep, content.go Cost.scale. Model one fixed tactic for all
// three stages at snapshot power. Bold failure pays half the *previous*
// stash, loses the rare and ends the run. Steady always reaches the chest.
function expeditionOutcomes(site, team) {
  // Use integer weights until the final division. Multiplying decimal odds
  // directly can turn 90% × 85% × 69% into 52.784999…% at display time.
  const stash = { stone: 0, herb: 0, ore: 0, rep: 0, essence: 0 };
  const steady = { ...stash, clear: 1 };
  const bold = { ...stash };
  let remaining = RUN_WEIGHT;
  // Include the chest's final roll in both no-drop weights.
  let noSteadyRare = 100 - site.rare_pct;
  let noBoldRare = 100 - site.rare_pct;
  const stages = DIFFICULTY.map((difficulty, i) => {
    const power = Math.max(1, Math.round(site.power * difficulty));
    const chances = expeditionChances(team.power, power, team.lucky);
    const failed = (remaining / 100) * (100 - chances.bold);
    for (const key of LOOT) {
      const essence = key === 'essence';
      const base = essence ? site.stage_essence : site.stage_loot[key];
      const amount = Math.round(base * REWARD[i]);
      const half = essence
        ? Math.max(1, Math.floor(amount / 2))
        : Math.round(amount / 2);
      steady[key] += chances.steady * amount + (100 - chances.steady) * half;
      const retreat = essence
        ? Math.floor(stash[key] / 2)
        : Math.round(stash[key] / 2);
      bold[key] += failed * retreat;
      stash[key] += Math.round(amount * BOLD_MULTIPLIER);
    }
    remaining -= failed;
    noSteadyRare *= 100 * 100 - chances.steady * site.rare_pct;
    noBoldRare *= 100 - Math.min(site.rare_pct + 15, 95);
    return { power, ...chances };
  });
  for (const key of LOOT) {
    const chest =
      key === 'essence' ? site.clear_essence : site.clear_bonus[key];
    steady[key] = (steady[key] + 100 * chest) / 100;
    bold[key] = (bold[key] + remaining * (stash[key] + chest)) / RUN_WEIGHT;
  }
  bold.clear = remaining / RUN_WEIGHT;
  // Three stage rolls, three rare rolls and one chest roll. A failed
  // assault forfeits the rare, so only full clears can bring it home.
  const rareWeight = RUN_WEIGHT * RUN_WEIGHT * 100;
  steady.rare = (rareWeight - noSteadyRare) / rareWeight;
  bold.rare = (remaining * (RUN_WEIGHT * 100 - noBoldRare)) / rareWeight;
  return { stages, steady, bold };
}

export function deriveExpeditionAdvisor(input) {
  const view =
    input && Object.hasOwn(input, 'snapshotAt')
      ? input
      : expeditionAdvisorView(input?.sect ?? input, input?.occupied);
  const board = expeditionBoard(view);
  const {
    hall,
    founded,
    active,
    disciples,
    guardian,
    sites,
    limitReached,
    minTeam,
  } = board;
  const at = valid(view.snapshotAt) ? view.snapshotAt : 0;
  const idle = disciples.filter(
    (d) => founded && !d.away && d.injured != null && d.injured <= at,
  );
  const incomplete =
    board.incomplete ||
    (view.snapshotAt != null && !valid(view.snapshotAt)) ||
    (view.founded == null && hall == null && !view.sites);
  const routes = sites.map((site) => {
    const eligible = idle.filter((d) => d.realm >= site.min_realm);
    const team = strongestExpeditionTeam(eligible, guardian);
    const hallGap = hall == null ? null : Math.max(0, site.min_hall - hall);
    const missing = Math.max(0, minTeam - eligible.length);
    return {
      site,
      hallGap,
      missing,
      eligible: eligible.length,
      team,
      ready:
        site.unlocked &&
        !missing &&
        !incomplete &&
        !limitReached &&
        active == null,
      powerGap: team && Math.max(0, site.power - team.power),
      outcomes: team && expeditionOutcomes(site, team),
    };
  });
  // Highest available hall tier. Reference power affects odds only.
  const recommendation = routes.filter((r) => r.ready).at(-1) ?? null;
  const next = routes.find((r) => !r.site.unlocked || r.missing) ?? null;
  return {
    founded,
    hall,
    incomplete,
    limitReached,
    routes,
    recommendation,
    next,
    idle: idle.length,
    minTeam,
    maxTeam: board.maxTeam,
    active: active != null,
    activeSite: active?.site,
    stage: active?.stage,
  };
}
