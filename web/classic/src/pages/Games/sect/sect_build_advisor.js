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
  ARRAY_COSTS,
  ARRAY_MAX_LEVEL,
  ARRAY_MIN_HALL,
  ARRAY_STANCES,
} from './array_advisor';

// pkg/wendao/content.go · BuildingOrder, buildingSpecs, MaxBuildingLevel.
// The exponent for the *next* tier is the current level, even for a new build.
const BUILDINGS = {
  hall: { base: { stone: 150, ore: 25, rep: 15 }, growth: 2.25 },
  field: { base: { stone: 60, ore: 8 }, growth: 1.95 },
  mine: { base: { stone: 120 }, growth: 1.95 },
  array: { base: { stone: 90, ore: 15 }, growth: 2 },
  alchemy: { base: { stone: 120, herb: 60, ore: 20 }, growth: 2 },
  library: { base: { stone: 160, ore: 40, rep: 8 }, growth: 2.05 },
};
const ORDER = Object.keys(BUILDINGS);
const MAX_LEVEL = 10;
const RECIPES = {
  1: ['heal'],
  2: ['qi', 'peiyuan'],
  3: ['break'],
  5: ['marrow'],
};

// treasure_shop.go · newTreasureShop. The undiscounted price per unit
// is invariant across realms. Use tenths of a stone to keep the sums exact.
const TENTHS = { stone: 10, herb: 5, ore: 8 };

export function isSectBuildingLevel(level) {
  return Number.isInteger(level) && level >= 0 && level <= MAX_LEVEL;
}

function stock(inventory, key) {
  if (!inventory || typeof inventory !== 'object' || Array.isArray(inventory))
    return null;
  // Go Cost omits zero fields. A malformed balance cannot fund an upgrade.
  if (!Object.hasOwn(inventory, key)) return 0;
  const n = inventory[key];
  return Number.isSafeInteger(n) && n >= 0 ? n || 0 : null;
}

// Only scalar snapshot fields cross React.memo, even if a parent rebuilds
// its list. Missing buildings are unknown, distinct from explicit level 0.
export function sectBuildAdvisorView(sect) {
  const array = sect?.grand_array;
  const unlocked = array?.unlocked ?? true;
  const view = {
    isBuildView: true,
    founded: sect?.founded == null || sect.founded === true,
    stone: stock(sect?.res, 'stone'),
    herb: stock(sect?.res, 'herb'),
    ore: stock(sect?.res, 'ore'),
    rep: stock(sect?.res, 'rep'),
    zhuguo: stock(sect?.rare, 'zhuguo'),
    lingzhi: stock(sect?.rare, 'lingzhi'),
    grand_array: Number.isInteger(array?.level) ? array.level : null,
    element: Number.isInteger(array?.element) ? array.element : 0,
    grand_arrayBlocked: typeof unlocked === 'boolean' ? !unlocked : null,
    grand_arrayUpgrading:
      array?.upgrading === true || array?.status === 'upgrading',
  };
  const list = Array.isArray(sect?.buildings) ? sect.buildings : [];
  for (let i = 0; i < Math.min(list.length, ORDER.length); i++) {
    const b = list[i];
    const key = b?.key;
    if (
      typeof key !== 'string' ||
      !Object.hasOwn(BUILDINGS, key) ||
      Object.hasOwn(view, key)
    )
      continue;
    const blocked = b.blocked ?? false;
    view[key] = isSectBuildingLevel(b.level) ? b.level : null;
    view[key + 'Blocked'] = typeof blocked === 'boolean' ? blocked : null;
    // Sect.upgrade settles immediately. Honor explicit busy markers on
    // partial snapshots without inferring a duration or a completion time.
    view[key + 'Upgrading'] = b.upgrading === true || b.status === 'upgrading';
  }
  return view;
}

function upgradeCost(key, level) {
  if (key === 'grand_array') return { ...ARRAY_COSTS[level + 1] };
  const { base, growth } = BUILDINGS[key];
  const factor = growth ** level;
  const cost = {};
  for (const [resource, amount] of Object.entries(base)) {
    if (key === 'hall' && level === 1 && resource === 'ore') continue;
    cost[resource] = Math.round(amount * factor);
  }
  return cost;
}

// view.go · buildingEffect (base production only), garden.go · PlotCount.
// Pills with alternative recipes unlock only once per resulting pill.
function benefit(key, next, element) {
  switch (key) {
    case 'hall':
      return {
        resource: 'stone',
        perHour: 20,
        cap: 1,
        missions: next % 3 === 0 ? 1 : 0,
      };
    case 'field':
      return {
        resource: 'herb',
        perHour: 25,
        plots: next === 1 ? 2 : next % 2 === 0 ? 1 : 0,
        // garden.go cropYieldMultiplier only boosts bulk crops after tier 1.
        field_yield_pct: next > 1 ? 10 : 0,
      };
    case 'mine':
      return { resource: 'ore', perHour: 12 };
    case 'array':
      return { resource: 'stone', perHour: 30, cultivate_pct: 6 };
    case 'alchemy':
      return { double_pct: 4, unlocks: [...(RECIPES[next] ?? [])] };
    case 'library':
      return { power_pct: 6, mission_pct: 2 };
    case 'grand_array': {
      const stance = ARRAY_STANCES[element] ?? ARRAY_STANCES[0];
      return { stance: stance.name, ...stance.per };
    }
  }
}

const STATUS_ORDER = {
  ready: 0,
  short: 1,
  locked: 2,
  unknown: 3,
  upgrading: 4,
  max: 5,
};

function comparePayback(a, b) {
  if (a.paybackHours == null || b.paybackHours == null)
    return Number(b.paybackHours != null) - Number(a.paybackHours != null);
  return a.paybackHours - b.paybackHours;
}

// Distinguish the scalar projection from a raw Sect snapshot independently
// of any extra resource fields on the snapshot.
export function deriveSectBuildAdvisor(snapshot) {
  const view =
    snapshot?.isBuildView === true ? snapshot : sectBuildAdvisorView(snapshot);
  const unfounded = view.founded === false || view.hall === 0;
  const rows = [];
  const hall =
    isSectBuildingLevel(view.hall) && view.hall > 0 ? view.hall : null;
  for (const key of [...ORDER, 'grand_array']) {
    const level = view[key];
    const maxLevel = key === 'grand_array' ? ARRAY_MAX_LEVEL : MAX_LEVEL;
    if (unfounded || !Number.isInteger(level) || level < 0 || level > maxLevel)
      continue;
    const row = { key, level: level || 0, maxLevel };
    rows.push(row);
    if (level === maxLevel || view[key + 'Upgrading']) {
      row.status = level === maxLevel ? 'max' : 'upgrading';
      continue;
    }

    const nextLevel = level + 1;
    const requiredHall =
      key === 'hall' ? 0 : key === 'grand_array' ? ARRAY_MIN_HALL : nextLevel;
    const cost = upgradeCost(key, level);
    const gain = benefit(key, nextLevel, view.element);
    const missing = {};
    let unknownStock = false;
    let shortfall = 0;
    let bottlenecks = [];
    for (const [resource, need] of Object.entries(cost)) {
      const have = view[resource];
      if (!Number.isSafeInteger(have) || have < 0) {
        unknownStock = true;
        continue;
      }
      if (have >= need) continue;
      const gap = need - have;
      missing[resource] = gap;
      // Compare fractions of each requirement, never add unlike resources.
      const fraction = gap / need;
      if (fraction > shortfall) {
        shortfall = fraction;
        bottlenecks = [];
      }
      if (fraction === shortfall) bottlenecks.push(resource);
    }
    const blocked = view[key + 'Blocked'];
    let status = shortfall ? 'short' : 'ready';
    if (blocked || (hall !== null && requiredHall > hall)) status = 'locked';
    else if (blocked === null || hall === null || unknownStock)
      status = 'unknown';
    let paybackHours = null;
    if (gain.perHour) {
      const investment =
        cost.stone * TENTHS.stone + (cost.ore ?? 0) * TENTHS.ore;
      paybackHours = investment / (gain.perHour * TENTHS[gain.resource]);
    }
    Object.assign(row, {
      nextLevel,
      requiredHall,
      cost,
      gain,
      missing,
      unknownStock,
      shortfall,
      bottlenecks: unknownStock ? [] : bottlenecks,
      status,
      paybackHours,
    });
  }

  // Compare independent next steps against one balance. Prefer a hall that
  // removes gates, then new slots/recipes, then the shortest base payback.
  const released = rows
    .filter(
      (r) =>
        hall !== null && r.status === 'locked' && r.requiredHall === hall + 1,
    )
    .map((r) => r.key);
  for (const row of rows) {
    const gain = row.gain;
    row.opensGate = row.key === 'hall' && released.length > 0;
    row.unlock = Boolean(
      gain?.missions || gain?.plots || gain?.unlocks?.length || row.level === 0,
    );
  }
  rows.sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      Number(b.opensGate) - Number(a.opensGate) ||
      Number(b.unlock) - Number(a.unlock) ||
      comparePayback(a, b),
  );
  const gaps = rows
    .filter((r) => r.bottlenecks?.length)
    .sort((a, b) => a.shortfall - b.shortfall);
  const recommendation = rows.find((r) => r.status === 'ready') ?? null;
  return {
    unfounded,
    rows,
    released,
    recommendation,
    // When nothing is affordable, save for the closest eligible tier.
    saveFor: recommendation
      ? null
      : (gaps.find((r) => r.status === 'short') ?? null),
    payback: rows.filter((r) => r.paybackHours != null).sort(comparePayback),
    gaps,
    // A missing balance prevents ranking, but cannot erase known deficits.
    partialGaps: rows.filter((r) => r.unknownStock && r.shortfall > 0),
  };
}
