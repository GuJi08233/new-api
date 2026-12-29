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
  EQUIP_SET_RULES,
  EQUIP_SLOTS,
  GEAR_AFFIX_COUNTS,
  GEAR_MOD_CAPS,
  MAX_GEAR_ENHANCE,
  enhanceGearCost,
  gearAffixWeight,
  gearModsMap,
  indexGearBag,
  reforgeGearCost,
  scaleGearVal,
} from './text';

const amount = (n) => (Number.isSafeInteger(n) && n > 0 ? n : 0);
const inRange = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;

// HeroView.equip 引用行囊编号。只传原始集合和标量，时钟和其他资源不参与比较。
export function gearSetView(input) {
  const { hero, rules, res, forge } = input ?? {};
  const { gearBag, equip, fightMods, level, essence, stone, ore } = forge ?? {
    gearBag: hero?.gear_bag,
    equip: hero?.equip,
    fightMods: hero?.fight_mods ?? hero?.equip_summary?.total_mods,
    level: amount(hero?.cave?.forge),
    essence: amount(hero?.essence),
    stone: amount(res?.stone),
    ore: amount(res?.ore),
  };
  return {
    rules,
    gearBag,
    equip,
    fightMods,
    level,
    inBattle: Boolean(hero?.battle),
    essence,
    stone,
    ore,
  };
}

// pkg/wendao/equip.go gearAffixPool。洗练按法器获得时的境界取值，
// 相同属性不能重复抽取。所有候选权重都为正，故求上下界无需模拟随机数。
export function reforgePool(r, q) {
  const cooldown = [2 + Math.floor(r / 2) + q, 3 + r + q * 2];
  const pool = {
    damage: [2 + r + q * 2, 4 + r * 2 + q * 3],
    vigor: [6 + r * 4 + q * 5, 12 + r * 6 + q * 8],
    speed: [2 + r + q, 4 + r * 2 + q * 2],
    haste: cooldown,
    regen: [5 + r * 3 + q * 4, 10 + r * 5 + q * 6],
    dodge: cooldown,
    focus: cooldown,
    reach: [4 + r * 2 + q * 3, 8 + r * 4 + q * 5],
  };
  if (q >= 2) {
    pool.pierce = [1, 1];
    pool.ward = [1, 1];
  }
  return pool;
}

const STATS = Object.keys(GEAR_MOD_CAPS);
const MAX_AFFIXES = Math.max(...GEAR_AFFIX_COUNTS);
export const validAffix = (a) =>
  STATS.includes(a?.stat) &&
  amount(a.val) > 0 &&
  Number.isSafeInteger(a.val * 160 + 50);

function setBonus(mods, fallback) {
  if (!mods || typeof mods !== 'object' || Array.isArray(mods)) return fallback;
  const entries = Object.entries(mods);
  return entries.length &&
    entries.every(([stat, val]) => validAffix({ stat, val }))
    ? mods
    : fallback;
}

function budget(view, cost) {
  const items = Object.entries(cost).map(([key, need]) => {
    const have = amount(view[key]);
    return { key, have, need, missing: Math.max(0, need - have) };
  });
  return {
    items,
    ready:
      amount(view.level) > 0 &&
      !view.inBattle &&
      items.every((item) => !item.missing),
  };
}

function reforgePlans(view, gear, affixes, enhance) {
  const q = gear.quality;
  const pool = Object.entries(reforgePool(gear.realm, q)).map(
    ([stat, [lo, hi]]) => ({
      stat,
      low: scaleGearVal(lo, enhance) * gearAffixWeight(stat),
      high: scaleGearVal(hi, enhance) * gearAffixWeight(stat),
    }),
  );
  const lowest = [...pool].sort((a, b) => a.low - b.low);
  const highest = pool.sort((a, b) => b.high - a.high);
  const scores = affixes.map(
    ({ stat, val }) => scaleGearVal(val, enhance) * gearAffixWeight(stat),
  );
  const total = scores.reduce((sum, n) => sum + n, 0);
  const locks = affixes.length >= 2 ? [null, ...affixes] : [null];
  return locks.map((lock, index) => {
    const rolls = lock
      ? Math.max(GEAR_AFFIX_COUNTS[q], affixes.length) - 1
      : GEAR_AFFIX_COUNTS[q];
    const canRoll = ({ stat }) => stat !== lock?.stat;
    // 第一项为全洗，其余按后端锁定下标只保留一条，主属性与附魔不变。
    const removed = total - (scores[index - 1] ?? 0);
    return {
      lock,
      minGain: lowest
        .filter(canRoll)
        .slice(0, rolls)
        .reduce((n, item) => n + item.low, -removed),
      maxGain: highest
        .filter(canRoll)
        .slice(0, rolls)
        .reduce((n, item) => n + item.high, -removed),
      ...budget(view, reforgeGearCost(view.rules, q, Boolean(lock))),
    };
  });
}

function slotPlan(view, slot, gear, currentMods) {
  if (!gear) return { slot, empty: true };
  const { quality, enhance = 0, base } = gear;
  const affixes = gear.affixes ?? [];
  if (
    !inRange(quality, 4) ||
    !inRange(enhance, MAX_GEAR_ENHANCE) ||
    !validAffix(base) ||
    !Array.isArray(affixes) ||
    affixes.length > MAX_AFFIXES ||
    affixes.findIndex((affix) => !validAffix(affix)) >= 0
  ) {
    return { slot, invalid: true };
  }
  const plan = {
    slot,
    id: gear.id,
    quality,
    element: inRange(gear.element, 4) ? gear.element : null,
    enhance,
    affixes,
    reforges: inRange(gear.realm, 6)
      ? reforgePlans(view, gear, affixes, enhance)
      : [],
    next: null,
  };
  if (enhance === MAX_GEAR_ENHANCE) return plan;

  // Gear.Score 的差值。逐条取整再相加，不能给已含附魔的服务端 score 直接乘 12%。
  let gain = 15 + quality * 5;
  const deltas = {};
  for (const { stat, val } of [base, ...affixes]) {
    const delta = scaleGearVal(val, enhance + 1) - scaleGearVal(val, enhance);
    if (!delta) continue;
    deltas[stat] = (deltas[stat] || 0) + delta;
    gain += delta * gearAffixWeight(stat);
  }
  // 评分不封顶。斗法中同名属性合并后只能利用剩余额度。
  for (const stat of Object.keys(deltas)) {
    const room = GEAR_MOD_CAPS[stat] - currentMods[stat];
    if (room <= 0) delete deltas[stat];
    else deltas[stat] = Math.min(deltas[stat], room);
  }
  const quote = enhanceGearCost(view.rules, quality, enhance);
  plan.next = {
    gain,
    deltas,
    ...budget(view, {
      essence: quote.essence,
      stone: quote.cost.stone,
      ore: quote.cost.ore,
    }),
  };
  return plan;
}

export function deriveGearSetCodex(input) {
  const view = input?.hero ? gearSetView(input) : (input ?? {});
  const rules = Array.isArray(view.rules?.sets) ? view.rules.sets : [];
  const sets = EQUIP_SET_RULES.map((fallback, element) => {
    const rule = rules.find((item) => item?.element === element);
    return {
      element,
      two: setBonus(rule?.two, fallback.two),
      four: setBonus(rule?.four, fallback.four),
      count: 0,
      spares: 0,
      availableSlots: [],
      missingSlots: [],
    };
  });

  // 与 gearByID 一样只认第一个同编号物品。备件按件数统计，补位按不同槽位统计。
  const byId = indexGearBag(view.gearBag);
  const worn = new Map();
  const spareSlots = sets.map(() => new Set());
  for (const gear of byId.values()) {
    const { slot, element, id } = gear;
    if (!EQUIP_SLOTS.includes(slot)) continue;
    const equipped = view.equip?.[slot] === id;
    if (equipped) worn.set(slot, gear);
    if (!inRange(element, sets.length - 1)) continue;
    if (equipped) {
      sets[element].count++;
    } else {
      sets[element].spares++;
      spareSlots[element].add(slot);
    }
  }

  for (const set of sets) {
    for (const slot of EQUIP_SLOTS) {
      if (worn.get(slot)?.element === set.element) continue;
      if (spareSlots[set.element].has(slot)) set.availableSlots.push(slot);
      else set.missingSlots.push(slot);
    }
    set.activeTwo = set.count >= 2;
    set.activeFour = set.count >= 4;
    set.target = set.activeTwo ? 4 : 2;
    set.gap = set.target - set.count;
  }

  // HeroView.fight_mods 已含穿戴、套装、修行和丹药。注灵只增不减，
  // 因而已封顶的属性不需要还原溢出量。旧视图缺少快照时按穿戴重建。
  const sources = [];
  for (const gear of worn.values()) {
    sources.push(gearModsMap(gear, view.rules));
  }
  for (const set of sets) {
    if (set.activeTwo) sources.push(set.two);
    if (set.activeFour) sources.push(set.four);
  }
  const currentMods = {};
  for (const stat of STATS) {
    const equipped = sources.reduce((n, mods) => n + (mods[stat] ?? 0), 0);
    currentMods[stat] = Math.max(equipped, amount(view.fightMods?.[stat]));
  }
  const slots = EQUIP_SLOTS.map((slot) =>
    slotPlan(view, slot, worn.get(slot), currentMods),
  );
  let best = null;
  for (const slot of slots) {
    if (slot.next?.ready && (!best || slot.next.gain > best.next.gain)) {
      best = slot;
    }
  }
  return {
    sets,
    slots,
    currentMods,
    best,
    locked: !amount(view.level),
    inBattle: Boolean(view.inBattle),
    bagEmpty: byId.size === 0,
    empty: worn.size === 0,
    maxed:
      worn.size > 0 &&
      slots.every((s) => s.empty || s.enhance === MAX_GEAR_ENHANCE),
  };
}
