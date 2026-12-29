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

import { GEAR_MOD_CAPS, gearAffixWeight, gearSnapshotReader } from './text';

export const MAX_MERIDIAN_LEVEL = 3; // pkg/wendao/meridian.go MaxMeridianLevel
const EMPTY_ARRAY = Object.freeze([]);
const EMPTY_RECORD = Object.freeze(Object.create(null));
const UNREADABLE = Symbol('unreadable meridian field');
const PERCENTAGES = ['cultivate_pct', 'beast_pct', 'forge_luck_pct'];
const MOD_CAPS = Object.entries(GEAR_MOD_CAPS);
export const RESONANCE_BONUS_KEYS = [
  'cultivate_pct',
  'travel_pct',
  'feed_exp_pct',
  'basin_pct',
];

export const MERIDIAN_IDS = [
  'ren',
  'du',
  'chong',
  'dai',
  'yangqiao',
  'yinqiao',
  'yangwei',
  'yinwei',
];

// 通道下标与周天贯脉的 weights、resonance 一致。
export const MERIDIAN_CHANNELS = [
  ['du', 'chong'],
  ['du', 'dai'],
  ['chong', 'ren'],
  ['dai', 'ren'],
  ['du', 'ren'],
  ['chong', 'dai'],
  ['yangqiao', 'du'],
  ['yangqiao', 'chong'],
  ['yinqiao', 'du'],
  ['yinqiao', 'dai'],
  ['yangwei', 'chong'],
  ['yangwei', 'ren'],
  ['yinwei', 'dai'],
  ['yinwei', 'ren'],
];

// Older snapshots may predate journey.meridian_resonance. Only use this
// mirror of MeridianResonanceRulesOf when the whole field is absent.
export const DEFAULT_RESONANCE_RULES = [
  {
    id: 'rendu',
    required: ['ren', 'du'],
    target: MAX_MERIDIAN_LEVEL,
    nascent: { cultivate_pct: 5 },
    grand: { cultivate_pct: 10 },
  },
  {
    id: 'chongdai',
    required: ['chong', 'dai'],
    target: MAX_MERIDIAN_LEVEL,
    nascent: { travel_pct: 5 },
    grand: { travel_pct: 10 },
  },
  {
    id: 'yinyang',
    required: ['yangqiao', 'yinqiao'],
    target: MAX_MERIDIAN_LEVEL,
    nascent: { feed_exp_pct: 5, basin_pct: 5 },
    grand: { feed_exp_pct: 10, basin_pct: 10 },
  },
  {
    id: 'grand_cycle',
    required: MERIDIAN_IDS,
    target: MAX_MERIDIAN_LEVEL,
    nascent: { cultivate_pct: 5 },
    grand: { cultivate_pct: 10 },
  },
];

// Array.isArray itself throws for a revoked proxy. Neither a record nor a
// list can be inferred in that case.
function arrayKind(value) {
  try {
    return Array.isArray(value);
  } catch {
    return null;
  }
}

const isRecord = (v) =>
  v !== null && typeof v === 'object' && arrayKind(v) === false;
const list = (v) => (arrayKind(v) ? v : EMPTY_ARRAY);
const amount = (v) => (Number.isSafeInteger(v) && v > 0 ? v : 0);
const zeroCost = () => ({ stone: 0, essence: 0 });

export const meridianLevel = (v, max = MAX_MERIDIAN_LEVEL) =>
  Number.isInteger(v) ? Math.min(max, Math.max(0, v)) : 0;

// Both journey.meridian_resonance and its rules array occur in saved views.
// Only an omitted table permits the legacy defaults.
export function meridianResonanceRules(raw, read) {
  if (raw === undefined || arrayKind(raw)) return raw;
  const target = read(raw, 'target');
  if (target !== undefined && target !== MAX_MERIDIAN_LEVEL) return EMPTY_ARRAY;
  return list(read(raw, 'rules'));
}

// Keep the original arrays and level map so an unrelated hero or sect update
// does not invalidate the memoized planner. Journey rules and HeroView are
// separate responses. hero.meridian_resonance contains progress, not prices.
export function meridianView(input) {
  const read = gearSnapshotReader(UNREADABLE);
  const hero = read(input, 'hero');
  const res = read(input, 'res');
  const outer = read(input, 'info');
  const info = read(outer, 'journey') ?? outer ?? input;
  const rules = read(info, 'meridian') ?? read(input, 'rules') ?? input;
  const resonance = read(info, 'meridian_resonance');
  const maxLevel = read(rules, 'max_level') ?? read(input, 'maxLevel');
  let levels = read(hero, 'meridians');
  if (levels === undefined)
    levels =
      read(read(hero, 'meridian_summary'), 'levels') ?? read(input, 'levels');
  const hasLevels = isRecord(levels);
  const battle = read(hero, 'battle');
  const inBattle = isRecord(battle)
    ? true
    : (battle ?? read(input, 'inBattle'));
  const realm = read(hero ?? input, 'realm');
  const stone = read(res ?? input, 'stone');
  const essence = read(hero ?? input, 'essence');
  const canPlan = read(input, 'canPlan');
  return {
    specs: list(read(rules, 'specs')),
    maxLevel: meridianLevel(maxLevel) || MAX_MERIDIAN_LEVEL,
    resonanceRules: meridianResonanceRules(
      resonance === undefined ? read(input, 'resonanceRules') : resonance,
      read,
    ),
    levels: hasLevels ? levels : EMPTY_RECORD,
    inBattle: Boolean(inBattle),
    realm: amount(realm),
    stone: amount(stone),
    essence: amount(essence),
    // Display defaults and clipped levels cannot certify a purchase estimate.
    canPlan:
      (canPlan === undefined || canPlan === true) &&
      maxLevel === MAX_MERIDIAN_LEVEL &&
      hasLevels &&
      (inBattle === undefined || typeof inBattle === 'boolean') &&
      amount(realm) === realm &&
      amount(stone) === stone &&
      amount(essence) === essence,
  };
}

export const meridianCodexView = meridianView;

export function meridianSpecs(specs) {
  const seen = new Set();
  return list(specs).filter((spec) => {
    if (
      !MERIDIAN_IDS.includes(spec?.id) ||
      seen.has(spec.id) ||
      !Number.isSafeInteger(spec.min_realm) ||
      spec.min_realm < 0
    )
      return false;
    seen.add(spec.id);
    return true;
  });
}

// openMeridian charges only sect.Res.Stone and hero.Essence. Never truncate
// fractional quotes or assume an unknown cost component can be ignored.
export function validMeridianCost(cost) {
  return (
    isRecord(cost) &&
    amount(cost.stone) > 0 &&
    amount(cost.essence) > 0 &&
    Object.keys(cost).length === 2
  );
}

function addCost(left, right) {
  if (!left || !right) return null;
  const stone = left.stone + right.stone;
  const essence = left.essence + right.essence;
  return Number.isSafeInteger(stone) && Number.isSafeInteger(essence)
    ? { stone, essence }
    : null;
}

// There is no exchange rate or meridian power stat in Go. Rank plans by
// total units, and combat gains with equip.go modsScore. Show cultivation,
// beast and forge bonuses separately without inventing combat equivalents.
const costScore = (cost) => cost.stone + cost.essence;

function materials(view, cost) {
  const items = cost
    ? ['stone', 'essence'].map((key) => ({
        key,
        have: view[key],
        need: cost[key],
        missing: Math.max(0, cost[key] - view[key]),
      }))
    : [];
  const missing = items.filter((item) => item.missing > 0);
  return {
    items,
    missing,
    valid: Boolean(cost),
    ready: Boolean(cost) && !missing.length,
  };
}

// HeroView summaries and spec rows use the same cumulative units. The
// summary already combines all meridians, so it must never be used as a row.
export function meridianEffects(source, index) {
  const row =
    index === undefined ? source?.mods : list(source?.level_mods)[index];
  const effects = { __proto__: null, mods: Object.create(null) };
  for (const [key, cap] of MOD_CAPS) {
    const value = amount(row?.[key]);
    if (value) effects.mods[key] = Math.min(cap, value);
  }
  for (const key of PERCENTAGES) {
    const value =
      index === undefined ? source?.[key] : list(source?.[key])[index];
    effects[key] = amount(value);
  }
  return effects;
}

// LevelMods and the three percentage arrays are cumulative at index level-1.
// E.g. Yangqiao grants one pierce on level 2 and no further pierce on level 3.
function makeGain(spec, index) {
  const cumulative = meridianEffects(spec, index);
  const gain = {
    __proto__: null,
    mods: Object.create(null),
    score: 0,
    cumulative,
  };
  // Go omits zero-valued mods (e.g. pierce before Yangqiao 2). A corrupt
  // value or an absent row, however, cannot serve as a zero baseline.
  const previous = index ? list(spec.level_mods)[index - 1] : EMPTY_RECORD;
  for (const [key, current] of Object.entries(cumulative.mods)) {
    if (!isRecord(previous)) continue;
    const base = Object.hasOwn(previous, key) ? previous[key] : 0;
    if (!Number.isSafeInteger(base) || base < 0) continue;
    const delta = current - base;
    if (delta <= 0) continue;
    gain.mods[key] = delta;
    gain.score += delta * gearAffixWeight(key);
  }
  for (const key of PERCENTAGES) {
    const base = index ? list(spec[key])[index - 1] : 0;
    gain[key] =
      Number.isSafeInteger(base) && base >= 0
        ? Math.max(0, cumulative[key] - base)
        : 0;
  }
  return gain;
}

function meridianPlan(view, spec) {
  const max = view.maxLevel;
  const level = meridianLevel(view.levels[spec.id], max);
  const locked = view.realm < spec.min_realm;
  const steps = [];
  const costs = list(spec.costs);
  let cumulative = zeroCost();
  let affordableLevels = 0;
  for (let i = level; i < max; i++) {
    const cost = validMeridianCost(costs[i]) ? costs[i] : null;
    cumulative = addCost(cumulative, cost);
    const budget = materials(view, cumulative);
    const ready = !view.inBattle && !locked && budget.ready;
    if (ready) affordableLevels++;
    steps.push({
      from: i,
      level: i + 1,
      cost,
      cumulative_cost: cumulative,
      materials: budget,
      items: budget.items,
      missing: budget.missing,
      valid: budget.valid,
      ready,
      gain: makeGain(spec, i),
    });
  }
  const next = steps[0] ?? null;
  const spent = steps[affordableLevels - 1]?.cumulative_cost ?? zeroCost();
  const shortage = locked ? null : (steps[affordableLevels]?.materials ?? null);
  const chain = {
    levels: affordableLevels,
    count: affordableLevels,
    ready: affordableLevels > 0,
    cost: spent,
    remaining: {
      stone: view.stone - spent.stone,
      essence: view.essence - spent.essence,
    },
    shortage,
    items: shortage?.items ?? [],
    missing: shortage?.missing ?? [],
  };
  return {
    id: spec.id,
    tier: amount(spec.tier),
    minRealm: spec.min_realm,
    level,
    current: level,
    max,
    maxed: level === max,
    locked,
    unavailable: steps.some((step) => !step.valid),
    steps,
    levels: steps,
    next,
    nextCost: next?.cost ?? null,
    chain,
    affordableLevels,
    value: next?.valid ? next.gain.score / costScore(next.cost) : 0,
    currentLevel: level,
    maxLevel: max,
    nextLevel: next?.level ?? null,
  };
}

export function resonanceBonus(source) {
  const bonus = Object.create(null);
  if (!source) return bonus;
  for (const key of RESONANCE_BONUS_KEYS) {
    try {
      if (!Object.hasOwn(source, key)) continue;
      const value = amount(source[key]);
      if (value) bonus[key] = value;
    } catch {
      // One unreadable effect must not suppress the other valid bonuses.
      continue;
    }
  }
  return bonus;
}

// Go meridianResonanceBonus replaces the nascent bonus at the grand stage.
export function resonanceAt(rule, progress) {
  if (progress >= rule.target)
    return { stage: 2, state: 'grand', bonus: resonanceBonus(rule.grand) };
  if (progress >= 1)
    return { stage: 1, state: 'nascent', bonus: resonanceBonus(rule.nascent) };
  return { stage: 0, state: 'locked', bonus: Object.create(null) };
}

// Each channel supplies its steps in level order. Only compare the next
// step of each channel, even if a later quote is cheaper or has more gain.
function orderMeridianSteps(queues, compare) {
  const ordered = [];
  while (queues.length) {
    let best = 0;
    for (let i = 1; i < queues.length; i++) {
      if (compare(queues[i][0], queues[best][0]) < 0) best = i;
    }
    ordered.push(queues[best].shift());
    if (!queues[best].length) queues.splice(best, 1);
  }
  return ordered;
}

function resonancePlans(view, channels, compareSteps) {
  const byId = new Map(channels.map((channel) => [channel.id, channel]));
  const rules = view.resonanceRules ?? DEFAULT_RESONANCE_RULES;
  const plans = [];
  for (const definition of DEFAULT_RESONANCE_RULES) {
    const rule = rules.find((item) => item?.id === definition.id);
    const required = list(rule?.required);
    // Dropping a bad member would lower the threshold and underquote the plan.
    if (
      rule?.target !== view.maxLevel ||
      required.length !== definition.required.length ||
      !definition.required.every((id) => required.includes(id) && byId.has(id))
    )
      continue;
    const members = required.map((id) => byId.get(id));
    const progress = Math.min(...members.map((channel) => channel.level));
    const { stage, state, bonus } = resonanceAt(rule, progress);
    const target = stage === 0 ? 1 : stage === 1 ? rule.target : null;
    const next = target === null ? null : resonanceAt(rule, target);
    const nextBonus = next?.bonus ?? {};

    // Progress is the minimum, not the sum. Each lagging member must buy
    // exactly its missing prefix.
    const queues = [];
    let totalCost = zeroCost();
    let locked = false;
    for (const channel of members) {
      if (target === null || channel.level >= target) continue;
      locked ||= channel.locked;
      const missing = [];
      for (const step of channel.steps.slice(0, target - channel.level)) {
        totalCost = addCost(totalCost, step.cost);
        missing.push({
          id: channel.id,
          from: step.from,
          level: step.level,
          cost: step.cost,
          valid: step.valid,
          locked: channel.locked,
          minRealm: channel.minRealm,
          gain: step.gain,
        });
      }
      queues.push(missing);
    }
    const steps = totalCost
      ? orderMeridianSteps(queues, compareSteps)
      : queues.flat();
    const budget = materials(view, totalCost);
    const nextStage = next?.stage ?? null;
    plans.push({
      id: rule.id,
      required,
      progress,
      target: rule.target,
      stage,
      state,
      bonus,
      next_bonus: nextBonus,
      nextBonus,
      next_stage: nextStage,
      nextStage,
      next_target: target,
      nextTarget: target,
      remaining_levels: steps.length,
      total_level_gap: steps.length,
      remainingLevels: steps.length,
      totalLevelGap: steps.length,
      total_cost: totalCost,
      cost: totalCost,
      minimum_cost: totalCost,
      minimumCost: totalCost,
      materials: budget,
      items: budget.items,
      plan: { steps, cost: totalCost, materials: budget },
      steps,
      locked,
      valid: budget.valid,
      ready: target !== null && !view.inBattle && !locked && budget.ready,
      complete: target === null,
    });
  }
  return plans;
}

function recommendations(channels, nextResonance) {
  const candidates = channels.filter(
    (channel) => !channel.locked && channel.next?.valid,
  );
  const immediate = candidates
    .filter((channel) => channel.next.ready)
    .sort(
      (a, b) =>
        b.next.gain.score - a.next.gain.score ||
        costScore(a.next.cost) - costScore(b.next.cost),
    );
  const value = candidates
    .filter((channel) => channel.value > 0)
    .sort((a, b) => b.value - a.value || b.next.gain.score - a.next.gain.score);
  const resonance = [];
  if (nextResonance && !nextResonance.locked) {
    for (const step of nextResonance.steps) {
      const channel = candidates.find((item) => item.id === step.id);
      if (channel?.level === step.from) resonance.push(channel);
    }
  }
  const groups = Object.create(null);
  for (const [reason, entries] of Object.entries({
    immediate,
    value,
    resonance,
  })) {
    groups[reason] = entries.slice(0, 3).map((channel) => ({
      id: channel.id,
      meridian: channel.id,
      reason,
      score: channel.next.gain.score,
      value: channel.value,
      level: channel.level,
      next_level: channel.next.level,
      ready: channel.next.ready,
    }));
  }
  const recommended = [];
  for (const group of Object.values(groups)) {
    if (group.length && !recommended.some((item) => item.id === group[0].id))
      recommended.push(group[0]);
  }
  return { recommended, groups };
}

export function totalResonanceBonus(sets) {
  const resonanceSummary = Object.create(null);
  for (const { bonus } of sets) {
    for (const [key, value] of Object.entries(bonus)) {
      resonanceSummary[key] = (resonanceSummary[key] ?? 0) + value;
    }
  }
  return resonanceSummary;
}

export function deriveMeridianPlans(
  input,
  compareSteps = (a, b) => costScore(a.cost) - costScore(b.cost),
) {
  const view = meridianView(input);
  const channels = meridianSpecs(view.specs).map((spec) =>
    meridianPlan(view, spec),
  );
  return {
    channels,
    inBattle: view.inBattle,
    maxLevel: view.maxLevel,
    maxLevels: channels.length * view.maxLevel,
    totalLevel: channels.reduce((sum, channel) => sum + channel.level, 0),
    resonance: resonancePlans(view, channels, compareSteps),
    stock: { stone: view.stone, essence: view.essence },
    empty: channels.length === 0,
    allMaxed:
      channels.length === MERIDIAN_IDS.length &&
      channels.every((channel) => channel.maxed),
  };
}

export function deriveMeridianCodex(input) {
  const plans = deriveMeridianPlans(input);
  const { channels, resonance } = plans;
  const nextResonance =
    resonance
      .filter((plan) => !plan.complete && plan.valid)
      .sort(
        (a, b) =>
          Number(a.locked) - Number(b.locked) ||
          costScore(a.total_cost) - costScore(b.total_cost) ||
          a.remaining_levels - b.remaining_levels,
      )[0] ?? null;
  const next = recommendations(plans.inBattle ? [] : channels, nextResonance);
  return {
    ...plans,
    meridians: channels,
    totalLevels: plans.totalLevel,
    resonanceSummary: totalResonanceBonus(resonance),
    resonancePlans: resonance,
    nextResonance,
    next_resonance: nextResonance,
    recommendations: next.recommended,
    recommended: next.recommended,
    recommendationGroups: next.groups,
    groups: next.groups,
    locked: channels.length > 0 && channels.every((channel) => channel.locked),
  };
}
