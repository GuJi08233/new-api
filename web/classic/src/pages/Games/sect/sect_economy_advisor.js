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

import { chronicleDay } from './chronicle_advisor';

// pkg/wendao/content.go · OfflineCap, MaxLog and BuildingOrder.
const HOURS = 12;
const MAX_LOG = 30;
const BUILDINGS = ['hall', 'array', 'mine', 'field', 'alchemy', 'library'];
const REGIONS = 5; // OutpostView excludes the home region.
const valid = (n) => Number.isSafeInteger(n) && n >= 0;
const validRate = (n) =>
  Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;
const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Keep the cache local to one report. Even shared costs and duplicate log
// entries must not run an accessor twice or consult an inherited field.
function snapshotReader() {
  const fields = new WeakMap();
  const absent = Symbol('absent');
  return (source, key, missing) => {
    if (source === null || typeof source !== 'object') return missing;
    let cache = fields.get(source);
    if (!cache) {
      cache = new Map();
      fields.set(source, cache);
    }
    if (!cache.has(key)) {
      cache.set(key, Object.hasOwn(source, key) ? source[key] : absent);
    }
    const value = cache.get(key);
    if (value === absent) return missing;
    return value === 0 ? 0 : value;
  };
}

function rows(source, limit, read, newest = false) {
  if (!Array.isArray(source)) return [];
  const length = read(source, 'length');
  if (!valid(length)) return [];
  const start = newest ? Math.max(0, length - limit) : 0;
  const result = new Set();
  for (let i = start; i < Math.min(length, start + limit); i++) {
    const row = read(source, i);
    if (record(row)) result.add(row);
  }
  return result;
}

// sect.go · logKinds retains sold/bought, not ordinary resource deltas.
// market.go · V is the total paid or the proceeds *after* tax. N is quantity.
function tradeSummary(log, at, day, read) {
  if (log != null && !Array.isArray(log)) return null;
  let sales = 0;
  let purchases = 0;
  for (const entry of rows(log, MAX_LOG, read, true)) {
    const kind = read(entry, 'k');
    if (kind !== 'sold' && kind !== 'bought') continue;
    const time = read(entry, 'at');
    if (chronicleDay(time) !== day || time > at) continue;
    // A targeted gift costs zero. Ev.V uses omitempty on both sides.
    const stones = read(entry, 'v', 0);
    if (!valid(stones)) return null;
    if (kind === 'sold') sales += stones;
    else purchases += stones;
  }
  if (!valid(sales) || !valid(purchases)) return null;
  return { sales, purchases, net: sales - purchases };
}

function stoneCost(cost, read) {
  // All three upgrade schedules quote stones for every unlocked tier.
  if (!record(cost)) return null;
  const value = read(cost, 'stone');
  return valid(value) ? value : null;
}

// Same next-tier quotes as SectEconomyPanel. Blocked upgrades are not
// expenses, and a stone budget says nothing about the other materials.
function upgradeBudget(sect, regions, read) {
  const amounts = { building: 0, grand_array: 0, outpost: 0 };
  const seen = new Set();
  let hall = 0;
  const buildings = read(sect, 'buildings');
  if (buildings != null && !Array.isArray(buildings)) return null;
  for (const item of rows(buildings, BUILDINGS.length, read)) {
    const key = read(item, 'key');
    if (!BUILDINGS.includes(key) || seen.has(key)) continue;
    seen.add(key);
    const level = read(item, 'level');
    if (!valid(level) || level > 10) return null;
    if (key === 'hall') hall = level;
    if (level === 10) continue;
    const blocked = read(item, 'blocked');
    if (typeof blocked !== 'boolean') return null;
    if (blocked) continue;
    const cost = stoneCost(read(item, 'cost'), read);
    if (cost === null) return null;
    amounts.building += cost;
  }

  const array = read(sect, 'grand_array');
  if (array != null && !record(array)) return null;
  const unlocked = read(array, 'unlocked', false);
  if (typeof unlocked !== 'boolean') return null;
  if (unlocked) {
    const level = read(array, 'level', 0);
    if (!valid(level) || level > 5) return null;
    if (level < 5) {
      amounts.grand_array = stoneCost(read(array, 'next_cost'), read);
      if (amounts.grand_array === null) return null;
    }
  }

  for (const region of regions) {
    const level = read(region, 'level', 1);
    if (!valid(level) || level < 1 || level > 3) return null;
    if (level === 3) continue;
    const minimum = read(region, 'upgrade_hall');
    if (!valid(minimum) || minimum < 1 || minimum > 10) return null;
    if (hall < minimum) continue;
    const cost = stoneCost(read(region, 'upgrade_cost'), read);
    if (cost === null) return null;
    amounts.outpost += cost;
  }
  const total = amounts.building + amounts.grand_array + amounts.outpost;
  if (!valid(total)) return null;
  const items = Object.entries(amounts)
    .filter(([, amount]) => amount > 0)
    .map(([kind, amount]) => ({ kind, amount, share: amount / total }))
    .sort((a, b) => b.amount - a.amount);
  return { total, items };
}

function production(sect, outposts, regions, read) {
  const rates = read(sect, 'rates');
  if (!record(rates)) return null;
  const hourly = read(rates, 'stone');
  if (!validRate(hourly)) return null;
  // Tick carries fractions privately. Estimate whole stones at a steady rate.
  const income = Math.floor(hourly * HOURS + 1e-9);
  if (!valid(income)) return null;
  const total = read(outposts, 'total');
  let branch = total == null || record(total) ? read(total, 'stone') : null;
  if (branch === undefined) {
    branch = 0;
    for (const region of regions) {
      const rates = read(region, 'rate');
      const rate = record(rates) ? read(rates, 'stone') : null;
      if (!validRate(rate)) {
        branch = null;
        break;
      }
      branch += rate;
    }
  }
  // Sect.Rates already includes outposts. An inconsistent split cannot
  // change the total or turn the main sect's production negative.
  const split = validRate(branch) && branch <= hourly;
  return {
    hourly,
    income,
    main: split ? hourly - branch : null,
    outpost: split ? branch : null,
    outpostShare: split && hourly > 0 ? branch / hourly : null,
  };
}

export function deriveSectEconomyAdvisor(sect, outposts, utcDay) {
  const unavailable = { status: 'unavailable' };
  try {
    const read = snapshotReader();
    if (!record(sect) || read(sect, 'founded') !== true) return unavailable;
    const at = read(sect, 'now');
    const day = chronicleDay(at);
    if (day === null) return unavailable;
    if (utcDay !== undefined && day !== utcDay) return { status: 'stale' };
    const res = read(sect, 'res');
    if (!record(res)) return unavailable;
    const stock = read(res, 'stone', 0); // Empty stock is omitted in Go Cost.
    if (!valid(stock)) return unavailable;

    const posts = outposts ?? read(sect, 'outposts');
    if (posts != null && !record(posts)) return unavailable;
    const entries = read(posts, 'regions');
    if (entries != null && !Array.isArray(entries)) return unavailable;
    const regions = [];
    const seen = new Set();
    for (const row of rows(entries, REGIONS, read)) {
      const id = read(row, 'region');
      if (
        !valid(id) ||
        id < 1 ||
        id > REGIONS ||
        seen.has(id) ||
        read(row, 'built') !== true
      )
        continue;
      seen.add(id);
      regions.push(row);
    }
    // A known outpost without its quotes would understate the budget.
    if (!regions.length && read(sect, 'has_outpost') === true)
      return unavailable;
    const output = production(sect, posts, regions, read);
    const budget = upgradeBudget(sect, regions, read);
    if (!output || !budget) return unavailable;
    const net = output.income - budget.total;
    const balance = stock + net;
    if (!Number.isSafeInteger(balance)) return unavailable;
    const gap = Math.max(0, -balance);
    return {
      status: 'ready',
      stock,
      hours: HOURS,
      output,
      budget,
      net,
      balance,
      gap,
      trade: tradeSummary(read(sect, 'log'), at, day, read),
      saving: gap ? 'defer' : net < 0 ? 'reserve' : 'surplus',
      growth: output.hourly === 0 ? 'restore' : 'workers',
    };
  } catch {
    // Throwing accessors and revoked proxies cannot establish a balance.
    return unavailable;
  }
}
