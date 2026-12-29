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

import {
  BEAST_BATTLE_BONDS,
  BEAST_KINDS as KINDS,
} from '../cave/beast_advisor';
import { BUILD_GUIDE_SLOTS } from './build_guide';

export const BEAST_SCENARIOS = ['tower', 'burst', 'sustain'];

// Heuristic points for the battlefield skills in doufa, not combat modifiers.
// Class affinities pair melee with reach/ward, spells with mana/focus and
// mobile sword builds with weapon haste/speed.
const ROLES = {
  baihu: { tower: 26, boss: 40, burst: 40, sustain: 12, affinity: 'ranger' },
  lu: { tower: 22, boss: 28, burst: 12, sustain: 40, affinity: 'mage' },
  gui: { tower: 31, boss: 37, burst: 8, sustain: 35, affinity: 'warrior' },
  que: { tower: 36, boss: 24, burst: 38, sustain: 14, affinity: 'ranger' },
  yuan: { tower: 40, boss: 22, burst: 30, sustain: 20, affinity: 'warrior' },
  hu: { tower: 34, boss: 30, burst: 34, sustain: 26, affinity: 'mage' },
};
const ELEMENT_KINDS = ['baihu', 'lu', 'gui', 'que', 'yuan'];
const list = (value) => (Array.isArray(value) ? value : []);
const validId = (id) => Number.isSafeInteger(id) && id > 0;
const validElement = (n) =>
  Number.isInteger(n) && n >= 0 && n < ELEMENT_KINDS.length;
const beastStage = (stage) =>
  Number.isInteger(stage) && stage >= 0 && stage <= 2 ? stage : 0;
const bounded = (value, max, min = 0) =>
  Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.floor(value)))
    : min;

// HeroView normally supplies the activated sets. For partial views, count
// distinct pieces in the four equipped slots, never the entire inventory.
function resonantElements(hero) {
  const summary = hero?.equip_summary;
  const active = new Set();
  for (const set of list(summary?.sets)) {
    const count = set?.count ?? set?.pieces;
    if (
      validElement(set?.element) &&
      Number.isInteger(count) &&
      count >= 2 &&
      count <= BUILD_GUIDE_SLOTS.length
    ) {
      active.add(set.element);
    }
  }
  if (active.size) return active;

  const seen = new Set();
  const counts = Array(ELEMENT_KINDS.length).fill(0);
  for (const slot of BUILD_GUIDE_SLOTS) {
    const id = hero?.equip?.[slot];
    const gear =
      summary?.equipped?.[slot] ??
      (validId(id) && list(hero.gear_bag).find((item) => item?.id === id));
    if (
      !validId(gear?.id) ||
      seen.has(gear.id) ||
      (gear.slot != null && gear.slot !== slot) ||
      !validElement(gear.element)
    )
      continue;
    seen.add(gear.id);
    counts[gear.element]++;
    if (counts[gear.element] >= 2) active.add(gear.element);
  }
  const primary = summary?.active_element ?? hero?.active_set_element;
  if (!active.size && validElement(primary)) active.add(primary);
  return active;
}

function bondProgress(goals) {
  let active = 0;
  let next = null;
  for (const goal of goals) {
    if (goal.active) active++;
    else if (!next || goal.missing < next.missing) next = goal;
  }
  const needsAll =
    next?.goal === 'collect' && next.candidates.length === next.missing;
  return {
    active,
    total: goals.length,
    next: needsAll ? { ...next, goal: 'missing' } : next,
  };
}

// The permanent combat codex counts any three elements and two distinct
// sacred species. It survives releases, unlike the live cultivation bonds.
function combatBondGoals(history, beasts, activeIds, read) {
  const dex = Object.create(null);
  for (const kind of KINDS) {
    const tier = read(history, kind);
    dex[kind] = Number.isInteger(tier) && tier >= 1 && tier <= 3 ? tier : 0;
  }
  for (const beast of beasts) {
    dex[beast.kind] = Math.max(dex[beast.kind], beast.stage + 1);
  }
  return BEAST_BATTLE_BONDS.map(({ id, target, mods, power_pct }) => {
    const tier = id === 'sage_chorus' ? 3 : 1;
    const kinds =
      tier === 3 ? KINDS : id === 'fox_aura' ? ['hu'] : ELEMENT_KINDS;
    const candidates = kinds.filter((kind) => dex[kind] < tier);
    const missing = target - (kinds.length - candidates.length);
    const active = activeIds.includes(id) || missing <= 0;
    return {
      id,
      target,
      bonus: { ...mods, power_pct },
      goal: tier === 3 ? 'sage_chorus' : 'collect',
      candidates: active ? [] : candidates,
      missing: active ? 0 : missing,
      active,
    };
  });
}

function cultivationBonds({ live, beasts, read, items }) {
  const owned = new Set(beasts.map((beast) => beast.kind));
  const goals = [];
  for (const bond of live) {
    const id = read(bond, 'id');
    const target = read(bond, 'target');
    const unlocked = read(bond, 'unlocked');
    const progress = read(bond, 'progress');
    // Legacy combat rows use active, not unlocked.
    if (
      typeof unlocked !== 'boolean' ||
      !Number.isSafeInteger(target) ||
      target <= 0 ||
      !Number.isSafeInteger(progress) ||
      progress < 0 ||
      progress > target ||
      unlocked !== (progress === target) ||
      goals.some((goal) => goal.id === id)
    )
      continue;
    const missing = target - progress;
    let candidates = [];
    let goal = id;
    if (['element_trio', 'element_full', 'fox_aura'].includes(id)) {
      candidates = [...new Set(items(read(bond, 'required_kinds')))].filter(
        (kind) => KINDS.includes(kind) && !owned.has(kind),
      );
      goal = candidates.length === missing ? 'collect' : null;
    } else if (
      !['sacred_chorus', 'awakened_echo', 'heart_companions'].includes(id)
    ) {
      continue;
    }
    goals.push({ id, goal, candidates, missing, active: unlocked });
  }
  return bondProgress(goals);
}

// An absent hatch field means hatched. A failed read must not mean that.
export function readBeastField(source, key) {
  try {
    if (source && typeof source === 'object' && Object.hasOwn(source, key))
      return source[key] ?? null;
  } catch {
    return null;
  }
}

function isArray(value) {
  try {
    return Array.isArray(value);
  } catch {
    return null;
  }
}

function record(value) {
  return value && typeof value === 'object' && isArray(value) === false
    ? value
    : null;
}

// Practice, the guide and its disclosure can reference the same rows.
// The cache lives only as long as this hero snapshot.
export function createBeastReader() {
  const cache = new WeakMap();
  function read(source, key) {
    if (!source || typeof source !== 'object') return;
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (!fields.has(key)) fields.set(key, readBeastField(source, key));
    return fields.get(key);
  }

  // Never call a view's iterator, find or includes. Actual HeroView lists
  // have at most six entries, but tolerate extra legacy and malformed rows.
  function items(source) {
    if (!isArray(source)) return [];
    const length = read(source, 'length');
    if (!Number.isSafeInteger(length) || length < 0 || length > 1024) return [];
    const values = [];
    for (let i = 0; i < length; i++) {
      const value = read(source, i);
      if (value != null) values.push(value);
    }
    return values;
  }

  return { read, items };
}

const snapshotOwners = new WeakMap();

export function isBeastSynergySnapshot(snapshot, hero) {
  return snapshotOwners.has(snapshot) && snapshotOwners.get(snapshot) === hero;
}

export function beastSynergySnapshot(
  hero,
  { read, items } = createBeastReader(),
) {
  const view = record(hero);
  const source = read(view, 'beasts');
  const history = record(read(view, 'beast_dex'));
  const bonds = record(read(view, 'beast_bonds'));
  const beasts = [];
  const eggs = [];
  const seen = new Set();
  for (const raw of items(source)) {
    const beast = record(raw);
    const id = read(beast, 'id');
    if (!validId(id) || seen.has(id)) continue;
    const kind = read(beast, 'kind');
    const hatch = read(beast, 'hatch');
    if (hatch !== undefined && (!Number.isSafeInteger(hatch) || hatch < 0))
      continue;
    // Legacy eggs can lack a species. They still occupy a garden slot.
    if (
      !KINDS.includes(kind) &&
      !(hatch > 0 && (kind === undefined || kind === ''))
    )
      continue;
    seen.add(id);
    if (hatch > 0) {
      eggs.push({ id, kind });
      continue;
    }
    beasts.push({
      id,
      kind,
      stage: beastStage(read(beast, 'stage')),
      awaken: read(beast, 'awaken'),
      bond: read(beast, 'bond'),
      source: beast,
    });
  }
  const activeIds = items(read(bonds, 'active_ids'));
  const snapshot = Object.freeze({
    available: !!(history || bonds || isArray(source)),
    beasts,
    eggs,
    bonds,
    read,
    items,
    live: items(read(bonds, 'bonds')).map(record).filter(Boolean),
    combat: combatBondGoals(history, beasts, activeIds, read),
  });
  snapshotOwners.set(snapshot, hero);
  return snapshot;
}

export function evaluateBeastSynergy(
  hero,
  scenario = 'tower',
  snapshot = beastSynergySnapshot(hero),
) {
  if (!BEAST_SCENARIOS.includes(scenario)) scenario = 'tower';
  const { beasts, eggs, read } = snapshot;
  const hasEggs = eggs.length > 0;
  const patrols = new Set(
    snapshot.items(read(hero, 'beast_patrols')).map((p) => read(p, 'beast_id')),
  );
  const combat = bondProgress(snapshot.combat);
  const cultivation = cultivationBonds(snapshot);
  const sets = resonantElements(hero);
  const foxSet = ELEMENT_KINDS.findIndex((_, element) => sets.has(element));
  const tower = hero?.tower;
  const preview = tower?.next_floor;
  let floor = null;
  if (tower?.unlocked === true || tower?.unlocked == null) {
    if (Number.isSafeInteger(preview?.floor) && preview.floor > 0)
      floor = preview.floor;
    else if (
      Number.isSafeInteger(tower?.floor) &&
      tower.floor >= 0 &&
      tower.floor < Number.MAX_SAFE_INTEGER
    )
      floor = tower.floor + 1;
  }
  const boss =
    floor !== null &&
    (preview?.floor === floor && typeof preview.boss === 'boolean'
      ? preview.boss
      : floor % 5 === 0);
  const realm =
    Number.isInteger(hero?.realm) && hero.realm >= 0 && hero.realm <= 6
      ? hero.realm
      : null;
  // Each five-floor band beyond the hero's realm shifts two fit points
  // towards healing and shielding. Cap the adjustment at eight.
  const pressure =
    scenario === 'tower' && floor !== null && realm !== null
      ? bounded((Math.ceil(floor / 5) - realm) * 2, 8)
      : 0;

  const ranked = beasts.map((beast) => {
    const { id, kind, source, stage } = beast;
    const resonanceFlag = read(source, 'resonance');
    const name = read(source, 'name');
    const skillCd = read(source, 'skill_cd');
    const role = ROLES[kind];
    const element = ELEMENT_KINDS.indexOf(kind);
    const matchingSet = element < 0 ? foxSet : element;
    const patrolling = patrols.has(id);
    const current = id === hero.beast_out && !patrolling;
    let resonance = sets.has(matchingSet);
    if (typeof resonanceFlag === 'boolean') resonance = resonanceFlag;
    else if (current && typeof hero.beast_resonance === 'boolean')
      resonance = hero.beast_resonance;
    const aptitude = bounded(read(source, 'aptitude'), 5, 1);
    const level = bounded(read(source, 'level'), 30, 1);
    const awaken = stage === 2 ? bounded(beast.awaken, 3) : 0;
    const bond = bounded(beast.bond, 100);
    const guarding = kind === 'lu' || kind === 'gui';
    const baseFit = scenario === 'tower' && boss ? role.boss : role[scenario];
    // 40 scene + 36 growth + 12 resonance + 8 class + 4 permanent bonds.
    const fit = bounded(baseFit + (guarding ? pressure : -pressure), 40);
    const growth = Math.round(
      stage * 4 + aptitude * 2 + level / 5 + awaken * 2 + bond * 0.06,
    );
    const style = hero.class === role.affinity ? 8 : 0;
    const gear = resonance ? 12 : 0;
    return {
      id,
      kind,
      name: typeof name === 'string' ? name.trim() : '',
      stage,
      stars: stage + 1,
      aptitude,
      level,
      awaken,
      bond,
      element,
      matchingSet,
      resonance,
      // BeastSkillCooldownTicks ranges from 300 to 210 ticks in steps of 30.
      skillCd: [300, 270, 240, 210].includes(skillCd) ? skillCd : undefined,
      patrolling,
      current,
      points: { fit, growth, gear, style, bonds: combat.active },
      score: fit + growth + gear + style + combat.active,
    };
  });
  ranked.sort(
    (a, b) =>
      b.score - a.score || Number(b.current) - Number(a.current) || a.id - b.id,
  );
  const top = ranked.find((b) => !b.patrolling) ?? null;
  const current = ranked.find((b) => b.current) ?? null;
  return {
    scenario,
    realm,
    floor,
    boss,
    pressure,
    combat,
    cultivation,
    ranked,
    top,
    current,
    isBest: Boolean(top && top === current),
    gap: current ? top.score - current.score : null,
    hasEggs,
  };
}
