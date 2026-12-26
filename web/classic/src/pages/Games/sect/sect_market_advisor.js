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

// The values below mirror pkg/wendao/market.go. This module only reads the
// snapshots already used by Market.jsx. It never submits an action or changes
// a resource balance.
export const MARKET_MIN_HALL = 2;
export const MARKET_MAX_LISTINGS = 6;
export const MARKET_TAX_PCT = 5;
export const MARKET_LISTING_SECONDS = 3 * 24 * 60 * 60;
export const MARKET_MAX_PRICE = 10_000_000;
export const MARKET_GOODS = Object.freeze([
  { key: 'herb', min: 10, max: 100000 },
  { key: 'ore', min: 10, max: 100000 },
  { key: 'essence', min: 1, max: 500 },
  { key: 'pill_heal', min: 1, max: 99 },
  { key: 'pill_qi', min: 1, max: 99 },
  { key: 'pill_peiyuan', min: 1, max: 99 },
  { key: 'pill_break', min: 1, max: 99 },
  { key: 'pill_marrow', min: 1, max: 99 },
  { key: 'rare_zhuguo', min: 1, max: 99 },
  { key: 'rare_lingzhi', min: 1, max: 99 },
  { key: 'rare_lotus', min: 1, max: 99 },
]);

// The API returns at most one public page, but a damaged client snapshot can
// contain an unbounded array. A fixed scan keeps the advisor responsive while
// retaining enough rows for a useful radar.
export const MARKET_ADVISOR_ROW_LIMIT = 2048;
const MARKET_ADVISOR_ITEM_LIMIT = 8;
const SAFE = Number.MAX_SAFE_INTEGER;
const GOODS_BY_KEY = new Map(MARKET_GOODS.map((good) => [good.key, good]));

const list = (value) => (Array.isArray(value) ? value : []);
const object = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : null;
const safeInteger = (value, min = 0, max = SAFE) =>
  Number.isSafeInteger(value) && value >= min && value <= max;
const positiveNumber = (value) =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value > 0 &&
  value <= MARKET_MAX_PRICE;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function validGoods(key) {
  return GOODS_BY_KEY.get(key) || null;
}

function readRule(rules, key, fallback, min, max, alias = '') {
  const value = rules?.[key] ?? (alias ? rules?.[alias] : undefined);
  return safeInteger(value, min, max) ? value : fallback;
}

function readRules(market) {
  const source = object(market?.rules) || {};
  return {
    minHall: readRule(source, 'min_hall', MARKET_MIN_HALL, 1, 10, 'minHall'),
    maxListings: readRule(
      source,
      'max_listings',
      MARKET_MAX_LISTINGS,
      1,
      MARKET_MAX_LISTINGS,
      'maxListings',
    ),
    taxPct: readRule(source, 'tax_pct', MARKET_TAX_PCT, 0, 100, 'taxPct'),
    ttl: readRule(source, 'ttl', MARKET_LISTING_SECONDS, 1, 30 * 86400),
    maxPrice: readRule(
      source,
      'max_price',
      MARKET_MAX_PRICE,
      1,
      MARKET_MAX_PRICE,
      'maxPrice',
    ),
  };
}

function hallLevel(sect) {
  if (safeInteger(sect?.hall, 0, 10)) return sect.hall;
  const buildings = list(sect?.buildings);
  for (let i = 0; i < Math.min(buildings.length, 64); i += 1) {
    const building = object(buildings[i]);
    if (building?.key === 'hall' && safeInteger(building.level, 0, 10))
      return building.level;
  }
  return null;
}

function foundedState(sect, hall) {
  if (typeof sect?.founded === 'boolean') return sect.founded;
  return hall != null ? hall > 0 : false;
}

function readStock(sect, market, goods) {
  const key = goods.key;
  let value;
  if (key === 'essence') {
    value = market?.hero_essence;
    if (!safeInteger(value, 0)) value = sect?.hero_essence;
    if (!safeInteger(value, 0)) value = sect?.hero?.essence;
  } else if (key === 'herb' || key === 'ore') {
    value = sect?.res?.[key];
  } else if (key.startsWith('pill_')) {
    value = sect?.pills?.[key.slice(5)];
  } else if (key.startsWith('rare_')) {
    value = sect?.rare?.[key.slice(5)];
  }
  return safeInteger(value, 0) ? value : 0;
}

function validListing(row, rules, requirePrice = false) {
  const item = object(row);
  const good = validGoods(item?.goods);
  if (!good || !safeInteger(item.count, good.min, good.max)) return null;
  if (!safeInteger(item.price, 0, rules.maxPrice)) return null;
  const targeted = safeInteger(item.target_id, 0) && item.target_id > 0;
  if (item.price === 0 && !targeted) return null;
  if (requirePrice && item.price <= 0) return null;
  const unit = item.price / item.count;
  if (!Number.isFinite(unit) || (requirePrice && unit <= 0)) return null;
  return {
    row: item,
    good,
    unit,
    id: safeInteger(item.id, 0) ? item.id : 0,
  };
}

function scanListings(rows, rules, requirePrice = true) {
  const source = list(rows);
  const valid = [];
  const end = Math.min(source.length, MARKET_ADVISOR_ROW_LIMIT);
  for (let i = 0; i < end; i += 1) {
    const parsed = validListing(source[i], rules, requirePrice);
    if (parsed) valid.push(parsed);
  }
  return { rows: valid, truncated: source.length > end };
}

function referencePrices(rows) {
  const prices = new Map();
  const totals = new Map();
  for (const parsed of rows) {
    const previous = totals.get(parsed.good.key) || { sum: 0, count: 0 };
    previous.sum += parsed.unit;
    previous.count += 1;
    totals.set(parsed.good.key, previous);
  }
  for (const good of MARKET_GOODS) {
    if (prices.has(good.key)) continue;
    const total = totals.get(good.key);
    if (total?.count) prices.set(good.key, total.sum / total.count);
  }
  return prices;
}

function deriveSpreads(rows, references) {
  const grouped = new Map();
  for (const parsed of rows) {
    const current = grouped.get(parsed.good.key) || {
      goods: parsed.good.key,
      referencePrice: references.get(parsed.good.key) ?? null,
      low: parsed.unit,
      high: parsed.unit,
      count: 0,
    };
    current.low = Math.min(current.low, parsed.unit);
    current.high = Math.max(current.high, parsed.unit);
    current.count += 1;
    grouped.set(parsed.good.key, current);
  }
  return [...grouped.values()]
    .map((row) => ({
      ...row,
      spread: row.high - row.low,
      spreadPct: row.low > 0 ? ((row.high - row.low) / row.low) * 100 : null,
    }))
    .sort((a, b) => b.spread - a.spread || a.goods.localeCompare(b.goods));
}

function deriveDiscounts(rows, references) {
  return rows
    .filter((parsed) => references.has(parsed.good.key))
    .map((parsed) => {
      const referencePrice = references.get(parsed.good.key);
      const discountPct =
        referencePrice > parsed.unit
          ? ((referencePrice - parsed.unit) / referencePrice) * 100
          : 0;
      return {
        goods: parsed.good.key,
        id: parsed.id,
        count: parsed.row.count,
        price: parsed.row.price,
        unitPrice: parsed.unit,
        referencePrice,
        discountPct,
        saving: Math.max(0, (referencePrice - parsed.unit) * parsed.row.count),
      };
    })
    .filter((row) => row.discountPct > 0)
    .sort((a, b) => b.discountPct - a.discountPct || a.unitPrice - b.unitPrice)
    .slice(0, MARKET_ADVISOR_ITEM_LIMIT);
}

function deriveInventory(
  sect,
  market,
  rules,
  references,
  listingRemaining = rules.maxListings,
) {
  const inventory = [];
  const slots = Math.max(0, listingRemaining);
  if (slots === 0) return inventory;
  for (const good of MARKET_GOODS) {
    const stock = readStock(sect, market, good);
    const referencePrice = references.get(good.key);
    if (!stock || !positiveNumber(referencePrice) || stock < good.min) continue;
    const quantity = Math.min(stock, good.max * slots);
    let left = quantity;
    let grossStone = 0;
    let tax = 0;
    let usedSlots = 0;
    while (left > 0 && usedSlots < slots) {
      const count = Math.min(left, good.max);
      const price = clamp(
        Math.round(referencePrice * count),
        1,
        rules.maxPrice,
      );
      grossStone += price;
      tax += Math.floor((price * rules.taxPct) / 100);
      left -= count;
      usedSlots += 1;
    }
    const netStone = grossStone - tax;
    inventory.push({
      goods: good.key,
      stock,
      quantity,
      referencePrice,
      grossStone,
      tax,
      netStone,
      netUnitPrice: netStone / quantity,
    });
  }
  return inventory
    .sort((a, b) => {
      return b.netStone - a.netStone || a.goods.localeCompare(b.goods);
    })
    .slice(0, MARKET_ADVISOR_ITEM_LIMIT);
}

function sourceSlices(input) {
  const root = object(input) || {};
  const market =
    object(root.market) || object(root.marketView) || object(root.view);
  const sect =
    object(root.sect) || (market?.sect && object(market.sect)) || root;
  return { sect, market: market || (root.rules ? root : null) };
}

// Keep only immutable references and small scalar slices at the memo boundary.
// Heavy row validation and sorting live in deriveMarketAdvisor and are skipped
// while the panel is collapsed.
export function marketAdvisorView(input) {
  const { sect, market } = sourceSlices(input);
  const hall = hallLevel(sect);
  const founded = foundedState(sect, hall);
  const rules = readRules(market);
  return {
    founded,
    hall,
    hasSnapshot: Boolean(market),
    hasSect: Boolean(
      sect &&
      (Object.hasOwn(sect, 'founded') || Object.hasOwn(sect, 'buildings')),
    ),
    rules,
    listings: market?.listings,
    offers: market?.offers,
    mine: market?.mine,
    stockSect: sect,
    heroEssence: market?.hero_essence,
    daily: {
      limit: null,
      used: null,
      remaining: null,
      unlimited: true,
    },
  };
}

export function deriveMarketAdvisor(input) {
  const view =
    input && Object.hasOwn(input, 'hasSnapshot')
      ? input
      : marketAdvisorView(input);
  const rules = readRules({ rules: view?.rules });
  const sect = object(view?.stockSect) || object(view?.sect) || view || {};
  const listingScan = scanListings(view?.listings, rules);
  const mineScan = scanListings(view?.mine, rules, false);
  const references = referencePrices(listingScan.rows);
  const founded = view?.founded === true;
  const hall = safeInteger(view?.hall, 0, 10) ? view.hall : null;
  const listingCount = mineScan.rows.length;
  const listingRemaining = Math.max(0, rules.maxListings - listingCount);
  const daily = view?.daily || {
    limit: null,
    used: null,
    remaining: null,
    unlimited: true,
  };
  const report = {
    hasSnapshot: view?.hasSnapshot === true,
    hasSect: view?.hasSect === true,
    founded,
    hall,
    canTrade: founded && hall != null && hall >= rules.minHall,
    rules,
    taxPct: rules.taxPct,
    taxReductionPct: 0,
    netTaxPct: rules.taxPct,
    listingCount,
    listingLimit: rules.maxListings,
    listingRemaining,
    daily,
    references: [...references.entries()]
      .map(([goods, unitPrice]) => ({ goods, unitPrice }))
      .sort((a, b) => a.goods.localeCompare(b.goods)),
    spreads: deriveSpreads(listingScan.rows, references),
    discounts: deriveDiscounts(listingScan.rows, references),
    inventory: deriveInventory(
      sect,
      { hero_essence: view?.heroEssence ?? view?.hero_essence },
      rules,
      references,
      listingRemaining,
    ),
    listingsTruncated: listingScan.truncated,
    mineTruncated: mineScan.truncated,
    malformedRows: Math.max(
      0,
      Math.min(list(view?.listings).length, MARKET_ADVISOR_ROW_LIMIT) -
        listingScan.rows.length,
    ),
  };
  // This alias keeps the read-only report convenient for compact callers
  // without duplicating the discount array or performing another pass.
  report.lowPriceListings = report.discounts;
  return report;
}

export const deriveSectMarketAdvisor = deriveMarketAdvisor;
