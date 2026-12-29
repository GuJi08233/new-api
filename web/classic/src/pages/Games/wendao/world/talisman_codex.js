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

import { gearAffixWeight } from '../cave/text';
import { content, skillOf } from '../doufa/engine';

// pkg/wendao/forge.go: a short rule response is not a lower level cap.
export const MAX_REFINE = 10;
const EMPTY = Object.freeze([]);
const MAX_SNAPSHOT_ROWS = 4096;

// A missing compact-map entry has a default. A broken accessor does not.
function own(source, key, array = false) {
  if (source === undefined) return undefined;
  if (!source || typeof source !== 'object') return null;
  try {
    if (Array.isArray(source) !== array) return null;
    return Object.hasOwn(source, key) ? source[key] : undefined;
  } catch {
    return null;
  }
}

function list(value, invalid = EMPTY) {
  if (value === undefined) return EMPTY;
  const length = own(value, 'length', true);
  return Number.isSafeInteger(length) &&
    length >= 0 &&
    length <= MAX_SNAPSHOT_ROWS
    ? value
    : invalid;
}

export const isTalismanId = (id) =>
  typeof id === 'string' &&
  /^[a-z][a-z0-9_]*$/.test(id) &&
  id !== 'constructor' &&
  id !== 'prototype';
const amount = (n, fallback = 0) =>
  Number.isSafeInteger(n) && n >= 0 ? n : fallback;

// Both the API snapshot and the component's flat props go through this
// boundary. Retain stable rule/collection references, never the clock or hero.
export function talismanView(input) {
  const hero = own(input, 'hero');
  const rules = own(input, 'rules');
  const res = own(input, 'res');
  const rare = own(input, 'rare');
  const arms = own(input, 'arms') ?? own(hero, 'arms');
  const sects = own(input, 'sects');
  const flat =
    input != null &&
    hero === undefined &&
    rules === undefined &&
    !arms &&
    !res &&
    !rare;
  const owner = flat ? input : hero;
  const refine = flat ? input : own(rules, 'refine');
  const path = flat ? input : own(hero, 'path');
  const sheet = flat ? input : own(hero, 'sheet');
  const loadout = flat ? input : own(arms, 'loadout');
  const forgeCosts = flat
    ? own(input, 'forgeCosts')
    : own(own(own(rules, 'cave'), 'costs'), 'forge');
  return {
    steps: list(own(refine, 'steps')),
    kinds: own(refine, 'kinds'),
    hpPerLevel: amount(own(refine, flat ? 'hpPerLevel' : 'hp')) || 3,
    blockPerLevel: amount(own(refine, flat ? 'blockPerLevel' : 'block')) || 2,
    edgeStep: amount(own(refine, flat ? 'edgeStep' : 'edge_step')) || 5,
    edgeCap: amount(own(refine, flat ? 'edgeCap' : 'strength_max'), 3),
    blessStep: amount(own(refine, flat ? 'blessStep' : 'bless')) || 10,
    armRules: list(
      flat ? own(input, 'armRules') : own(rules, 'arm_comprehend'),
    ),
    rewards: list(flat ? own(input, 'rewards') : own(rules, 'nodes'), null),
    forgeCosts: list(forgeCosts),
    sects: list(sects),
    relics: list(own(owner, 'relics'), null),
    worn: list(own(owner, 'worn')),
    levels: own(owner, flat ? 'levels' : 'refine'),
    blessings: own(owner, flat ? 'blessings' : 'bless'),
    bonuses: list(own(owner, flat ? 'bonuses' : 'relic_bonuses')),
    edgeTotal: amount(
      flat
        ? own(input, 'edgeTotal')
        : own(own(hero, 'refine_bonus'), 'strength'),
      null,
    ),
    forge: amount(own(flat ? input : own(hero, 'cave'), 'forge')),
    roomCap: amount(own(owner, flat ? 'roomCap' : 'room_cap')),
    realm: amount(own(owner, 'realm')),
    inBattle: Boolean(own(owner, flat ? 'inBattle' : 'battle')),
    nodes: own(owner, 'nodes'),
    weapons: list(own(flat ? input : arms, 'weapons')),
    skills: list(own(flat ? input : arms, 'skills')),
    equipped: list(own(loadout, flat ? 'equipped' : 'weapons')),
    spell: own(loadout, flat ? 'spell' : 'skill'),
    sect:
      flat || own(hero, 'identity') === 'disciple'
        ? own(path, 'sect')
        : undefined,
    rank: amount(own(path, 'rank')),
    merit: amount(own(path, 'merit')),
    stone: amount(own(flat ? input : res, 'stone')),
    ore: amount(own(flat ? input : res, 'ore')),
    essence: amount(own(owner, 'essence')),
    lingzhi: amount(own(flat ? input : rare, 'lingzhi')),
    lotus: amount(own(flat ? input : rare, 'lotus')),
    hp: amount(own(owner, flat ? 'hp' : 'max_hp')),
    strength: amount(own(owner, 'strength')),
    block: amount(own(owner, 'block')),
    guardBuff: amount(
      flat
        ? own(input, 'guardBuff')
        : own(own(own(hero, 'buffs'), 'jingang'), 'power'),
    ),
    hpCap: amount(own(sheet, flat ? 'hpCap' : 'hp_cap'), 999),
    strengthCap: amount(own(sheet, flat ? 'strengthCap' : 'strength_cap'), 10),
    blockCap: amount(own(sheet, flat ? 'blockCap' : 'block_cap'), 99),
    mods: own(owner, flat ? 'mods' : 'fight_mods'),
  };
}

function budget(view, cost) {
  const items = [];
  let coverage = 1;
  let share = 0;
  for (const [key, need] of Object.entries(cost)) {
    if (!need) continue;
    const have = view[key];
    items.push({ key, have, need, missing: Math.max(0, need - have) });
    coverage = Math.min(coverage, have / need);
    share += need / Math.max(1, have);
  }
  return { items, coverage, share };
}

// Hero.journeySetup applies the base stat caps before elixirs. Only the
// additional points can cross a ward threshold or use remaining modifier room.
function refineGain(view, kind, delta, worn, edgeRoom) {
  const raw = { vital: 'hp', guard: 'block', edge: 'strength' }[kind];
  const room = Math.max(0, view[raw + 'Cap'] - view[raw]);
  const effective = kind === 'edge' ? Math.min(edgeRoom, delta) : delta;
  const added = worn ? Math.min(room, effective) : 0;
  const block = view.block + view.guardBuff;
  const before = view.mods;
  const vigor = kind === 'edge' ? 0 : added;
  const damage = kind === 'edge' ? added * 5 : 0;
  const ward =
    kind === 'guard'
      ? Math.floor((block + added) / 12) - Math.floor(block / 12)
      : 0;
  return {
    vigor: Math.max(0, Math.min(vigor, 500 - amount(before?.vigor))),
    damage: Math.max(0, Math.min(damage, 300 - amount(before?.damage))),
    ward: Math.max(0, Math.min(ward, 5 - amount(before?.ward))),
  };
}

// One cache per report, including aliases (e.g. two nodes sharing a record).
// Missing compact-map entries have defaults. An unreadable entry does not.
function snapshotReader() {
  const cache = new WeakMap();
  return (source, key, list = false) => {
    if (source === undefined) return undefined;
    if (!source || typeof source !== 'object') return null;
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (fields.has(key)) return fields.get(key);
    const value = own(source, key, list);
    fields.set(key, value);
    return value;
  };
}

function rows(source, read, limit = MAX_SNAPSHOT_ROWS) {
  if (source === undefined) return [];
  const length = read(source, 'length', true);
  if (!Number.isSafeInteger(length) || length < 0 || length > limit)
    return null;
  return Array.from({ length }, (_, i) => read(source, i, true));
}

// The planner also needs these fields while the advisor is folded. Share a
// plain projection so opening either panel cannot consume an accessor twice.
// Leave chapter and clear records for the collection report alone.
const snapshots = new WeakSet();

export function readTalismanCollection(input, shared) {
  // Only reuse projections created here. A similarly shaped API field or
  // inherited React prop must never bypass the snapshot boundary.
  if (snapshots.has(shared)) return shared;
  const read = snapshotReader();
  const hero = read(input, 'hero');
  const rules = read(input, 'rules');
  const flat = hero === undefined && rules === undefined;
  const owner = flat ? input : hero;
  const relics =
    rows(read(owner, 'relics'), read)?.filter(isTalismanId) ?? null;
  const worn = rows(read(owner, 'worn'), read)?.filter(isTalismanId) ?? [];
  const saved = read(owner, flat ? 'levels' : 'refine');
  const levels = Object.create(null);
  for (const id of relics ?? []) levels[id] = read(saved, id);

  const nodes = rows(
    read(flat ? input : rules, flat ? 'rewards' : 'nodes'),
    read,
  );
  const rewards = nodes && [];
  const seen = new Set();
  for (const node of nodes ?? EMPTY) {
    const id = read(node, 'id');
    const relic = read(node, 'relic');
    if (!isTalismanId(id) || !isTalismanId(relic) || seen.has(id)) continue;
    seen.add(id);
    rewards.push({
      id,
      relic,
      get chapter() {
        return read(node, 'chapter');
      },
    });
  }

  // Both views stop at the first unverified RefineStepOf quote. A short
  // response can prove a next step, but never a lower maximum rank.
  const refine = flat ? input : read(rules, 'refine');
  const steps = rows(read(refine, 'steps'), read, MAX_REFINE) ?? EMPTY;
  const quotes = [];
  for (const [i, step] of steps.entries()) {
    const level = i + 1;
    const cost = materialCost(read(step, 'cost'), read);
    const chance = read(step, 'chance');
    const rare = level >= 9 ? 'lotus' : level >= 6 ? 'lingzhi' : undefined;
    if (
      read(step, 'level') !== level ||
      !cost ||
      !amount(chance) ||
      chance > 100 ||
      read(step, 'rare') !== rare
    )
      break;
    quotes.push({
      level,
      chance,
      rare,
      attempt: rare ? { ...cost, [rare]: 1 } : cost,
    });
  }
  const snapshot = {
    relics,
    worn,
    levels,
    rewards,
    quotes,
    hasSteps: steps.length > 0,
    nodes: read(owner, 'nodes'),
    read,
  };
  snapshots.add(snapshot);
  return snapshot;
}

// Reject unknown materials and keep only the values we actually validated.
function materialCost(cost, read) {
  const stone = read(cost, 'stone');
  const ore = read(cost, 'ore');
  if (!amount(stone) || !amount(ore)) return null;
  try {
    if (Object.keys(cost).some((key) => key !== 'stone' && key !== 'ore'))
      return null;
  } catch {
    return null;
  }
  return { stone, ore };
}

function relicPlans(view, collection) {
  const { kinds, edgeStep } = view;
  const { read, quotes, levels } = collection;
  const max = MAX_REFINE;
  if (!collection.hasSteps) return [];
  // Building starts at the current forge, independently of the relic level.
  const expansion = [];
  let stone = 0;
  let ore = 0;
  for (let i = view.forge; i < max; i++) {
    const cost = materialCost(read(view.forgeCosts, i, true), read);
    if (!cost) break;
    stone += cost.stone;
    ore += cost.ore;
    if (!Number.isSafeInteger(stone) || !Number.isSafeInteger(ore)) break;
    expansion[i] = { stone, ore };
  }
  const owned = new Set(collection.relics);
  const worn = new Set(collection.worn);
  const bonuses = new Map();
  for (const bonus of rows(view.bonuses, read) ?? EMPTY) {
    const id = read(bonus, 'id');
    if (worn.has(id)) bonuses.set(id, bonus);
  }
  const rewards = new Map();
  for (const node of collection.rewards ?? EMPTY) {
    if (!rewards.has(node.relic)) rewards.set(node.relic, node.id);
  }
  let edgeTotal = view.edgeTotal;
  if (edgeTotal === null) {
    edgeTotal = 0;
    for (const id of worn) {
      if (
        owned.has(id) &&
        (read(kinds, id) ?? read(bonuses.get(id), 'refine_kind')) === 'edge'
      ) {
        const level = amount(levels[id]);
        if (level <= max) edgeTotal += Math.floor(level / edgeStep);
      }
    }
  }
  const edgeRoom = Math.max(0, view.edgeCap - edgeTotal);
  const plans = [];
  for (const id of new Set([...owned, ...rewards.keys()])) {
    const active = worn.has(id) && owned.has(id);
    const saved = owned.has(id) ? levels[id] : undefined;
    const level = Math.min(max, amount(saved));
    const validLevel = saved === undefined || saved === level;
    const canRefine = owned.has(id) && !view.inBattle && validLevel;
    const route = read(kinds, id) ?? read(bonuses.get(id), 'refine_kind');
    const kind = ['guard', 'edge'].includes(route) ? route : 'vital';
    const unit = kind === 'guard' ? view.blockPerLevel : view.hpPerLevel;
    const points = (n) =>
      kind === 'edge' ? Math.floor(n / edgeStep) : unit * n;
    const current = points(level);
    const bless = owned.has(id)
      ? Math.min(100, amount(read(view.blessings, id)))
      : 0;
    const cost = { stone: 0, ore: 0, lingzhi: 0, lotus: 0 };
    const path = [];
    let maxUpgrades = 0;
    // RefineStep.rare consumes one per attempt. A success clears all blessing.
    for (let i = level; validLevel && i < quotes.length; i++) {
      const step = quotes[i];
      cost.stone += step.attempt.stone;
      cost.ore += step.attempt.ore;
      if (!Number.isSafeInteger(cost.stone) || !Number.isSafeInteger(cost.ore))
        break;
      if (step.rare) cost[step.rare]++;
      const total = budget(view, cost);
      if (canRefine && step.level <= view.forge && total.coverage === 1) {
        maxUpgrades++;
      }
      const delta = points(i + 1) - current;
      const chance = Math.min(100, step.chance + (i === level ? bless : 0));
      const build = expansion[i];
      const withForge = build && {
        ...cost,
        stone: cost.stone + build.stone,
        ore: cost.ore + build.ore,
      };
      path.push({
        level: step.level,
        chance,
        attempts: 1 + Math.ceil((100 - chance) / view.blessStep),
        attempt: step.attempt,
        delta,
        gain: refineGain(view, kind, delta, active, edgeRoom),
        total,
        withForge:
          withForge &&
          Number.isSafeInteger(withForge.stone) &&
          Number.isSafeInteger(withForge.ore)
            ? budget(view, withForge)
            : null,
      });
    }
    const next = path[0];
    const full = path.at(-1)?.level === max ? path.at(-1) : null;
    const milestone = path.find((step) => step.delta);
    const gain = milestone?.gain;
    const benefit = gain
      ? gain.vigor +
        gain.damage * gearAffixWeight('damage') +
        gain.ward * gearAffixWeight('ward')
      : 0;
    plans.push({
      id,
      kind,
      active,
      level,
      validLevel,
      max,
      current,
      path,
      next,
      full,
      bless,
      maxUpgrades,
      owned: owned.has(id),
      source: rewards.get(id),
      passive: active ? read(bonuses.get(id), 'mods') : null,
      done: validLevel && level === max,
      eligible: canRefine && !!next && next.level <= view.forge,
      coverage: next?.total.coverage ?? 0,
      value:
        milestone && milestone.total.share > 0
          ? (benefit * next.chance) / (100 * milestone.total.share)
          : 0,
    });
  }
  return plans;
}

export function isKnownArm(kind, id) {
  if (!isTalismanId(id)) return false;
  return kind === 'weapon'
    ? Object.hasOwn(content.weapons, id)
    : kind === 'skill' && !!skillOf({ skill: id });
}

export function isComprehendRule(rule) {
  if (!isKnownArm(rule?.kind, rule?.target)) return false;
  const prefix = rule.kind === 'weapon' ? 'arm_' : 'skill_';
  return (
    rule.id === prefix + rule.target &&
    amount(rule.min_realm, -1) >= 0 &&
    (rule.alt_node === undefined || isTalismanId(rule.alt_node)) &&
    amount(rule.essence) > 0 &&
    amount(rule.stone) > 0
  );
}

export function meetsComprehendGate(view, rule, read = own) {
  return (
    view.realm >= rule.min_realm ||
    Boolean(
      rule.alt_node && amount(read(read(view.nodes, rule.alt_node), 'clears')),
    )
  );
}

// Match Fight.fire / Fight.cast, including integer division and the 4-tick
// weapon floor. Damage is per hit, never an assumed number of targets.
function combatStats(kind, id, mods) {
  if (!isTalismanId(id)) return null;
  const weapon = kind === 'weapon';
  const spec = weapon ? content.weapons[id] : skillOf({ skill: id });
  if (!spec?.cooldown) return null;
  const reduction = Math.min(80, amount(weapon ? mods?.haste : mods?.focus));
  return {
    damage: Math.floor(
      (amount(spec.damage) * (100 + Math.min(300, amount(mods?.damage)))) / 100,
    ),
    cooldown: Math.max(
      weapon ? 4 : 0,
      Math.floor((spec.cooldown * (100 - reduction)) / 100),
    ),
    cost: amount(spec.cost),
  };
}

function armPlans(view, kind, read) {
  const weapon = kind === 'weapon';
  const owned = new Set(
    (weapon ? view.weapons : view.skills).filter(isTalismanId),
  );
  const equipped = view.equipped;
  const saved = weapon ? equipped[0] : view.spell;
  const baseline = owned.has(saved) ? saved : null;
  const current = combatStats(kind, baseline, view.mods);
  const prefix = weapon ? 'arm_' : 'skill_';
  const rules = new Map();
  const offers = new Map();
  for (const rule of view.armRules) {
    if (isComprehendRule(rule) && rule.kind === kind)
      rules.set(rule.target, rule);
  }
  for (const sect of view.sects) {
    if (!isTalismanId(sect?.id)) continue;
    for (const good of list(sect.goods)) {
      if (
        !isTalismanId(good?.id) ||
        !good.id.startsWith(prefix) ||
        !amount(good.merit) ||
        amount(good.rank, -1) < 0
      ) {
        continue;
      }
      const id = good.id.slice(prefix.length);
      if (!offers.has(id)) offers.set(id, []);
      if (offers.get(id).some((offer) => offer.sect === sect.id)) continue;
      offers.get(id).push({
        sect: sect.id,
        rank: good.rank,
        merit: good.merit,
        eligible: sect.id === view.sect && view.rank >= good.rank,
      });
    }
  }
  const plans = [];
  for (const id of new Set([...owned, ...rules.keys(), ...offers.keys()])) {
    const stats = combatStats(kind, id, view.mods);
    if (!stats) continue;
    const rule = rules.get(id);
    const done = owned.has(id);
    const next =
      !done && rule
        ? budget(view, { stone: rule.stone, essence: rule.essence })
        : null;
    const gate =
      !view.inBattle && !!rule && meetsComprehendGate(view, rule, read);
    const sources = offers.get(id) ?? EMPTY;
    const exchange = sources.find((offer) => offer.eligible);
    const trade =
      !done && exchange ? budget(view, { merit: exchange.merit }) : null;
    const eligible = !done && (gate || !!trade);
    const options = [gate && next, trade].filter(Boolean);
    const coverage = Math.max(0, ...options.map((option) => option.coverage));
    const ready = options.filter((option) => option.coverage === coverage);
    const share = ready.length
      ? Math.min(...ready.map((option) => option.share))
      : 0;
    // Fight.cast: Lotus Ward heals instead of dealing damage. Meteor Fall's
    // splash is its impact radius, not the half-damage splash of thunder.
    const support = id === 'lotus_ward' ? skillOf({ skill: id }) : null;
    const difference = current
      ? {
          damage: stats.damage - current.damage,
          cooldown: stats.cooldown - current.cooldown,
          cost: stats.cost - current.cost,
        }
      : null;
    plans.push({
      id,
      kind,
      done,
      owned: done,
      rule,
      gate,
      next,
      sources,
      trade,
      eligible,
      coverage,
      active: done && (weapon ? equipped.includes(id) : id === view.spell),
      level: done ? 1 : 0,
      max: 1,
      maxUpgrades: coverage === 1 ? 1 : 0,
      baseline,
      stats,
      support: support ? { heal: support.heal, ward: support.ward } : null,
      splash:
        id === 'thunder' || id === 'thunder_seal'
          ? Math.floor(stats.damage / 2)
          : 0,
      difference,
      value:
        share > 0 && stats.cooldown > 0
          ? stats.damage / stats.cooldown / share
          : 0,
    });
  }
  return plans;
}

export function deriveTalismanCodex(input, snapshot) {
  const view = talismanView(input);
  const collection = readTalismanCollection(view, snapshot);
  return {
    relics: relicPlans(view, collection),
    weapons: armPlans(view, 'weapon', collection.read),
    skills: armPlans(view, 'skill', collection.read),
  };
}

// Compare like with like. Keep affordable actions first and completed paths
// last. Scores are only ordering hints, never awarded combat power.
export function rankTalismans(plans, sort = 'value') {
  return [...plans].sort((a, b) => {
    const locked = sort === 'locked' ? Number(a.owned) - Number(b.owned) : 0;
    const near =
      b.coverage - a.coverage || (b.next?.chance ?? 0) - (a.next?.chance ?? 0);
    return (
      locked ||
      Number(a.done) - Number(b.done) ||
      Number(b.maxUpgrades > 0) - Number(a.maxUpgrades > 0) ||
      Number(b.eligible) - Number(a.eligible) ||
      (sort === 'value'
        ? b.value - a.value || near
        : near || b.value - a.value) ||
      Number(b.active) - Number(a.active)
    );
  });
}
