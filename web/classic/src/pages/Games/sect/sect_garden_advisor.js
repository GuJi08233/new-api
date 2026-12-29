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

// pkg/wendao/garden.go: Crops before gardenView adjusts seconds and yield.
// Seed costs, unlocks and adjusted amounts come from the delivered CropSpec.
const CROPS = new Map([
  ['qingcao', { hours: 1, product: 'herb', base: 60 }],
  ['xueshen', { hours: 2, product: 'heal', base: 2 }],
  ['tieteng', { hours: 3, product: 'ore', base: 90 }],
  ['zhuguo', { hours: 6, product: 'zhuguo', base: 2 }],
  ['lingzhi', { hours: 8, product: 'lingzhi', base: 1 }],
  ['lotus', { hours: 12, product: 'lotus', base: 1 }],
]);
export const isGardenCrop = (key) => CROPS.has(key);
const MAX_PLOTS = 7;
const MAX_WATERS = 3;
const MAX_PICKS = 2;
const PICK_SHARE_PCT = 10;
const FIELD_YIELD = 0.1;
const PICK_GRACE = 30 * 60;
const MAX_LEVEL = 10; // content.go MaxBuildingLevel
const valid = (n, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
const amount = (n, max) => (valid(n, 1, max) ? n : 0);

// Preserve plot indices even if an array slot or one of its fields throws.
export function gardenRows(rows, limit, read) {
  const result = [];
  let size;
  try {
    if (!Array.isArray(rows)) return result;
    size = Math.min(rows.length, limit);
  } catch {
    return result;
  }
  for (let i = 0; i < size; i++) {
    try {
      const row = Object.hasOwn(rows, i) ? rows[i] : undefined;
      result.push(read ? read(row) : row);
    } catch {
      result.push(null);
    }
  }
  return result;
}

function plotCount(level) {
  return level > 0 ? Math.min(2 + Math.floor(level / 2), MAX_PLOTS) : 0;
}

// Keep the original indices for harvest/uproot even when a plot is unreadable.
// These bounds are GardenView.Plots, Crops and maxGardenLog.
export function gardenBoard(garden) {
  const seen = new Set();
  const crops = gardenRows(garden?.crops, CROPS.size, (crop) => {
    const spec = CROPS.get(crop?.key);
    if (!spec || seen.has(crop.key)) return null;
    if (!valid(crop.field, 1, MAX_LEVEL)) return null;
    if (
      crop.pill != null &&
      (spec.product !== 'heal' || crop.pill !== spec.product)
    )
      return null;
    if (
      crop.rare != null &&
      (spec.product !== crop.key || crop.rare !== spec.product)
    )
      return null;
    if (crop.seconds != null && !valid(crop.seconds, 60, spec.hours * 3600))
      return null;
    if (crop.n != null && crop.n !== spec.base) return null;
    if (
      RESOURCES.some(
        (k) =>
          (crop.seed?.[k] !== undefined && !valid(crop.seed[k])) ||
          (crop.yield?.[k] !== undefined && !valid(crop.yield[k])),
      )
    )
      return null;
    seen.add(crop.key);
    return crop;
  }).filter(Boolean);
  return {
    plots: gardenRows(garden?.plots, MAX_PLOTS, (plot) => {
      if (!plot || typeof plot !== 'object' || Array.isArray(plot)) return null;
      if (plot.crop !== undefined && typeof plot.crop !== 'string') return null;
      return {
        crop: plot.crop,
        planted: amount(plot.planted),
        ripe: valid(plot.ripe, 1) ? plot.ripe : undefined,
        waters: amount(plot.waters, MAX_WATERS),
        picks: amount(plot.picks, MAX_PICKS),
        taken: amount(plot.taken, MAX_PICKS * PICK_SHARE_PCT),
      };
    }),
    crops,
    log: gardenRows(garden?.log, 12).filter(Boolean),
    harvests: garden?.harvests,
  };
}

const own = (source, key) =>
  source != null && Object.hasOwn(source, key) ? source[key] : undefined;

export function gardenAlmanacOf(input, read = own) {
  try {
    const nested = read(input, 'sect');
    const sect = nested ?? input;
    return (
      read(input, 'almanac') ??
      read(nested, 'almanac') ??
      read(sect, 'garden_almanac') ??
      read(read(sect, 'garden'), 'almanac')
    );
  } catch {
    return undefined;
  }
}

// The almanac needs only the board and calendar fields. The grid supplies
// one cached reader for this view and the nested almanac.
export function gardenAlmanacView(sect, read = own) {
  const garden = read(sect, 'garden');
  const buildings = gardenRows(read(sect, 'buildings'), 6); // content.go BuildingOrder
  const bumper = read(sect, 'bumper') ?? read(garden, 'bumper');
  const waterBumper = read(sect, 'waterBumper') ?? read(garden, 'water_bumper');
  return {
    founded: read(sect, 'founded'),
    snapshotAt: read(sect, 'snapshotAt') ?? read(sect, 'now'),
    field:
      read(sect, 'field') ?? buildings.find((b) => read(b, 'key') === 'field'),
    hall:
      read(sect, 'hall') ?? buildings.find((b) => read(b, 'key') === 'hall'),
    res: read(sect, 'res'),
    plots: read(sect, 'plots') ?? read(garden, 'plots'),
    crops: read(sect, 'crops') ?? read(garden, 'crops'),
    bumper: valid(bumper, 0, 100) ? bumper || 0 : 10,
    waterBumper: valid(waterBumper, 0, 100) ? waterBumper || 0 : 5,
    day: read(sect, 'day') ?? read(read(sect, 'daily'), 'day'),
  };
}

// Only server snapshot references and scalar values cross React.memo.
export function sectGardenAdvisorView(input) {
  try {
    const sect = own(input, 'sect') ?? input;
    return {
      ...gardenAlmanacView(sect),
      term: sect?.term ?? gardenAlmanacOf(sect)?.term,
      // officers.go OfficerGarden, chronicle.go shelter and sect_array.go wood.
      timeCut: amount(
        sect?.timeCut ?? sect?.officer_bonus?.garden_time_pct,
        25,
      ),
      steward: amount(sect?.steward ?? sect?.officer_bonus?.garden_yield, 25),
      chronicle: amount(
        sect?.chronicle ?? sect?.chronicle_bonus?.garden_yield,
        5,
      ),
      wood: amount(sect?.wood ?? sect?.grand_array?.bonus?.garden_yield, 30),
    };
  } catch {
    return EMPTY_VIEW;
  }
}

const EMPTY_VIEW = Object.freeze(sectGardenAdvisorView(null));

// tide.go TideOfDay uses the sect's accounting date and weekly.go weekEpoch,
// independently of the UTC almanac. Jade Rain is index 2 of the six tides.
function jadeRain(day) {
  if (typeof day !== 'string' || day.length !== 10) return 0;
  const date = Date.parse(day + 'T00:00:00Z');
  if (
    !Number.isFinite(date) ||
    new Date(date).toISOString().slice(0, 10) !== day
  )
    return 0;
  const days = (date - Date.UTC(2024, 0, 1)) / 86400000;
  return ((days % 6) + 6) % 6 === 2 ? 15 : 0;
}

function inspectPlots(plots, total, snapshotAt, bumper, waterBumper) {
  const planted = [];
  let empty = 0;
  let ready = 0;
  let growing = 0;
  for (let i = 0; i < total; i++) {
    const plot = plots[i];
    if (!plot) continue;
    if (plot.crop === '' || plot.crop === undefined) {
      empty++;
      continue;
    }
    const key = isGardenCrop(plot.crop) ? plot.crop : null;
    const product = CROPS.get(key)?.product;
    const bulk = product === 'herb' || product === 'ore';
    const timed = plot.ripe !== undefined && valid(snapshotAt);
    const ripe = timed && snapshotAt >= plot.ripe;
    if (ripe) ready++;
    else if (timed) growing++;
    planted.push({
      index: i + 1,
      key,
      ripe,
      atRisk:
        bulk &&
        ripe &&
        snapshotAt - plot.ripe >= PICK_GRACE &&
        plot.picks < MAX_PICKS &&
        plot.taken < MAX_PICKS * PICK_SHARE_PCT,
      taken: bulk ? plot.taken : 0,
      bumper: Math.min(100, bumper + plot.waters * waterBumper),
    });
  }
  return {
    total,
    empty,
    planted,
    ready,
    growing,
    used: planted.length,
    utilization: total ? Math.round((100 * planted.length) / total) : 0,
    incomplete:
      planted.length + empty < total || ready + growing < planted.length,
  };
}

// garden.go harvest and garden_almanac.go applyGardenSolarTerm. GardenView
// already rounds the preview. Apply the term, then double on a bumper, then
// round each outcome separately after picks (content.go Cost.scale).
export function expectedGardenHarvest(crop, bonus, taken = 0) {
  const spec = CROPS.get(crop?.key);
  if (!spec || !valid(bonus?.bumper, 0, 100)) return null;
  const { product, base } = spec;
  let normal, bumperYield;
  if (product === 'herb' || product === 'ore') {
    const preview = crop.yield?.[product];
    if (
      !valid(preview, 1) ||
      !valid(bonus.harvestPct, 0, 15) ||
      !valid(bonus.flatHerb, 0, 1) ||
      !valid(taken, 0, MAX_PICKS * PICK_SHARE_PCT)
    )
      return null;
    const adjusted =
      Math.round(preview * (1 + bonus.harvestPct / 100)) +
      (product === 'herb' ? bonus.flatHerb : 0);
    const remaining = 1 - taken / 100;
    normal = Math.round(adjusted * remaining);
    bumperYield = Math.round(adjusted * 2 * remaining);
  } else {
    // A bumper adds one pill or rare, including when the base is two.
    if ((crop.pill ?? crop.rare) !== product || crop.n !== base) return null;
    normal = base;
    bumperYield = normal + 1;
  }
  const weighted = normal * (100 - bonus.bumper) + bumperYield * bonus.bumper;
  if (!valid(weighted)) return null;
  return { product, normal, bumperYield, expected: weighted / 100 };
}

function seedRanking(crops, level, bonus, res, capacity) {
  const ranking = [];
  for (const crop of crops) {
    const { key, seconds } = crop;
    const { product, hours, base } = CROPS.get(key);
    if (crop.field > level || !seconds || !crop.seed?.stone) continue;
    const harvest = expectedGardenHarvest(crop, bonus);
    if (!harvest) continue;
    const rate = 3600 / seconds;
    const net = {};
    const unitCost = {};
    const seed = {};
    let affordable = capacity;
    for (const k of RESOURCES) {
      if (!crop.seed[k]) continue;
      seed[k] = crop.seed[k];
      net[k] = -seed[k] * rate;
      unitCost[k] = seed[k] / harvest.expected;
      affordable = Math.min(affordable, Math.floor(amount(res?.[k]) / seed[k]));
    }
    net[product] = (net[product] ?? 0) + harvest.expected * rate;
    ranking.push({
      key,
      base,
      hours,
      seconds,
      seed,
      ...harvest,
      net,
      unitCost,
      affordable,
    });
  }
  // No exchange rate between different goods in market.go. Compare the
  // signed herb balance after seed expenses, retaining all other units.
  return ranking.sort(
    (a, b) => (b.net.herb ?? 0) - (a.net.herb ?? 0) || a.seconds - b.seconds,
  );
}

// content.go BuildingCost. Prefer BuildingView.Cost for the immediate step,
// then round each additional level separately. Hall 2 needs no ore.
function buildingCost(building, target) {
  const hall = building.key === 'hall';
  const cost = target === building.level + 1 ? building.cost : null;
  if (valid(cost?.stone, 1) && valid(cost.ore ?? 0) && valid(cost.rep ?? 0))
    return cost;
  const factor = (hall ? 2.25 : 1.95) ** (target - 1);
  return {
    stone: Math.round((hall ? 150 : 60) * factor),
    ore: hall && target === 2 ? 0 : Math.round((hall ? 25 : 8) * factor),
    rep: hall ? Math.round(15 * factor) : 0,
  };
}

function fieldMultiplier(level) {
  return 1 + FIELD_YIELD * (Math.max(level, 1) - 1);
}

// sect.go upgrade: the hall must reach the target first. Quote cumulative
// costs from the current snapshot for the next level, plot and crop.
function upgradePlan(view, level, total, crops, bonus) {
  if (level === MAX_LEVEL) return [];
  const { field, hall, res } = view;
  const hallKnown = valid(hall?.level, Math.max(level, 1), MAX_LEVEL);
  const nextPlot = level === 0 ? 1 : (Math.floor(level / 2) + 1) * 2;
  const nextSeed = Math.min(
    ...crops.filter((c) => c.field > level).map((c) => c.field),
  );
  const targets = new Set([level + 1, nextPlot]);
  if (nextSeed <= MAX_LEVEL) targets.add(nextSeed);
  const last = Math.max(...targets);
  const steps = [];
  const cost = { stone: 0, ore: 0, rep: 0 };
  for (let target = level + 1; target <= last; target++) {
    const fieldCost = buildingCost(field, target);
    const hallCost =
      hallKnown && hall.level < target ? buildingCost(hall, target) : null;
    for (const k of ['stone', 'ore', 'rep'])
      cost[k] += (fieldCost[k] ?? 0) + (hallCost?.[k] ?? 0);
    if (!targets.has(target)) continue;
    const gap = {};
    for (const k of ['stone', 'ore', 'rep']) {
      const short = cost[k] - amount(res?.[k]);
      if (short > 0) gap[k] = short;
    }
    const count =
      target === level + 1 &&
      valid(field.next?.plots, Math.max(1, total), MAX_PLOTS)
        ? field.next.plots
        : plotCount(target);
    const multiplier = fieldMultiplier(target) * (1 + bonus.extra / 100);
    const preview = {};
    for (const crop of crops) {
      const { product, base } = CROPS.get(crop.key);
      if (crop.field <= target && (product === 'herb' || product === 'ore'))
        preview[product] = Math.round(base * multiplier);
    }
    steps.push({
      target,
      plots: count,
      added: count - total,
      unlocks: crops.filter((c) => c.field === target).map((c) => c.key),
      hallNeeded: hallKnown ? hall.level < target : field.blocked === true,
      hallKnown,
      cost: { ...cost },
      gap,
      // view.go buildingEffect is passive baseline production. Keep the
      // separately rounded hand-grown harvest preview in its own units.
      passiveGain: (target - level) * 25,
      preview,
    });
  }
  return steps;
}

export function deriveSectGardenAdvisor(input) {
  const view = sectGardenAdvisorView(input);
  const { field, hall, res, snapshotAt, day, term } = view;
  const { plots, crops } = gardenBoard(view);
  const founded =
    view.founded !== false &&
    (hall?.level == null || valid(hall.level, 1, MAX_LEVEL));
  const known = founded && valid(field?.level, 0, MAX_LEVEL);
  const level = known ? field.level : 0;
  let total = founded && field == null ? plots.length : plotCount(level);
  if (level && valid(field.current?.plots, 0, total))
    total = field.current.plots;
  const { steward, wood, chronicle } = view;
  const tide = jadeRain(day);
  const extra = steward + chronicle + wood + tide;
  const bonus = {
    steward,
    wood,
    chronicle,
    tide,
    extra,
    // WaterFor subtracts 10% of the *original* duration, capped at now.
    maxWaters: MAX_WATERS,
    waterCut: 10,
    fieldPct: Math.round((fieldMultiplier(level) - 1) * 100),
    timeCut: view.timeCut,
    multiplier: fieldMultiplier(level) * (1 + extra / 100),
    bumper: view.bumper,
    waterBumper: view.waterBumper,
    // Unrolled saves (Daily.Day == "") keep the original baseline.
    harvestPct: day ? amount(term?.harvest_pct, 15) : 0,
    flatHerb: day ? amount(term?.herb_flat_bonus, 1) : 0,
  };
  const inspection = inspectPlots(
    plots,
    total,
    snapshotAt,
    bonus.bumper,
    bonus.waterBumper,
  );
  const ranking = total ? seedRanking(crops, level, bonus, res, total) : [];
  const candidates = ranking.filter((row) => row.affordable > 0);
  const online = candidates[0];
  // Simulate consecutive plantAll calls, longest cycle first. Only use
  // stock already on hand, without crediting an uncertain harvest.
  candidates.sort((a, b) => b.seconds - a.seconds);
  const idle = candidates[0];
  const remaining = {};
  for (const k of RESOURCES) remaining[k] = amount(res?.[k]);
  let free = inspection.empty + inspection.ready;
  const rotation = [];
  for (const row of candidates) {
    if (!free) break;
    let count = free;
    for (const [k, cost] of Object.entries(row.seed))
      count = Math.min(count, Math.floor(remaining[k] / cost));
    if (!count) continue;
    for (const [k, cost] of Object.entries(row.seed))
      remaining[k] -= cost * count;
    free -= count;
    rotation.push({ key: row.key, count });
  }
  return {
    ...inspection,
    level,
    bonus,
    ranking,
    online,
    idle,
    rotation,
    maxed: level === MAX_LEVEL,
    upgrades: known ? upgradePlan(view, level, total, crops, bonus) : [],
  };
}
