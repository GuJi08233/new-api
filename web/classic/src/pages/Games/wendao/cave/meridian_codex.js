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

import { GEAR_MOD_CAPS, gearAffixWeight } from './text';

export const MAX_MERIDIAN_LEVEL = 3; // pkg/wendao/meridian.go MaxMeridianLevel
const EMPTY_ARRAY = Object.freeze([]);
const EMPTY_RECORD = Object.freeze({});
const PERCENTAGES = ['cultivate_pct', 'beast_pct', 'forge_luck_pct'];
const MOD_CAPS = Object.entries(GEAR_MOD_CAPS);
const BONUS_KEYS = ['cultivate_pct', 'travel_pct', 'feed_exp_pct', 'basin_pct'];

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

const isRecord = (v) =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : EMPTY_ARRAY);
const amount = (v) => (Number.isSafeInteger(v) && v > 0 ? v : 0);
const zeroCost = () => ({ stone: 0, essence: 0 });

export const meridianLevel = (v, max = MAX_MERIDIAN_LEVEL) =>
  Number.isInteger(v) ? Math.min(max, Math.max(0, v)) : 0;

// Keep the original arrays and level map so an unrelated hero or sect update
// does not invalidate the memoized planner. Journey rules and HeroView are
// separate responses. hero.meridian_resonance contains progress, not prices.
export function meridianView(input) {
  const source = input ?? EMPTY_RECORD;
  const { hero, res } = source;
  const info = source.info?.journey ?? source.info ?? source;
  const rules = info.meridian ?? source.rules ?? source;
  const levels = isRecord(hero?.meridians)
    ? hero.meridians
    : (hero?.meridian_summary?.levels ?? source.levels);
  return {
    specs: list(rules.specs),
    maxLevel:
      meridianLevel(rules.max_level ?? source.maxLevel) || MAX_MERIDIAN_LEVEL,
    resonanceRules:
      info.meridian_resonance !== undefined
        ? list(info.meridian_resonance?.rules)
        : source.resonanceRules,
    levels: isRecord(levels) ? levels : EMPTY_RECORD,
    realm: amount(hero?.realm ?? source.realm),
    stone: amount(res?.stone ?? source.stone),
    essence: amount(hero?.essence ?? source.essence),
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
  const effects = { mods: {} };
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
function makeGain(cumulative, previous) {
  const gain = { mods: {}, score: 0, cumulative };
  for (const [key, current] of Object.entries(cumulative.mods)) {
    const delta = current - (previous?.mods[key] ?? 0);
    if (delta <= 0) continue;
    gain.mods[key] = delta;
    gain.score += delta * gearAffixWeight(key);
  }
  for (const key of PERCENTAGES) {
    gain[key] = Math.max(0, cumulative[key] - (previous?.[key] ?? 0));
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
  let previous = level > 0 ? meridianEffects(spec, level - 1) : null;
  for (let i = level; i < max; i++) {
    const effects = meridianEffects(spec, i);
    const cost = validMeridianCost(costs[i]) ? costs[i] : null;
    cumulative = addCost(cumulative, cost);
    const budget = materials(view, cumulative);
    const ready = !locked && budget.ready;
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
      gain: makeGain(effects, previous),
    });
    previous = effects;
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
  const bonus = {};
  for (const key of BONUS_KEYS) {
    if (amount(source?.[key])) bonus[key] = source[key];
  }
  return bonus;
}

// Go meridianResonanceBonus replaces the nascent bonus at the grand stage.
export function resonanceAt(rule, progress) {
  if (progress >= rule.target)
    return { stage: 2, state: 'grand', bonus: resonanceBonus(rule.grand) };
  if (progress >= 1)
    return { stage: 1, state: 'nascent', bonus: resonanceBonus(rule.nascent) };
  return { stage: 0, state: 'locked', bonus: {} };
}

function resonancePlans(view, channels) {
  const byId = new Map(channels.map((channel) => [channel.id, channel]));
  const raw = view.resonanceRules;
  const rules =
    raw === undefined ? DEFAULT_RESONANCE_RULES : list(raw?.rules ?? raw);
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
    // exactly its missing prefix. Positive, increasing prices make this the
    // unique cheapest set of steps; sorting also keeps prerequisites first.
    const steps = [];
    let totalCost = zeroCost();
    let locked = false;
    for (const channel of members) {
      if (target === null || channel.level >= target) continue;
      locked ||= channel.locked;
      for (const step of channel.steps.slice(0, target - channel.level)) {
        totalCost = addCost(totalCost, step.cost);
        steps.push({
          id: channel.id,
          from: step.from,
          level: step.level,
          cost: step.cost,
          valid: step.valid,
          locked: channel.locked,
        });
      }
    }
    if (totalCost) steps.sort((a, b) => costScore(a.cost) - costScore(b.cost));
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
      ready: target !== null && !locked && budget.ready,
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
  const groups = {};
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
  const resonanceSummary = {};
  for (const { bonus } of sets) {
    for (const [key, value] of Object.entries(bonus)) {
      resonanceSummary[key] = (resonanceSummary[key] ?? 0) + value;
    }
  }
  return resonanceSummary;
}

export function deriveMeridianCodex(input) {
  const view = meridianView(input);
  const channels = meridianSpecs(view.specs).map((spec) =>
    meridianPlan(view, spec),
  );
  const resonance = resonancePlans(view, channels);
  const totalLevel = channels.reduce((sum, channel) => sum + channel.level, 0);
  const nextResonance =
    resonance
      .filter((plan) => !plan.complete && plan.valid)
      .sort(
        (a, b) =>
          Number(a.locked) - Number(b.locked) ||
          costScore(a.total_cost) - costScore(b.total_cost) ||
          a.remaining_levels - b.remaining_levels,
      )[0] ?? null;
  const next = recommendations(channels, nextResonance);
  return {
    channels,
    meridians: channels,
    maxLevel: view.maxLevel,
    maxLevels: channels.length * view.maxLevel,
    totalLevel,
    totalLevels: totalLevel,
    resonance,
    resonanceSummary: totalResonanceBonus(resonance),
    resonancePlans: resonance,
    nextResonance,
    next_resonance: nextResonance,
    recommendations: next.recommended,
    recommended: next.recommended,
    recommendationGroups: next.groups,
    groups: next.groups,
    stock: { stone: view.stone, essence: view.essence },
    empty: channels.length === 0,
    allMaxed:
      channels.length === MERIDIAN_IDS.length &&
      channels.every((channel) => channel.maxed),
    locked: channels.length > 0 && channels.every((channel) => channel.locked),
  };
}
