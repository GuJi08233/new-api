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
  enhanceGearCost,
  EQUIP_SLOTS,
  indexGearBag,
  MAX_GEAR_ENHANCE,
} from './text';

const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_FORGE_LEVEL = 14;
export const MAX_GEAR_BAG = 40; // pkg/wendao/equip.go
const PITY_MAX = 5;
const amount = (n) =>
  Number.isFinite(n) && n > 0 ? Math.min(Math.trunc(n), MAX_SAFE) : 0;
const stock = (n) => (Number.isSafeInteger(n) && n > 0 ? n : 0);
const count = (n, fallback = 0) => {
  if (n == null) return fallback;
  return Number.isFinite(n) && n >= 0
    ? Math.min(Math.trunc(n), MAX_SAFE)
    : fallback;
};
const EMPTY_RECORD = Object.freeze(Object.create(null));
// Keep the legacy array shape while distinguishing unavailable data from an empty bag.
export const MISSING_GEAR_BAG = Object.freeze([]);

function own(source, key) {
  try {
    if (source && typeof source === 'object' && Object.hasOwn(source, key))
      return source[key];
  } catch {
    // An unreadable field must not discard the rest of the snapshot.
  }
}
export { own as readForgeField };

export function forgeArrayLength(value) {
  try {
    if (!Array.isArray(value)) return null;
    const n = own(value, 'length');
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

export function forgeRecord(value) {
  try {
    if (value && typeof value === 'object' && !Array.isArray(value))
      return value;
  } catch {
    // Revoked proxy.
  }
}

const record = (value) => forgeRecord(value) ?? EMPTY_RECORD;
const STONE_BY_REALM = [120, 220, 380, 620, 960, 1500, 2400];
export const CATALYSTS = Object.freeze(['', 'zhuguo', 'lingzhi', 'lotus']);
const BASE_ODDS = [
  [55, 33, 10, 2, 0],
  [35, 38, 20, 6, 1],
  [20, 34, 28, 14, 4],
  [10, 24, 34, 23, 9],
  [4, 16, 32, 32, 16],
];

export function catalystKey(key) {
  if (key === 'zhu_guo') return 'zhuguo';
  return CATALYSTS.includes(key) ? key : '';
}

function catalystKeys(rules) {
  const catalysts = own(rules, 'catalysts');
  const length = forgeArrayLength(catalysts);
  if (!length || length > CATALYSTS.length) return CATALYSTS;
  const keys = [];
  for (let i = 0; i < length; i++) {
    const key = catalystKey(own(own(catalysts, i), 'key'));
    if (!keys.includes(key)) keys.push(key);
  }
  return keys.length ? keys : CATALYSTS;
}

// 后端的概率是五个整数且总和为 100。旧档或异常响应也必须保持这个契约。
function normalizeOdds(raw, fallback = BASE_ODDS[0]) {
  const source = Array.isArray(raw) ? raw : fallback;
  const values = Array.from({ length: 5 }, (_, index) => {
    const value = own(source, index);
    return Number.isFinite(value) && value > 0 ? Math.min(value, MAX_SAFE) : 0;
  });
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!Number.isFinite(total) || total <= 0) {
    if (source !== fallback && Array.isArray(fallback)) {
      return normalizeOdds(fallback, [100, 0, 0, 0, 0]);
    }
    return [100, 0, 0, 0, 0];
  }
  if (total === 100) return values;

  const scaled = values.map((value) => (value * 100) / total);
  const normalized = scaled.map(Math.floor);
  let remainder = 100 - normalized.reduce((sum, value) => sum + value, 0);
  const order = scaled
    .map((value, index) => ({ index, fraction: value - normalized[index] }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let index = 0; remainder > 0; index++, remainder--) {
    normalized[order[index % order.length].index]++;
  }
  return normalized;
}

function ironVeinTide(hero) {
  const spec = own(own(hero, 'tide'), 'tide');
  return own(spec, 'key') === 'iron_vein' ? spec : null;
}

export function dismantleBonusPct(hero, tide = ironVeinTide(hero)) {
  const iron = tide ? stock(own(tide, 'second_pct')) || 20 : 0;
  const divination = own(hero, 'divination');
  return (
    iron +
    (own(divination, 'blessing') === 'forge'
      ? stock(own(divination, 'bonus'))
      : 0)
  );
}

// 只向 memo 面板传数值和视图里已有的稳定引用。今日报价已含玄铁脉涌折扣。
export function forgeView(input) {
  const hero = record(own(input, 'hero'));
  const rules = record(own(input, 'rules'));
  const res = record(own(input, 'res'));
  const rare = record(own(input, 'rare'));
  const realm = Math.min(amount(own(hero, 'realm')), STONE_BY_REALM.length - 1);
  const costs = own(rules, 'forge_costs');
  const length = forgeArrayLength(costs);
  const base = length ? record(own(costs, Math.min(realm, length - 1))) : null;
  const tide = ironVeinTide(hero);
  const discount = tide ? count(own(tide, 'bonus_pct'), 15) : 0;
  const price = (n) =>
    discount
      ? Math.max(1, Math.floor((amount(n) * (100 - discount) + 50) / 100))
      : amount(n);
  const pity = record(own(hero, 'forge_pity'));
  const rawPoints = own(pity, 'points');
  const rawMax = own(pity, 'max');
  const max = Math.min(count(rawMax, PITY_MAX) || PITY_MAX, PITY_MAX);
  const quotedCost = record(own(hero, 'forge_cost'));
  const bag = own(hero, 'gear_bag');
  let gearBag = MISSING_GEAR_BAG;
  try {
    if (Array.isArray(bag)) gearBag = bag;
  } catch {
    // A revoked bag is unavailable, not a verified empty collection.
  }
  const summary = record(own(hero, 'equip_summary'));
  const equipped = own(summary, 'equipped');
  const quotedStone = amount(own(quotedCost, 'stone'));
  const quotedOre = amount(own(quotedCost, 'ore'));
  const baseStone = amount(own(base, 'stone')) || STONE_BY_REALM[realm];
  const baseOre = amount(own(base, 'ore')) || STONE_BY_REALM[realm] / 2;
  return {
    rules,
    realm,
    level: Math.min(
      amount(own(record(own(hero, 'cave')), 'forge')),
      MAX_FORGE_LEVEL,
    ),
    odds: record(own(hero, 'forge_odds')),
    luck: amount(own(record(own(hero, 'meridian_summary')), 'forge_luck_pct')),
    pity,
    rawPoints,
    rawMax,
    points: Math.min(amount(rawPoints), max),
    max,
    stoneCost: quotedStone || price(baseStone),
    oreCost: quotedOre || price(baseOre),
    gearBag,
    equipped: equipped === undefined ? undefined : record(equipped),
    equip: record(own(hero, 'equip')),
    fightMods: own(hero, 'fight_mods') ?? own(summary, 'total_mods'),
    dismantleBonus: dismantleBonusPct(hero, tide),
    essence: stock(own(hero, 'essence')),
    stone: stock(own(res, 'stone')),
    ore: stock(own(res, 'ore')),
    zhuguo: stock(own(rare, 'zhuguo')),
    lingzhi: stock(own(rare, 'lingzhi')),
    lotus: stock(own(rare, 'lotus')),
  };
}

function shift(odds, from, to, n) {
  if (!Array.isArray(odds) || from < 0 || to < 0 || from >= 5 || to >= 5) {
    return;
  }
  const moved = Math.min(
    Math.max(0, odds[from] || 0),
    Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0,
  );
  odds[from] -= moved;
  odds[to] += moved;
}

// hero.forge_odds 已是最终概率。旧视图依次应用器室与灵药、阴维脉、天火共鸣。
export function forgeQualityOdds(view, catalyst = '') {
  const safeView = record(view);
  const key = catalystKey(catalyst);
  const quoted = own(own(safeView, 'odds'), key);
  if (forgeArrayLength(quoted) === 5) return normalizeOdds(quoted);
  const index = Math.max(0, amount(safeView.level) - 1);
  const rows = own(own(safeView.rules, 'odds'), key);
  const length = forgeArrayLength(rows);
  const row = length ? own(rows, Math.min(index, length - 1)) : null;
  const fallback = BASE_ODDS[Math.min(4, Math.floor(index / 2))];
  const odds = normalizeOdds(row, fallback);
  // EquipRules.odds 按灵药分列，只有缺少对应规则时才手动移权重。
  if (!Array.isArray(row)) {
    if (key === 'zhuguo') {
      shift(odds, 0, 1, 15);
      shift(odds, 1, 2, 10);
      shift(odds, 2, 3, 4);
    } else if (key === 'lingzhi') {
      shift(odds, 0, 2, 20);
      shift(odds, 1, 3, 14);
      shift(odds, 2, 4, 6);
    } else if (key === 'lotus') {
      shift(odds, 0, 3, 25);
      shift(odds, 1, 3, 20);
      shift(odds, 2, 4, 14);
      shift(odds, 3, 4, 6);
    }
  }
  const luck = amount(safeView.luck);
  shift(odds, 0, 2, luck);
  shift(odds, 1, 3, (luck * 3) / 4);
  shift(odds, 2, 4, luck / 2);
  if (amount(safeView.points) === amount(safeView.max)) {
    shift(odds, 3, 4, odds[3] / 4);
    for (let q = 0; q < 3; q++) shift(odds, q, 3, odds[q]);
  }
  return normalizeOdds(odds);
}

function materials(view, cost) {
  const safeView = record(view);
  const items = [];
  let limit = Infinity;
  for (const [key, rawNeed] of Object.entries(record(cost))) {
    const need = amount(rawNeed);
    if (need <= 0) continue;
    const have = amount(safeView[key]);
    items.push({ key, need, have, missing: Math.max(0, need - have) });
    limit = Math.min(limit, Math.floor(have / need));
  }
  return {
    items,
    limit: items.length && Number.isFinite(limit) ? Math.max(0, limit) : 0,
  };
}

// 同一境界、同一品质的新锻法器主属性，未计注灵与附魔。
export function forgeBaseAffixes(r, q) {
  const realm = Math.min(amount(r), STONE_BY_REALM.length - 1);
  const quality = Math.min(amount(q), 4);
  return [
    { key: 'weapon_charm', stat: 'damage', val: 4 + realm * 3 + quality * 4 },
    { key: 'robe', stat: 'vigor', val: 10 + realm * 8 + quality * 10 },
    { key: 'pendant', stat: 'regen', val: 8 + realm * 5 + quality * 7 },
    { key: 'boots', stat: 'speed', val: 4 + realm * 2 + quality * 3 },
  ];
}

// The codex also inspects these items for set and ascension previews. Project
// once, preserving bag occupancy even when an entry has no usable identity.
export function readForgeInventory(bag, equipped, equip) {
  const cache = new WeakMap();
  const gear = (raw) => {
    const item = forgeRecord(raw);
    if (!item) return null;
    if (!cache.has(item)) {
      cache.set(item, {
        id: own(item, 'id'),
        slot: own(item, 'slot'),
        quality: own(item, 'quality'),
        element: own(item, 'element'),
        enhance: own(item, 'enhance'),
      });
    }
    return cache.get(item);
  };
  const length = bag === MISSING_GEAR_BAG ? null : forgeArrayLength(bag);
  const gearBag =
    length === null || length > MAX_GEAR_BAG
      ? null
      : Array.from({ length }, (_, i) => gear(own(bag, i)));
  const summary = record(equipped);
  const equippedIds = record(equip);
  const worn = Object.create(null);
  const ids = Object.create(null);
  for (const slot of EQUIP_SLOTS) {
    const item = gear(own(summary, slot));
    if (item?.element !== undefined) worn[slot] = item;
    ids[slot] = own(equippedIds, slot);
  }
  return { gearBag, occupied: length ?? 0, equipped: worn, equip: ids };
}

function forgeSlots(realm, { equipped, equip }, byId, q) {
  const slots = forgeBaseAffixes(realm, q);
  for (const slot of slots) {
    const gear = byId.get(equip[slot.key]);
    const worn = equipped[slot.key] ?? (gear?.slot === slot.key ? gear : null);
    const rawElement = worn?.element;
    slot.element =
      Number.isInteger(rawElement) && rawElement >= 0 && rawElement <= 4
        ? rawElement
        : undefined;
  }
  return slots;
}

export function deriveForgeCodex(view, catalyst = '', quality = 3, inventory) {
  const safeView = record(view);
  const rules = record(safeView.rules);
  const level = Math.min(amount(safeView.level), MAX_FORGE_LEVEL);
  const max = Math.min(count(safeView.max, PITY_MAX) || PITY_MAX, PITY_MAX);
  const points = Math.min(amount(safeView.points), max);
  const items =
    inventory ??
    readForgeInventory(
      own(safeView, 'gearBag'),
      own(safeView, 'equipped'),
      own(safeView, 'equip'),
    );
  const byId = indexGearBag(items.gearBag);
  const maxBag = Math.min(
    count(own(rules, 'max_bag'), MAX_GEAR_BAG),
    MAX_GEAR_BAG,
  );
  const free = Math.max(0, maxBag - items.occupied);
  const keys = catalystKeys(rules);
  const plans = keys.map((key) => {
    const cost = {
      stone: amount(safeView.stoneCost),
      ore: amount(safeView.oreCost),
    };
    if (key) cost[key] = 1;
    const budget = materials(safeView, cost);
    return {
      key,
      odds: forgeQualityOdds(safeView, key),
      ...budget,
      availableNow: level > 0 ? Math.min(free, budget.limit) : 0,
    };
  });
  const selected =
    plans.find((plan) => plan.key === catalystKey(catalyst)) ?? plans[0];
  const safeQuality = Math.min(amount(quality), 4);
  const slots = forgeSlots(safeView.realm, items, byId, safeQuality);
  const setRules = Array.isArray(rules.sets) ? rules.sets : [];
  const sets = setRules.map((rawRule) => {
    const { element, two, four } = record(rawRule);
    const safeElement = Math.min(amount(element), 4);
    const safeTwo = record(two);
    const safeFour = record(four);
    const setCount = slots.filter(
      (slot) => slot.element === safeElement,
    ).length;
    return {
      element: safeElement,
      count: setCount,
      two: safeTwo,
      four: safeFour,
      activeTwo: setCount >= 2,
      activeFour: setCount >= 4,
    };
  });

  const total = { essence: 0, stone: 0, ore: 0 };
  const steps = [];
  for (let from = 0; from < MAX_GEAR_ENHANCE; from++) {
    const { essence, cost } = enhanceGearCost(rules, safeQuality, from);
    const safeCost = record(cost);
    const step = {
      essence: amount(essence),
      stone: amount(safeCost.stone),
      ore: amount(safeCost.ore),
    };
    for (const key of Object.keys(total)) {
      total[key] = Math.min(MAX_SAFE, total[key] + step[key]);
    }
    steps.push({ from, ...materials(safeView, step) });
  }

  const ascendCost = {
    essence: count(rules.ascend_essence, 180),
    stone: count(rules.ascend_stone, 1200),
  };
  const ascendRare = catalystKey(rules.ascend_rare) || 'lotus';
  ascendCost[ascendRare] = count(rules.ascend_rare_count, 2);
  const ascend = materials(safeView, ascendCost);
  const eligible = [...byId.values()].filter(
    (gear) => gear.quality === 3 && gear.enhance === MAX_GEAR_ENHANCE,
  ).length;

  return {
    plans,
    selected,
    free,
    // 满槽后的下一锻才保底。提前出高品会重置进度。
    toFill: max - points,
    guaranteedWithin: max - points + 1,
    slots,
    sets,
    steps,
    total: materials(safeView, total),
    // 从 +0 灵宝起步时，注灵和蜕仙会消耗同一份库存。
    toImmortal:
      safeQuality === 3
        ? materials(safeView, {
            ...total,
            ...ascendCost,
            essence: total.essence + ascendCost.essence,
            stone: total.stone + ascendCost.stone,
          })
        : null,
    ascend: {
      ...ascend,
      eligible,
      availableNow: level > 0 ? Math.min(eligible, ascend.limit) : 0,
    },
  };
}
