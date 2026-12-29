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

// pkg/wendao/divination.go and content.go (MaxRealm = 6).
const PERCENT = [0, 10, 18, 28];
const MAX_SCALE = 7;
const DAY_MS = 86400000;

// Only fields actually present in the serialized view can establish a reward
// or spending permission. Do not consult inherited values or enumerate extras.
function field(record, name) {
  return Object.hasOwn(record, name) ? record[name] : undefined;
}

function lotBonus(blessing, lot) {
  if (blessing === 'alchemy') return 2 * lot;
  if (['cultivate', 'travel', 'forge'].includes(blessing)) return PERCENT[lot];
  return null;
}

function validDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const midnight = Date.parse(day + 'T00:00:00Z');
  return (
    Number.isFinite(midnight) &&
    new Date(midnight).toISOString().startsWith(day)
  );
}

export function divinationStock(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

// stockGain caps each item independently. Never replace a partial gift with
// nominal rewards, or pass an untrusted object through to i18next as options.
function giftPreview(gift, scale) {
  if (!gift || typeof gift !== 'object' || Array.isArray(gift)) return null;
  const stone = field(gift, 'stone');
  const herb = field(gift, 'herb');
  const essence = field(gift, 'essence');
  if (
    divinationStock(stone) === null ||
    stone > 30 * scale ||
    divinationStock(herb) === null ||
    herb > 12 * scale ||
    divinationStock(essence) === null ||
    essence > 2 * scale
  )
    return null;
  return { stone, herb, essence };
}

// The card and its disclosure share this small, detached DivinationView.
// Copy only fields relevant to the current lot, once, even for accessors.
export function readDivinationView(source) {
  try {
    if (!source || typeof source !== 'object' || Array.isArray(source))
      return null;
    const day = field(source, 'day');
    const lot = field(source, 'lot');
    if (!validDay(day) || !Number.isInteger(lot) || lot < 0 || lot > 3)
      return null;
    const blessing = field(source, 'blessing');
    const bonus = field(source, 'bonus');
    const used = field(source, 'rerolled');
    const rerolled = used === undefined ? 0 : used;
    const can_draw = field(source, 'can_draw');
    const can_reroll = field(source, 'can_reroll');
    const reroll_cost = field(source, 'reroll_cost');
    const cost =
      Number.isInteger(reroll_cost) &&
      reroll_cost > 0 &&
      reroll_cost <= 60 * MAX_SCALE &&
      reroll_cost % 60 === 0
        ? reroll_cost
        : null;

    if (lot === 0) {
      if (
        can_draw !== true ||
        (can_reroll !== undefined && can_reroll !== false) ||
        rerolled !== 0 ||
        (blessing !== undefined && blessing !== '') ||
        (bonus !== undefined && bonus !== 0)
      )
        return null;
      return {
        day,
        lot,
        can_draw: true,
        reroll_cost: cost,
        gift: cost ? giftPreview(field(source, 'gift'), cost / 60) : null,
      };
    }

    // A compact save can omit bonus. Only the exact day, lot and blessing
    // determine it. An explicit contradictory value is never a valid preview.
    const expected = lotBonus(blessing, lot);
    if (
      !expected ||
      (bonus !== undefined && bonus !== expected) ||
      (can_draw !== undefined && can_draw !== false) ||
      (rerolled !== 0 && rerolled !== 1) ||
      (rerolled === 1 && lot === 1)
    )
      return null;
    return {
      day,
      lot,
      blessing,
      bonus: expected,
      rerolled,
      can_reroll:
        can_reroll === true && lot < 3 && rerolled === 0 && cost !== null,
      reroll_cost: cost,
    };
  } catch {
    return null;
  }
}

// A retained view can predate a breakthrough. Recheck the quote without
// consuming getters again or discarding the blessing that survives it.
export function divinationQuote(view, realm) {
  if (!view?.reroll_cost) return null;
  if (realm === undefined) return view.reroll_cost;
  if (divinationStock(realm) === null) return null;
  const expected = 60 * (1 + Math.min(realm, MAX_SCALE - 1));
  return view.reroll_cost === expected ? expected : null;
}

// HeroApply checks the server's accounting day. The travel summary may
// advance TideView while retaining an old lot or an older sect snapshot.
export function readDivinationCalendar(daily, tideDay) {
  try {
    if (tideDay != null && !validDay(tideDay)) return null;
    if (daily == null) return { day: tideDay };
    if (typeof daily !== 'object' || Array.isArray(daily)) return null;
    const day = field(daily, 'day');
    if (day === undefined) return { day: tideDay };
    if (!validDay(day)) return null;
    if (tideDay && day < tideDay) return { day: tideDay };
    const resetAt = field(daily, 'reset_at');
    if (resetAt === undefined) return { day };
    if (!Number.isSafeInteger(resetAt)) return null;
    return { day, resetAt };
  } catch {
    return null;
  }
}

export function divinationStatus(view, utcDay, calendar = {}) {
  if (!view || !calendar) return 'missing';
  const { day, resetAt, boundary } = calendar;
  if (day != null && !validDay(day)) return 'missing';
  if (day && view.day < day) return 'expired';
  if (day && view.day > day) return 'future';
  if (resetAt !== undefined) {
    // DailyView.reset_at is next server-local midnight. Reject timestamps
    // outside the UTC−12 to UTC+14 range or paired with a different date.
    if (
      !day ||
      !Number.isSafeInteger(resetAt) ||
      resetAt <= 0 ||
      resetAt >= 253402300800
    )
      return 'missing';
    const offset = (Date.parse(day) + DAY_MS) / 1000 - resetAt;
    if (offset < -12 * 3600 || offset > 14 * 3600 || offset % 60 !== 0)
      return 'missing';
    if (boundary === 'expired' || boundary === 'future') return boundary;
    if (boundary !== 'current') return 'missing';
  } else {
    if (!validDay(utcDay)) return 'missing';
    if (view.day < utcDay) return 'expired';
    if (view.day > utcDay) return 'future';
  }
  return view.can_draw ? 'draw' : 'active';
}

// The reference date is supplied by the shared clock, never inferred from
// the lot itself. Neither future activity nor absolute payouts are knowable.
export function deriveDivinationAdvisor(snapshot) {
  try {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot))
      return { state: 'missing' };
    const utcDay = field(snapshot, 'utcDay');
    const period = field(snapshot, 'calendar');
    const calendar = period && {
      day: field(period, 'day'),
      resetAt: field(period, 'resetAt'),
      boundary: field(period, 'boundary'),
    };
    const view = readDivinationView(field(snapshot, 'divination'));
    const state = divinationStatus(view, utcDay, calendar);
    if (state !== 'draw' && state !== 'active') return { state };
    const cost = divinationQuote(view, field(snapshot, 'realm'));
    const timing = {};
    if (calendar?.resetAt) {
      const deadline = new Date(calendar.resetAt * 1000).toISOString();
      timing.reset = deadline.slice(0, 10);
      timing.resetTime = deadline.slice(11, 16);
    } else {
      timing.reset = new Date(Date.parse(utcDay) + DAY_MS)
        .toISOString()
        .split('T')[0];
    }
    if (state === 'draw')
      return { state, ...timing, gift: cost ? view.gift : null };

    const { lot, blessing, bonus, rerolled } = view;
    const report = { state, ...timing, lot, blessing, bonus };
    if (lot === 3) return { ...report, reroll: 'max' };
    if (rerolled === 1) return { ...report, reroll: 'used' };
    if (!cost || !view.can_reroll) return { ...report, reroll: 'unavailable' };

    // divineLot keeps the blessing and rolls max(randomLot, previousLot+1).
    let balance = null;
    try {
      balance = divinationStock(field(snapshot, 'stone'));
    } catch {
      // A broken balance cannot authorize a spend or imply a zero balance.
    }
    const gap = balance === null ? null : Math.max(0, cost - balance);
    return {
      ...report,
      reroll: gap === null ? 'unknown' : gap > 0 ? 'short' : 'ready',
      cost,
      gap,
      minimumBonus: lotBonus(blessing, lot + 1),
    };
  } catch {
    return { state: 'missing' };
  }
}
