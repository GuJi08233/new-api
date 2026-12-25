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

/*
 * Sect economy is a read-only projection of the SectView and OutpostView
 * snapshots. It deliberately has no clock or polling dependency.
 */

export const RESOURCE_KEYS = ['stone', 'herb', 'ore', 'rep'];
export const PRODUCED_RESOURCE_KEYS = ['stone', 'herb', 'ore'];
// Sect stock is capped by Go's 64-bit math.MaxInt. JSON numbers cannot retain
// every integer at this size, but this rounded representation preserves the
// storage ratio and the 85% boundary used by the report.
export const RESOURCE_CAP = 2 ** 63 - 1;

const BUILDING_KEYS = ['hall', 'field', 'mine', 'array', 'alchemy', 'library'];
const MAX_BUILDING_LEVEL = 10;
const ALLIANCE_BONUS_PER_LEVEL = 0.03;
const SOURCE_EPSILON = 1e-9;

const finite = (value, fallback = 0) => {
  let number;
  try {
    number = Number(value);
  } catch {
    number = NaN;
  }
  if (Number.isFinite(number)) return number;
  try {
    const safeFallback = Number(fallback);
    return Number.isFinite(safeFallback) ? safeFallback : 0;
  } catch {
    return 0;
  }
};

const nonNegative = (value, fallback = 0) =>
  Math.max(0, finite(value, fallback));

const safeSum = (...values) => {
  let total = 0;
  for (const value of values) {
    total += finite(value);
    if (!Number.isFinite(total)) return 0;
  }
  return total;
};

const safeProduct = (...values) => {
  let product = 1;
  for (const value of values) {
    product *= finite(value);
    if (!Number.isFinite(product)) return 0;
  }
  return product;
};

const safeRatio = (numerator, denominator, fallback = 0) => {
  const divisor = finite(denominator);
  if (divisor === 0) return finite(fallback);
  return finite(finite(numerator) / divisor, fallback);
};

const integer = (value, fallback = 0) =>
  Math.max(0, Math.trunc(finite(value, fallback)));

const ratio = (value, fallback = 1) => {
  const safeFallback = finite(fallback, 1);
  const number = finite(value, safeFallback);
  return number > 0 ? number : safeFallback > 0 ? safeFallback : 1;
};

const amountMap = (value) => {
  const map = {};
  for (const key of RESOURCE_KEYS) map[key] = nonNegative(value?.[key]);
  return map;
};

const normalizeCost = (value) => {
  const cost = amountMap(value);
  if (typeof value?.rare === 'string' && value.rare) cost.rare = value.rare;
  if (cost.rare) cost.rare_n = integer(value?.rare_n);
  return cost;
};

const scaleMap = (value, multiplier) => {
  const safeMultiplier = nonNegative(multiplier, 1);
  const result = {};
  for (const key of RESOURCE_KEYS)
    result[key] = nonNegative(safeProduct(value?.[key], safeMultiplier));
  return result;
};

const sumMap = (value) =>
  RESOURCE_KEYS.reduce(
    (sum, key) => safeSum(sum, nonNegative(value?.[key])),
    0,
  );

const clamp = (value, min, max) =>
  Math.min(max, Math.max(min, finite(value, min)));

const buildingByKey = (sect, key) =>
  (Array.isArray(sect?.buildings) ? sect.buildings : []).find(
    (building) => building?.key === key,
  ) || { key, level: 0, current: null, next: null, cost: null };

const levelOf = (building) =>
  clamp(integer(building?.level), 0, MAX_BUILDING_LEVEL);

const effectValue = (effect, key) => {
  if (key === 'stone') return nonNegative(effect?.stone_h);
  if (key === 'herb') return nonNegative(effect?.herb_h);
  if (key === 'ore') return nonNegative(effect?.ore_h);
  return 0;
};

const workerKindFor = (resource) => {
  if (resource === 'stone') return 'array';
  if (resource === 'herb') return 'field';
  if (resource === 'ore') return 'mine';
  return '';
};

const workerFactor = (disciple) => {
  const realm = nonNegative(disciple?.realm);
  let factor = safeSum(0.2, safeProduct(0.1, realm));
  if (disciple?.trait === 'clever') factor = safeProduct(factor, 1.3);
  return factor;
};

const activeWorkers = (sect, now) => {
  const workers = { array: 0, field: 0, mine: 0 };
  const disciples = Array.isArray(sect?.disciples) ? sect.disciples : [];
  for (const disciple of disciples) {
    if (
      !disciple ||
      integer(disciple.mission) !== 0 ||
      integer(disciple.outpost) !== 0
    )
      continue;
    if (finite(disciple.injured) > finite(now)) continue;
    if (Object.prototype.hasOwnProperty.call(workers, disciple.job))
      workers[disciple.job] = safeSum(
        workers[disciple.job],
        workerFactor(disciple),
      );
  }
  return workers;
};

const rawMainProduction = (sect, workers) => {
  const result = { stone: 0, herb: 0, ore: 0, rep: 0 };
  const hall = buildingByKey(sect, 'hall');
  const array = buildingByKey(sect, 'array');
  const field = buildingByKey(sect, 'field');
  const mine = buildingByKey(sect, 'mine');
  result.stone = safeSum(
    effectValue(hall.current, 'stone'),
    safeProduct(effectValue(array.current, 'stone'), 1 + workers.array),
  );
  result.herb = safeProduct(
    effectValue(field.current, 'herb'),
    1 + workers.field,
  );
  result.ore = safeProduct(effectValue(mine.current, 'ore'), 1 + workers.mine);
  return result;
};

const grandPercentFor = (bonus, resource) => {
  if (resource === 'herb') return nonNegative(bonus?.herb_prod_pct);
  if (resource === 'stone' || resource === 'ore')
    return nonNegative(bonus?.stone_ore_pct);
  return 0;
};

const outpostPercent = (bonus) => nonNegative(bonus?.outpost_pct);

const productionMultiplier = (sect, resource) => {
  const grand = sect?.grand_array?.bonus || {};
  const manual = sect?.manual_bonuses || {};
  return safeProduct(
    1 +
      safeProduct(nonNegative(sect?.alliance_level), ALLIANCE_BONUS_PER_LEVEL),
    1 + grandPercentFor(grand, resource) / 100,
    1 + nonNegative(manual.prod_pct) / 100,
  );
};

const outpostTotal = (outposts) => {
  const total = amountMap(null);
  const suppliedTotal =
    outposts?.total && typeof outposts.total === 'object'
      ? outposts.total
      : null;
  const hasSuppliedTotal = suppliedTotal
    ? RESOURCE_KEYS.some((key) => suppliedTotal[key] !== undefined)
    : false;
  if (hasSuppliedTotal) {
    for (const key of RESOURCE_KEYS) {
      if (suppliedTotal[key] !== undefined)
        total[key] = nonNegative(suppliedTotal[key]);
    }
  }
  // OutpostView.Total is authoritative. Filling only missing malformed fields
  // from region rates keeps a partial snapshot useful without double counting.
  for (const region of Array.isArray(outposts?.regions)
    ? outposts.regions
    : []) {
    const rate = amountMap(region?.rate);
    for (const key of RESOURCE_KEYS) {
      if (!hasSuppliedTotal || suppliedTotal[key] === undefined)
        total[key] = safeSum(total[key], rate[key]);
    }
  }
  return total;
};

const actualRate = (sect, key, fallback) => {
  const safeFallback = nonNegative(fallback);
  const value = finite(sect?.rates?.[key], safeFallback);
  return nonNegative(value, safeFallback);
};

const source = (kind, amount, extra = {}) => ({
  kind,
  amount: nonNegative(amount),
  ...extra,
});

const sourceRowsFor = ({
  resource,
  sect,
  workers,
  rawMain,
  mainActual,
  outpostAmount,
  grandPct,
  manualPct,
  explicitAlliance,
}) => {
  if (resource === 'rep') return [];
  const workerKey = workerKindFor(resource);
  const buildingKey =
    resource === 'stone' ? 'hall' : resource === 'herb' ? 'field' : 'mine';
  const buildingBase = effectValue(
    buildingByKey(sect, buildingKey).current,
    resource,
  );
  const arrayBase =
    resource === 'stone'
      ? effectValue(buildingByKey(sect, 'array').current, resource)
      : 0;
  const workerBase =
    resource === 'stone'
      ? safeProduct(arrayBase, workers.array)
      : resource === 'herb'
        ? safeProduct(
            effectValue(buildingByKey(sect, 'field').current, resource),
            workers.field,
          )
        : safeProduct(
            effectValue(buildingByKey(sect, 'mine').current, resource),
            workers.mine,
          );
  const raw = nonNegative(rawMain);
  const bonusMultiplier = safeProduct(1 + grandPct / 100, 1 + manualPct / 100);
  const defaultAlliance =
    1 +
    safeProduct(nonNegative(sect?.alliance_level), ALLIANCE_BONUS_PER_LEVEL);
  const inferredAlliance =
    raw > SOURCE_EPSILON && mainActual > SOURCE_EPSILON
      ? safeRatio(
          mainActual,
          safeProduct(raw, bonusMultiplier),
          defaultAlliance,
        )
      : defaultAlliance;
  const alliance = explicitAlliance
    ? defaultAlliance
    : Math.max(0, finite(inferredAlliance, defaultAlliance));
  const baselineScale =
    raw > SOURCE_EPSILON
      ? safeRatio(mainActual, safeProduct(raw, alliance, bonusMultiplier))
      : 0;
  const scale =
    Number.isFinite(baselineScale) && baselineScale >= 0 ? baselineScale : 0;
  const rows = [];
  const add = (item) => {
    if (item.amount > SOURCE_EPSILON) rows.push(item);
  };
  add(
    source('building', safeProduct(buildingBase, scale), {
      building: buildingKey,
    }),
  );
  if (arrayBase > SOURCE_EPSILON)
    add(
      source('building', safeProduct(arrayBase, scale), { building: 'array' }),
    );
  add(
    source('worker', safeProduct(workerBase, scale), { building: workerKey }),
  );
  add(
    source('alliance', safeProduct(raw, alliance - 1, scale), {
      level:
        sect?.alliance_level === undefined
          ? '?'
          : nonNegative(sect?.alliance_level),
    }),
  );
  const afterAlliance = safeProduct(raw, alliance, scale);
  add(
    source('grand_array', safeProduct(afterAlliance, grandPct / 100), {
      percent: grandPct,
    }),
  );
  const afterGrand = safeProduct(afterAlliance, 1 + grandPct / 100);
  add(
    source('manual', safeProduct(afterGrand, manualPct / 100), {
      percent: manualPct,
    }),
  );
  add(source('outpost', outpostAmount, { regions: outpostAmount > 0 }));
  const total = rows.reduce((sum, row) => safeSum(sum, row.amount), 0);
  const remainder = safeSum(mainActual, outpostAmount, -total);
  if (remainder > SOURCE_EPSILON) rows.push(source('other', remainder));
  return rows;
};

const stockCapacity = (sect, key) => {
  const configured =
    sect?.resource_caps?.[key] ??
    sect?.resource_cap?.[key] ??
    sect?.caps?.[key] ??
    (typeof sect?.resource_cap === 'number' ||
    typeof sect?.resource_cap === 'string'
      ? sect.resource_cap
      : undefined);
  return configured === undefined
    ? RESOURCE_CAP
    : Math.max(1, nonNegative(configured, RESOURCE_CAP));
};

export const inventoryState = (sect, key, rate) => {
  const stock = nonNegative(sect?.res?.[key]);
  const capacity = stockCapacity(sect, key);
  const full = stock >= capacity;
  const percent =
    capacity > 0
      ? clamp(safeProduct(safeRatio(stock, capacity), 100), 0, 100)
      : 0;
  const nearFull = !full && percent >= 85;
  const missing = Math.max(0, capacity - stock);
  const rawHoursToFull = rate > SOURCE_EPSILON ? missing / rate : null;
  const hoursToFull =
    full || rawHoursToFull === null
      ? full
        ? 0
        : null
      : Number.isFinite(rawHoursToFull)
        ? rawHoursToFull
        : null;
  return {
    key,
    stock,
    capacity,
    percent,
    nearFull,
    full,
    rate,
    hoursToFull:
      hoursToFull !== null && Number.isFinite(hoursToFull) ? hoursToFull : null,
    status: full
      ? 'full'
      : nearFull
        ? 'near_full'
        : rate <= SOURCE_EPSILON
          ? 'zero_rate'
          : 'ok',
  };
};

const costTotal = (cost) => sumMap(cost);

const canAfford = (cost, stock, rareStock) =>
  RESOURCE_KEYS.every(
    (key) => nonNegative(stock?.[key]) >= nonNegative(cost?.[key]),
  ) &&
  (!cost?.rare ||
    nonNegative(rareStock?.[cost.rare]) >= nonNegative(cost.rare_n));

const upgradeWaitHours = (cost, stock, rates) => {
  let wait = 0;
  for (const key of RESOURCE_KEYS) {
    const short = Math.max(
      0,
      nonNegative(cost?.[key]) - nonNegative(stock?.[key]),
    );
    if (short <= 0) continue;
    const rate = nonNegative(rates?.[key]);
    if (rate <= SOURCE_EPSILON) return null;
    wait = Math.max(wait, safeRatio(short, rate));
  }
  return Number.isFinite(wait) ? wait : null;
};

const upgradeCandidate = ({
  kind,
  key,
  level,
  nextLevel,
  cost,
  delta,
  blocked = false,
  labelKey,
  stock,
  rates,
  rareStock,
}) => {
  const safeCost = normalizeCost(cost);
  const safeDelta = amountMap(delta);
  const deltaRate = PRODUCED_RESOURCE_KEYS.reduce(
    (sum, resource) => safeSum(sum, safeDelta[resource]),
    0,
  );
  const totalCost = costTotal(safeCost);
  return {
    kind,
    key,
    level: integer(level),
    nextLevel: integer(nextLevel),
    cost: safeCost,
    delta: safeDelta,
    deltaRate,
    blocked: blocked === true || blocked === 1 || blocked === 'true',
    affordable:
      !(blocked === true || blocked === 1 || blocked === 'true') &&
      canAfford(safeCost, stock, rareStock),
    waitHours:
      blocked === true || blocked === 1 || blocked === 'true'
        ? null
        : upgradeWaitHours(safeCost, stock, rates),
    efficiency:
      deltaRate > 0 && totalCost > 0 ? safeRatio(deltaRate, totalCost) : 0,
    labelKey: labelKey || key,
  };
};

const buildingCandidates = ({
  sect,
  stock,
  rates,
  workers,
  factors,
  rareStock,
}) => {
  const candidates = [];
  for (const key of BUILDING_KEYS) {
    const building = buildingByKey(sect, key);
    const level = levelOf(building);
    if (!building.cost || level >= MAX_BUILDING_LEVEL) continue;
    const nextLevel = level + 1;
    const delta = { stone: 0, herb: 0, ore: 0, rep: 0 };
    for (const resource of PRODUCED_RESOURCE_KEYS) {
      const deltaBase = Math.max(
        0,
        safeSum(
          effectValue(building.next, resource),
          -effectValue(building.current, resource),
        ),
      );
      const workerMultiplier =
        key === 'array'
          ? 1 + workers.array
          : key === 'field'
            ? 1 + workers.field
            : key === 'mine'
              ? 1 + workers.mine
              : 1;
      delta[resource] = nonNegative(
        safeProduct(deltaBase, workerMultiplier, factors[resource]),
      );
    }
    candidates.push(
      upgradeCandidate({
        kind: 'building',
        key,
        level,
        nextLevel,
        cost: building.cost,
        delta,
        blocked:
          building.blocked === true ||
          building.blocked === 1 ||
          building.blocked === 'true',
        stock,
        rates,
        rareStock,
      }),
    );
  }
  return candidates;
};

const arrayCandidate = ({
  sect,
  stock,
  rates,
  rawMain,
  outposts,
  factors,
  rareStock,
}) => {
  const array = sect?.grand_array;
  if (
    !array ||
    !array.next_cost ||
    integer(array.level) >= integer(array.max_level || 5)
  )
    return null;
  const current = array.bonus || {};
  const next = array.next_bonus || {};
  const outpostRates = outpostTotal(outposts);
  const delta = { stone: 0, herb: 0, ore: 0, rep: 0 };
  for (const resource of PRODUCED_RESOURCE_KEYS) {
    const currentPct = grandPercentFor(current, resource);
    const nextPct = grandPercentFor(next, resource);
    const currentGrandMultiplier = 1 + currentPct / 100;
    const nextGrandMultiplier = 1 + nextPct / 100;
    const mainDelta = safeProduct(
      rawMain[resource],
      nonNegative(factors?.[resource], 1),
      safeRatio(nextGrandMultiplier, currentGrandMultiplier) - 1,
    );
    const outpostBase = safeRatio(
      outpostRates[resource],
      1 + outpostPercent(current) / 100,
    );
    const outpostDelta = safeProduct(
      outpostBase,
      (outpostPercent(next) - outpostPercent(current)) / 100,
    );
    delta[resource] = nonNegative(safeSum(mainDelta, outpostDelta));
  }
  return upgradeCandidate({
    kind: 'grand_array',
    key: 'grand_array',
    level: integer(array.level),
    nextLevel: integer(array.level) + 1,
    cost: array.next_cost,
    delta,
    blocked: !(array.unlocked === true || array.unlocked === 1),
    stock,
    rates,
    rareStock,
  });
};

const outpostCandidates = ({ outposts, stock, rates, rareStock }) => {
  const regions = Array.isArray(outposts?.regions) ? outposts.regions : [];
  return regions
    .filter(
      (region) =>
        (region?.built === true || region?.built === 1) && region?.upgrade_cost,
    )
    .map((region) => {
      const currentRate = amountMap(region.rate);
      const currentYield = ratio(region.yield_pct, 100);
      const nextYield = ratio(region.next_yield_pct, region.yield_pct || 100);
      const multiplier = safeRatio(nextYield, currentYield, 1);
      return upgradeCandidate({
        kind: 'outpost',
        key: `outpost:${integer(region.region)}`,
        level: integer(region.level),
        nextLevel: integer(region.level) + 1,
        cost: region.upgrade_cost,
        delta: scaleMap(currentRate, Math.max(0, multiplier - 1)),
        stock,
        rates,
        rareStock,
        labelKey: `region:${integer(region.region)}`,
      });
    });
};

const recommendation = (candidates) => {
  const available = candidates.filter((candidate) => !candidate.blocked);
  const ready = available.filter((candidate) => candidate.affordable);
  const fastestPool = ready.length ? ready : available;
  const compareFinite = (a, b) => {
    const left = Number.isFinite(a) ? a : null;
    const right = Number.isFinite(b) ? b : null;
    if (left === null && right === null) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    if (left === right) return 0;
    return left < right ? -1 : 1;
  };
  const fastest =
    [...fastestPool].sort((a, b) => {
      const aWait =
        a.waitHours === null ? Number.POSITIVE_INFINITY : a.waitHours;
      const bWait =
        b.waitHours === null ? Number.POSITIVE_INFINITY : b.waitHours;
      return (
        compareFinite(aWait, bWait) ||
        compareFinite(costTotal(a.cost), costTotal(b.cost)) ||
        compareFinite(b.deltaRate, a.deltaRate)
      );
    })[0] || null;
  const bestValue =
    [...available].sort(
      (a, b) =>
        compareFinite(b.efficiency, a.efficiency) ||
        compareFinite(b.deltaRate, a.deltaRate),
    )[0] || null;
  return { fastest, bestValue };
};

/**
 * Derive the economy panel from the latest sect and optional outpost snapshots.
 * The return object contains only finite, non-negative numeric values.
 */
export function deriveSectEconomy(
  sect,
  outposts,
  { summaryOnly = false } = {},
) {
  const founded =
    sect?.founded === true || sect?.founded === 1 || sect?.founded === 'true';
  if (!founded) {
    if (summaryOnly) return { founded, bottlenecks: [] };
    const rates = { stone: 0, herb: 0, ore: 0, rep: 0 };
    const resources = RESOURCE_KEYS.map((key) => ({
      ...inventoryState(sect, key, 0),
      breakdown: [],
      sources: [],
    }));
    return {
      founded: false,
      resources,
      rates,
      hourly: rates,
      workers: { array: 0, field: 0, mine: 0 },
      outposts: { stone: 0, herb: 0, ore: 0, rep: 0 },
      upgrades: [],
      recommendations: { fastest: null, bestValue: null },
      suggestions: { fastest: null, bestValue: null },
      bottlenecks: [],
      hasBottleneck: false,
    };
  }
  const safeOutposts = outposts || sect?.outposts || null;
  // A complete SectView already includes the three hourly totals. Only a
  // partial snapshot needs production estimates for the collapsed warning.
  const estimate =
    !summaryOnly ||
    !PRODUCED_RESOURCE_KEYS.every((key) => Number.isFinite(sect?.rates?.[key]));
  const workers = estimate ? activeWorkers(sect, finite(sect?.now)) : null;
  const rawMain = estimate ? rawMainProduction(sect, workers) : null;
  const outpostsRate = estimate ? outpostTotal(safeOutposts) : null;
  const grand = sect?.grand_array?.bonus || {};
  const manual = sect?.manual_bonuses || {};
  const rates = {};
  for (const key of RESOURCE_KEYS) {
    const predicted =
      !estimate || key === 'rep'
        ? 0
        : safeSum(
            safeProduct(rawMain[key], productionMultiplier(sect, key)),
            outpostsRate[key],
          );
    rates[key] = key === 'rep' ? 0 : actualRate(sect, key, predicted);
  }

  const inventory = RESOURCE_KEYS.map((key) =>
    inventoryState(sect, key, rates[key]),
  );
  const bottlenecks = inventory
    .filter(
      (resource) =>
        resource.key !== 'rep' &&
        (resource.full || resource.nearFull || resource.status === 'zero_rate'),
    )
    .map((resource) => ({ key: resource.key, status: resource.status }));
  if (summaryOnly) return { founded, bottlenecks };

  const resources = inventory.map((resource) => {
    const { key } = resource;
    const outpostAmount =
      key === 'rep' ? 0 : Math.min(outpostsRate[key], rates[key]);
    const mainActual = Math.max(0, safeSum(rates[key], -outpostAmount));
    const rows = sourceRowsFor({
      resource: key,
      sect,
      workers,
      rawMain: rawMain[key],
      mainActual,
      outpostAmount,
      grandPct: grandPercentFor(grand, key),
      manualPct: nonNegative(manual.prod_pct),
      explicitAlliance: sect?.alliance_level !== undefined,
    });
    return {
      ...resource,
      breakdown: rows,
      sources: rows,
    };
  });

  const factors = {};
  for (const resource of PRODUCED_RESOURCE_KEYS) {
    const knownMultiplier = safeProduct(
      1 + grandPercentFor(grand, resource) / 100,
      1 + nonNegative(manual.prod_pct) / 100,
    );
    const mainActual = Math.max(
      0,
      safeSum(rates[resource], -outpostsRate[resource]),
    );
    factors[resource] =
      rawMain[resource] > SOURCE_EPSILON
        ? safeRatio(mainActual, rawMain[resource])
        : productionMultiplier(sect, resource);
    if (!Number.isFinite(factors[resource]) || factors[resource] <= 0)
      factors[resource] = knownMultiplier;
  }
  const stock = amountMap(sect?.res);
  const rareStock = sect?.rare || {};
  const candidates = buildingCandidates({
    sect,
    stock,
    rates,
    workers,
    factors,
    rareStock,
  });
  const array = arrayCandidate({
    sect,
    stock,
    rates,
    rawMain,
    outposts: safeOutposts,
    factors,
    rareStock,
  });
  if (array) candidates.push(array);
  candidates.push(
    ...outpostCandidates({
      outposts: safeOutposts,
      stock,
      rates,
      rareStock,
    }),
  );
  const recommendations = recommendation(candidates);

  return {
    founded,
    resources,
    rates,
    hourly: rates,
    workers,
    outposts: outpostsRate,
    upgrades: candidates,
    recommendations,
    suggestions: recommendations,
    bottlenecks,
    hasBottleneck: bottlenecks.length > 0,
  };
}

export const calculateSectEconomy = deriveSectEconomy;
export const estimateSectEconomy = deriveSectEconomy;
