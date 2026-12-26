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

import { OFFICER_POSTS, RESOURCES } from './text';
import { officerRankScore, snapshotOfficerBonus } from './officers_advisor';

// pkg/wendao/content.go: MaxCraft, MaxBuildingLevel and alchemyDouble.
export const MAX_CRAFT = 10;
const MAX_LEVEL = 10;
const DOUBLE_PER_LEVEL = 4;
// The batch exchange property is specific to these Go Pills. Validate the
// snapshot against them, never fill in missing costs or unlocks. The tests
// check each entry against content.go, including the two alternate recipes.
const RECIPES = [
  { id: 'heal', level: 1, stone: 20, herb: 40 },
  { id: 'qi', level: 2, stone: 40, herb: 80 },
  { id: 'peiyuan', level: 2, stone: 40, rare: 'zhuguo' },
  { id: 'break', level: 3, stone: 150, herb: 200, ore: 60 },
  { id: 'break_lingzhi', level: 3, stone: 100, rare: 'lingzhi' },
  { id: 'marrow', level: 5, stone: 600, herb: 600, ore: 300 },
  { id: 'marrow_lotus', level: 5, stone: 300, ore: 100, rare: 'lotus' },
];
// officers.go officerPostBonus: one percentage point per rank.
const BASE_DISCOUNT = 10;
const MAX_DISCOUNT = 20;
const valid = (n, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
const bounded = (rows, limit) =>
  Array.isArray(rows) ? rows.slice(0, limit) : [];

export const alchemyStock = (n) => (valid(n) ? n : 0);

// Use the same per-request rounding in the existing craft controls and plan.
// officers.go officerCraftCost discounts neither ore/renown nor rare plants.
export function scaleCost(cost, count, discPct = 0) {
  const scaled = {};
  for (const [key, value] of Object.entries(cost || {})) {
    const raw = value * count;
    if (discPct > 0 && (key === 'stone' || key === 'herb') && raw > 0) {
      scaled[key] = Math.max(1, Math.round((raw * (100 - discPct)) / 100));
    } else {
      scaled[key] = raw;
    }
  }
  return scaled;
}

export function alchemyRecipes(recipes, alchemy) {
  const seen = new Set();
  const accepted = [];
  for (const spec of bounded(recipes, RECIPES.length)) {
    const rule = RECIPES.find((r) => r.id === spec?.id);
    if (
      !rule ||
      seen.has(spec.id) ||
      spec.key !== spec.id.split('_')[0] ||
      spec.alchemy !== rule.level ||
      (spec.rare ?? '') !== (rule.rare ?? '')
    )
      continue;
    // A locked recipe may only carry its identity and level gate.
    const cost = {};
    if (spec.alchemy <= alchemy) {
      if ((spec.rare_n ?? 0) !== (rule.rare ? 1 : 0)) continue;
      // Project just the four Go Cost fields. Never iterate or spread an
      // untrusted cost object, which may have arbitrarily many extra keys.
      if (!RESOURCES.every((k) => (spec.cost?.[k] ?? 0) === (rule[k] ?? 0)))
        continue;
      for (const k of RESOURCES) if (spec.cost[k]) cost[k] = spec.cost[k];
    }
    seen.add(spec.id);
    const { id, key, rare, rare_n } = spec;
    accepted.push({ id, key, alchemy: spec.alchemy, cost, rare, rare_n });
  }
  return accepted;
}

// Only pass scalar effects and stable snapshot slices through React.memo.
// elixir.go sectAlchemy.doublePct concerns output, never material discounts.
export function sectAlchemyAdvisorView(input) {
  const sect = input?.sect === undefined ? input : input.sect;
  const buildings = bounded(sect?.buildings, 6);
  const hall = buildings.find((b) => b?.key === 'hall');
  const building = buildings.find((b) => b?.key === 'alchemy');
  // path.go IsFounded requires a positive hall level. A compact view may
  // omit the hall, but an explicit zero must never enable the craft controls.
  const founded =
    !!sect &&
    typeof sect === 'object' &&
    !Array.isArray(sect) &&
    (sect.founded === undefined || sect.founded === true) &&
    (!hall || valid(hall.level, 1, MAX_LEVEL));
  const level = sect?.alchemy ?? building?.level;
  const alchemy = founded && valid(level, 0, MAX_LEVEL) ? level : 0;
  const base = sect?.buildingPct ?? building?.current?.double_pct;
  const array = sect?.arrayPct ?? sect?.grand_array?.bonus?.double_pill_pct;
  const manual = sect?.manualPct ?? sect?.manual_bonuses?.double_pill_pct;
  const buildingPct =
    alchemy && valid(base, 0, 100) ? base : alchemy * DOUBLE_PER_LEVEL;
  const arrayPct = founded && valid(array, 0, 100) ? array : 0;
  const manualPct = founded && valid(manual, 0, 100) ? manual : 0;
  // OfficerSlotView includes suspended effects. Only OfficerBonus is live.
  const disc = sect?.discPct ?? sect?.officer_bonus?.alchemy_disc;
  const discPct =
    snapshotOfficerBonus('alchemy', { alchemy_disc: disc }).alchemy_disc ?? 0;
  return {
    founded,
    alchemy,
    discPct: founded ? discPct : 0,
    buildingPct,
    arrayPct,
    manualPct,
    doublePct: Math.min(100, buildingPct + arrayPct + manualPct),
    officers: sect?.officers,
    disciples: sect?.disciples,
    recipes: sect?.recipes,
    pills: sect?.pills,
    res: sect?.res,
    rare: sect?.rare,
  };
}

function discountPath(view) {
  const seat = bounded(view.officers, OFFICER_POSTS.length).find(
    (slot) => slot?.post === 'alchemy',
  );
  // sect.go Sect.Cap = 2 + hall level.
  const holder = valid(seat?.disciple_id, 1)
    ? bounded(view.disciples, 2 + MAX_LEVEL).find(
        (d) => d?.id === seat.disciple_id,
      )
    : null;
  const score = officerRankScore(holder);
  const rank = view.discPct ? view.discPct - BASE_DISCOUNT : null;
  const verified = score !== null && score === rank && !seat?.suspended;
  return {
    base: BASE_DISCOUNT,
    cap: MAX_DISCOUNT,
    rank,
    next: view.discPct
      ? Math.min(MAX_DISCOUNT, view.discPct + 1)
      : BASE_DISCOUNT,
    suspended: !view.discPct && seat?.suspended === true,
    realm: verified ? (holder.realm - 1) * 2 : null,
    talent: verified ? holder.talent - 1 : null,
  };
}

function capacity(keys, stock, cost) {
  let count = Number.MAX_SAFE_INTEGER;
  for (const k of keys) count = Math.min(count, Math.floor(stock[k] / cost[k]));
  return count;
}

// For the Go recipes, batches reduce to the cheapest sizes for stones (a)
// and herbs (b), plus at most one smaller remainder. The test checks this
// exchange property for every recipe, discount and pair of remainders.
function batchPlan(keys, stock, costs, a, b) {
  const full = capacity(keys, stock, costs[MAX_CRAFT]);
  let total = full * MAX_CRAFT;
  const left = {};
  for (const k of keys) left[k] = stock[k] - full * costs[MAX_CRAFT][k];
  for (let r = MAX_CRAFT - 1; r > 0; r--) {
    if (capacity(keys, left, costs[r]) > 0) {
      total += r;
      break;
    }
  }
  let plan = null;
  for (let r = 0; r < Math.min(a, b); r++) {
    for (const k of keys) left[k] = stock[k] - costs[r][k];
    const limit = capacity(keys, left, costs[a]);
    if (limit < 0) continue;
    let pivot = limit;
    if (a !== b) {
      // At the intersection both resources run out. On either side, trading
      // b batches of size a for a of size b has a fixed direction of gain.
      // Check one period on each side, independent of the size of the stock.
      const A = costs[a];
      const B = costs[b];
      const det =
        BigInt(A.herb) * BigInt(B.stone) - BigInt(A.stone) * BigInt(B.herb);
      const delta =
        BigInt(left.herb) * BigInt(B.stone) -
        BigInt(left.stone) * BigInt(B.herb);
      pivot = Math.min(limit, Math.max(0, Number(delta / det)));
    }
    const start = a === b ? limit : Math.max(0, pivot - b);
    const end = Math.min(limit, pivot + b);
    for (let i = start; i <= end; i++) {
      let j = 0;
      if (a !== b) {
        j = Number.MAX_SAFE_INTEGER;
        for (const k of keys) {
          j = Math.min(
            j,
            Math.floor((left[k] - i * costs[a][k]) / costs[b][k]),
          );
        }
      }
      const n = a * i + b * j + r;
      if (n > total && Number.isSafeInteger(n)) {
        total = n;
        plan = [
          [a, i],
          [b, j],
          [r, 1],
        ].filter(([size, times]) => size && times);
      }
    }
  }
  return { total: Math.min(total, Number.MAX_SAFE_INTEGER), plan };
}

function recipePlan(spec, view) {
  const unit = { ...spec.cost };
  if (spec.rare) unit[spec.rare] = spec.rare_n;
  const keys = Object.keys(unit).filter((k) => unit[k] > 0);
  const stock = {};
  for (const k of keys)
    stock[k] = alchemyStock(k === spec.rare ? view.rare?.[k] : view.res?.[k]);
  const costs = [];
  const best = {};
  let maxCraft = 0;
  for (let n = 0; n <= MAX_CRAFT; n++) {
    const cost = scaleCost(unit, n, view.discPct);
    costs.push(cost);
    if (n === 0) continue;
    if (capacity(keys, stock, cost) > 0) maxCraft = n;
    for (const k of keys) {
      if (k !== 'stone' && k !== 'herb') continue;
      const prev = best[k];
      // Break a unit-price tie by the other discounted material, then size.
      const other = k === 'stone' ? 'herb' : 'stone';
      if (
        !prev ||
        cost[k] * prev < costs[prev][k] * n ||
        (cost[k] * prev === costs[prev][k] * n &&
          (cost[other] ?? 0) * prev < (costs[prev][other] ?? 0) * n)
      )
        best[k] = n;
    }
  }
  const a = best.stone ?? best.herb ?? 1;
  const b = best.herb ?? a;
  const atCap = scaleCost(unit, 1, MAX_DISCOUNT);
  const materials = keys.map((key) => {
    const size = best[key] ?? 1;
    return {
      key,
      cost: costs[1][key],
      atCap: atCap[key],
      saved: unit[key] - costs[1][key],
      batch: costs[maxCraft][key],
      bestSize: size,
      bestUnit: costs[size][key] / size,
      missing:
        maxCraft < MAX_CRAFT
          ? Math.max(0, costs[maxCraft + 1][key] - stock[key])
          : 0,
    };
  });
  const have = alchemyStock(view.pills?.[spec.key]);
  return {
    id: spec.id,
    key: spec.key,
    rare: spec.rare,
    have,
    // Sect.craft has no inventory cap. Use one full batch's guaranteed
    // output as a planning target, independent of shop purchases.
    gap: Math.max(0, MAX_CRAFT - have),
    maxCraft,
    materials,
    expected: (maxCraft * (100 + view.doublePct)) / 100,
    ...batchPlan(keys, stock, costs, a, b),
  };
}

export function deriveSectAlchemyAdvisor(input) {
  const view = sectAlchemyAdvisorView(input);
  const {
    founded,
    alchemy,
    discPct,
    buildingPct,
    arrayPct,
    manualPct,
    doublePct,
  } = view;
  const report = {
    founded,
    alchemy,
    discPct,
    buildingPct,
    arrayPct,
    manualPct,
    doublePct,
    discount: discountPath(view),
    unlocked: [],
    locked: [],
    bottlenecks: [],
  };
  if (!founded) return report;
  const blocked = new Map();
  for (const spec of alchemyRecipes(view.recipes, alchemy)) {
    if (spec.alchemy > alchemy) {
      report.locked.push({
        id: spec.id,
        key: spec.key,
        rare: spec.rare,
        level: spec.alchemy,
      });
      continue;
    }
    const row = recipePlan(spec, view);
    for (const { key, missing } of row.materials) {
      if (missing) blocked.set(key, (blocked.get(key) ?? 0) + 1);
    }
    report.unlocked.push(row);
  }
  const peak = Math.max(0, ...blocked.values());
  for (const [key, count] of blocked) {
    if (count === peak) report.bottlenecks.push({ key, count });
  }
  return report;
}
