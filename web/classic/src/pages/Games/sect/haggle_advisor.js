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

// pkg/wendao/haggle_booth.go: prices are for the entire bundle. A purchase
// costs the quote itself. The only realized saving is list minus paid.
export const HAGGLE_SLOTS = 3;
const PATIENCE = 3;
const CATALOG = new Map([
  ['herb', { base: 120, count: 120 }],
  ['ore', { base: 120, count: 60 }],
  ['rare_zhuguo', { base: 160, count: 1 }],
  ['rare_lingzhi', { base: 320, count: 1 }],
]);

// Go sends a UTC date, never a timestamp. Reject normalized dates such as
// February 30 before using the value as expected_day on a market action.
export function haggleDayStart(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const time = Date.parse(day);
  if (
    !Number.isFinite(time) ||
    new Date(time).toISOString().slice(0, 10) !== day
  )
    return null;
  return time / 1000;
}

// The card and the advisor use the same public slots, including in a compact
// response where the array index need not equal the server's slot number.
export function haggleItems(booth) {
  const items = [];
  if (haggleDayStart(booth?.day) == null || !Array.isArray(booth.items))
    return items;
  for (const item of booth.items.slice(0, HAGGLE_SLOTS)) {
    const spec = CATALOG.get(item?.goods);
    if (!spec) continue;
    const {
      slot,
      goods,
      status,
      hint,
      patience,
      list_price: list,
      current_price: price,
    } = item;
    if (
      !Number.isInteger(slot) ||
      slot < 0 ||
      slot >= HAGGLE_SLOTS ||
      items.some((other) => other.slot === slot || other.goods === goods) ||
      (item.count != null && item.count !== spec.count) ||
      !Number.isInteger(list) ||
      ![0, 20, 40].includes(list - spec.base) ||
      !Number.isInteger(price) ||
      price < Math.ceil((list * 55) / 100) ||
      price > list ||
      (hint != null && typeof hint !== 'string')
    )
      continue;
    const view = {
      slot: slot || 0,
      goods,
      count: spec.count,
      status,
      hint,
      patience,
      list_price: list,
      current_price: price,
    };
    if (status === 'walked') {
      if (patience != null && patience !== 0) continue;
      view.hint = hint === 'refused' ? 'refused' : 'walked';
      items.push(view);
      continue;
    }
    if (status !== 'open' && status !== 'bought') continue;
    // Compact receipts can omit patience. Use the least restrictive
    // reachable history without inventing a value for the patience meter.
    let left = patience;
    if (status === 'bought' && left == null) {
      left = [1, 2, 3].find((p) => reachableQuote(list, price, p));
      if (!left) continue;
    } else if (
      !Number.isInteger(left) ||
      left < 1 ||
      left > PATIENCE ||
      !reachableQuote(list, price, left)
    )
      continue;
    if (status === 'open') {
      if (
        hint &&
        (left === PATIENCE
          ? hint !== 'welcome'
          : !['room', 'near'].includes(hint))
      )
        continue;
    } else {
      view.hint = 'bought';
      const bounds = floorBounds(list, price, left);
      if (!bounds) continue;
      const floor = item.floor_price;
      if (Number.isInteger(floor) && floor >= bounds[0] && floor <= bounds[1])
        view.floor_price = floor;
    }
    items.push(view);
  }
  return items;
}

function firmPrices(price) {
  return [
    Math.floor((price * 85) / 100),
    Math.floor((price * 80) / 100),
    Math.ceil((price * 75) / 100),
  ];
}

// There is no bid log in HaggleItemView. An open or purchased quote has
// survived at most two accepted bids: the first cannot be refused, and any
// later refusal closes the stall. Check the discrete paths, including gaps
// between firm tiers, before interpreting the current hint.
function reachableQuote(list, price, patience) {
  if (patience === PATIENCE) return price === list;
  const min = list - Math.floor((list * 14) / 100);
  const max = Math.floor((list * 92) / 100);
  const firm = firmPrices(list);
  if (patience === PATIENCE - 1)
    return (price >= min && price <= max) || firm.includes(price);
  for (let first = min; first <= max; first++) {
    if (reachableQuote(first, price, patience + 1)) return true;
  }
  return firm.some((first) => reachableQuote(first, price, patience + 1));
}

// Invert bid's repeated ceil(reserve * 100 / 92), rounding at EACH step.
// An accepted quote must still leave room for every remaining gentle bid.
function floorCeiling(price, left) {
  for (let i = 0; i < left; i++) price = Math.floor((price * 92) / 100);
  return price;
}

function floorBounds(list, price, patience, hint) {
  let low = Math.ceil((list * 55) / 100);
  let high = Math.min(
    Math.floor((list * 75) / 100),
    floorCeiling(Math.floor((list * 85) / 100), PATIENCE - 1),
    floorCeiling(price, patience),
  );
  const threshold = price - Math.floor((list * 15) / 100);
  if (patience < PATIENCE) {
    if (hint === 'near') low = Math.max(low, threshold);
    if (hint === 'room') high = Math.min(high, threshold - 1);
  }
  return low <= high ? [low, high] : null;
}

const range = (values) =>
  values.length ? [Math.min(...values), Math.max(...values)] : null;

function includeChance(bounds, pct) {
  bounds[0] = Math.min(bounds[0], pct);
  bounds[1] = Math.max(bounds[1], pct);
}

function bidOptions(list, price, patience, [low, high], stone) {
  const tiers = firmPrices(price).map((bid, index) => {
    const cap = floorCeiling(bid, patience - 1);
    // The middle band cannot be drawn. A bid BELOW the floor stays in
    // the draw and costs two patience points if selected.
    const skipMin = Math.max(low, cap + 1);
    const skipMax = Math.min(high, bid);
    return {
      cut: [15, 20, 25][index],
      drawPct: [100, 0],
      acceptPct: [100, 0],
      dealPct: [100, 0],
      refusePct: [100, 0],
      bid,
      accept: low <= cap ? [low, Math.min(high, cap)] : null,
      skip: skipMin <= skipMax ? [skipMin, skipMax] : null,
      refuse: high > bid ? [Math.max(low, bid + 1), high] : null,
    };
  });

  const gentleMax = price - Math.ceil((price * 8) / 100);
  const gentleMeans = [];
  const firmMeans = [];
  const acceptances = [];
  const refusals = [];
  const gentleDeals = [];
  const firmDeals = [];
  const gentleSavings = [];
  const firmSavings = [];
  const last = patience === 1;
  const budget = last ? 0 : stone;
  let gentleMin = gentleMax;
  // The private seed/floor is absent from the view. Take the envelope of
  // per-floor Intn/Range means, never an average over guessed floor odds.
  // The largest catalog list is 360, so this loop visits at most 61 floors.
  for (let floor = low; floor <= high; floor++) {
    let reserve = floor;
    for (let left = patience - 1; left > 0; left--) {
      reserve = Math.ceil((reserve * 100) / 92);
    }
    const min = Math.max(price - Math.floor((price * 14) / 100), reserve);
    gentleMin = Math.min(gentleMin, min);
    const payableMax = Math.min(gentleMax, budget);
    const payable = Math.max(0, payableMax - min + 1);
    const choices = gentleMax - min + 1;
    const mean = (min + payableMax) / 2;
    gentleDeals.push((100 * payable) / choices);
    if (payable) gentleMeans.push(mean);
    // A failed purchase saves nothing. Compute the expectation at each
    // floor before taking bounds: mean cost and deal odds are correlated.
    gentleSavings.push(((list - mean) * payable) / choices);

    const valid = tiers.filter(({ bid }) => bid < floor || bid >= reserve);
    let refused = 0;
    let deals = 0;
    let sum = 0;
    for (const tier of tiers) {
      const draw = valid.includes(tier) ? 100 / valid.length : 0;
      const reject = tier.bid < floor;
      const deal = tier.bid >= reserve && tier.bid <= budget;
      // Joint probabilities for one press of "firm", not three choices.
      includeChance(tier.drawPct, draw);
      includeChance(tier.acceptPct, reject ? 0 : draw);
      includeChance(tier.refusePct, reject ? draw : 0);
      includeChance(tier.dealPct, deal ? draw : 0);
      if (reject) refused++;
      if (deal) {
        deals++;
        sum += tier.bid;
      }
    }
    if (deals) firmMeans.push(sum / deals);
    firmSavings.push((list * deals - sum) / valid.length);
    acceptances.push((100 * (valid.length - refused)) / valid.length);
    refusals.push((100 * refused) / valid.length);
    firmDeals.push((100 * deals) / valid.length);
  }

  const refusePct = range(refusals);
  return {
    gentle: {
      prices: [gentleMin, gentleMax],
      mean: range(gentleMeans),
      expectedSaved: range(gentleSavings),
      dealPct: range(gentleDeals),
      acceptPct: [100, 100],
      refusePct: [0, 0],
      walkPct: last ? [100, 100] : [0, 0],
    },
    firm: {
      tiers,
      prices: range(
        tiers.filter((tier) => tier.accept).map((tier) => tier.bid),
      ),
      mean: range(firmMeans),
      expectedSaved: range(firmSavings),
      dealPct: range(firmDeals),
      acceptPct: range(acceptances),
      refusePct,
      walkPct: last ? [100, 100] : patience === 2 ? refusePct : [0, 0],
    },
  };
}

// Compare one more bid followed by buying. A safe firm bid even at its
// smallest cut beats the largest gentle cut. Never trade away the last point.
function strategy(row, stone) {
  const { price, patience, gentle, firm } = row;
  if (patience === 1) {
    return stone >= price
      ? { action: 'buy' }
      : { action: 'fund', need: price - stone };
  }
  const option = firm.walkPct[1] === 0 ? 'firm' : 'gentle';
  const guaranteedPrice = row[option].prices[1];
  if (stone >= guaranteedPrice)
    return { action: option, extra: price - guaranteedPrice };

  const need = guaranteedPrice - stone;
  if (option === 'gentle' && !gentle.dealPct[1] && firm.dealPct[1] > 0)
    return { action: 'gamble', need };
  return { action: 'budget', need, option };
}

function stall(item, stone) {
  const spec = CATALOG.get(item.goods);
  const {
    slot,
    goods,
    status,
    list_price: list,
    current_price: price,
    patience,
  } = item;
  const row = {
    slot,
    goods,
    status,
    ...spec,
    maxList: spec.base + 40,
    list,
    price,
    gapPct: ((price - spec.base) * 100) / spec.base,
    saved: status === 'walked' ? 0 : list - price,
  };
  if (status === 'walked') return row;
  if (status === 'bought') {
    const floor = item.floor_price;
    if (floor != null) row.floor = [floor, floor];
    return row;
  }
  const bounds = floorBounds(list, price, patience, item.hint);
  if (!bounds) return null;
  const options = bidOptions(list, price, patience, bounds, stone);
  const open = {
    ...row,
    floor: bounds,
    patience,
    short: Math.max(0, price - stone),
    directSaved: stone >= price ? list - price : 0,
    ...options,
  };
  return { ...open, advice: strategy(open, stone) };
}

export function deriveHaggleAdvisor(snapshot) {
  const report = {
    state: 'missing',
    remaining: 0,
    paid: 0,
    saved: 0,
    stalls: [],
  };
  if (snapshot?.founded != null && snapshot.founded !== true)
    return { ...report, state: 'unfounded' };
  const balance = snapshot?.res?.stone;
  const stone = Number.isSafeInteger(balance) && balance > 0 ? balance : 0;
  for (const item of haggleItems(snapshot?.haggle_booth)) {
    const row = stall(item, stone);
    if (!row) continue;
    report.stalls.push(row);
    if (row.status === 'open') report.remaining++;
    if (row.status === 'bought') {
      report.paid += row.price;
      report.saved += row.saved;
    }
  }
  if (report.remaining) report.state = 'active';
  else if (report.stalls.length === HAGGLE_SLOTS) report.state = 'exhausted';
  else if (report.stalls.length) report.state = 'closed';
  return report;
}
