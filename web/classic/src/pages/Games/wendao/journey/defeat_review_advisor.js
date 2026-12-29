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

// pkg/wendao/review.go emits at most three distinct hero_tip events.
// n is a target realm, capacity, count or gain, never a comparable score.
// Only beast and potions omit n (Ev uses omitempty for zero).
const TIP_RANGES = new Map([
  ['break', [1, 6]],
  ['cultivate', [5, 5]],
  ['team', [1, 2]],
  ['spring', [3, 3]],
  ['cuiti', [1, 70]],
  ['jingang', [8, 8]],
  ['longhu', [1, 1]],
  ['jiuzhuan', [1, 2]],
  ['refine_vital', [3, 3]],
  ['refine_guard', [2, 2]],
  ['refine_edge', [5, 5]],
  ['wear', [1, 8]],
  ['potions', [0, 0]],
  ['beast', [0, 0]],
  ['upgrade', [1, 80]],
]);

function own(source, key) {
  return Object.hasOwn(source, key) ? source[key] : undefined;
}

// The recap, the original links and the checklist share one immutable
// snapshot. Only brand our own copies, never cache a caller's mutable input.
const snapshots = new WeakSet();
const EMPTY = Object.freeze({ cause: null, tips: Object.freeze([]) });
snapshots.add(EMPTY);

export function readDefeatReview(events, summary = null) {
  if (snapshots.has(events)) return events;
  let length;
  try {
    if (!Array.isArray(events)) return EMPTY;
    length = own(events, 'length');
    // Allow unrelated settlement events, but never walk a huge sparse array.
    if (!Number.isSafeInteger(length) || length < 0 || length > 512)
      return EMPTY;
  } catch {
    return EMPTY;
  }
  const seen = new WeakSet();
  let cause = null;
  const tips = [];
  for (let i = 0; i < length; i++) {
    try {
      const row = own(events, i);
      if (!row || typeof row !== 'object' || seen.has(row)) continue;
      // Mark before reading k, even a failed getter must not be retried.
      seen.add(row);
      if (Array.isArray(row)) continue;
      const k = own(row, 'k');
      if (k === 'hero_review') {
        const s = own(row, 's');
        if (s === 'close' || s === 'burst' || s === 'slow') cause ??= s;
        continue;
      }
      if (k !== 'hero_tip') {
        if (summary && typeof k === 'string') {
          const entry = summaryEvent(row, k);
          if (entry) summary.push(entry);
        }
        continue;
      }
      // review.go prefixes its tips with hero_review. Never attach an
      // orphaned tip from an earlier or unreadable review.
      if (!cause || tips.length === 3) continue;
      const s = own(row, 's');
      const range = TIP_RANGES.get(s);
      if (!range || tips.some((tip) => tip.s === s)) continue;
      const [min, max] = range;
      const value = own(row, 'n');
      const n = value === undefined && max === 0 ? 0 : value;
      if (!Number.isSafeInteger(n) || n < min || n > max) continue;
      tips.push(Object.freeze({ s, n }));
    } catch {
      // Discard just the unreadable event, retaining other usable evidence.
    }
  }
  if (!cause) return EMPTY;
  const snapshot = Object.freeze({ cause, tips: Object.freeze(tips) });
  snapshots.add(snapshot);
  return snapshot;
}

// heroEventLines also consumes the settlement stream. Give it only the
// scalars it displays so it never evaluates a review getter a second time.
function summaryEvent(row, k) {
  const entry = { __proto__: null, k };
  const key = own(row, 's');
  if (key !== undefined) {
    if (typeof key !== 'string' || Object.hasOwn(Object.prototype, key))
      return null;
    entry.s = key;
  }
  const signed = k === 'res' || k === 'pill' || k === 'rare';
  for (const field of ['n', 'v', 'stone', 'herb', 'exp', 'essence']) {
    const value = own(row, field);
    if (value === undefined) continue;
    if (field === 'exp') {
      if (
        !Number.isFinite(value) ||
        value < 0 ||
        value > Number.MAX_SAFE_INTEGER
      )
        return null;
    } else if (
      !Number.isSafeInteger(value) ||
      (value < 0 && !(signed && field === 'n'))
    ) {
      return null;
    }
    entry[field] = value;
  }
  if (signed && (!entry.s || entry.n === undefined)) return null;
  return Object.freeze(entry);
}

export function readDefeatRecap(ended) {
  const summary = [];
  try {
    return { review: readDefeatReview(own(ended, 'events'), summary), summary };
  } catch {
    return { review: EMPTY, summary };
  }
}

// The API puts events beside ended. BattleStage can also receive a flat
// result. Retain only our own frozen copy across heartbeats and practice.
const battleResults = new WeakSet();

export function readBattleResult(source, context) {
  if (battleResults.has(source)) return source;
  let ended, won, fled;
  try {
    ended = context ? own(source, 'ended') : source;
    if (!ended || typeof ended !== 'object' || Array.isArray(ended))
      return null;
    won = own(ended, 'won');
    fled = own(ended, 'fled');
  } catch {
    return null;
  }
  if (
    typeof won !== 'boolean' ||
    (fled !== undefined && typeof fled !== 'boolean')
  )
    return null;

  const result = {
    __proto__: null,
    won,
    fled: fled === true || context?.flee === true,
    ...readDefeatRecap(source),
  };
  for (const field of ['ticks', 'kills', 'damage_dealt', 'damage_taken']) {
    try {
      const n = own(ended, field);
      if (Number.isSafeInteger(n) && n >= 0) result[field] = n;
    } catch {
      // An unreadable statistic need not hide the other evidence.
    }
  }
  const meta = context ?? ended;
  try {
    result.returnTarget = own(meta, 'returnTarget');
    result.firstBackhillWin = won && own(meta, 'firstBackhillWin') === true;
  } catch {
    // Missing navigation metadata leaves the back button available.
  }
  Object.freeze(result.summary);
  battleResults.add(result);
  return Object.freeze(result);
}

// No prices, inventory or success rates are part of a defeat. Prefer a
// relevant change to the current loadout, then immediate targeted gains,
// then lasting investments. Preserve the server's order within each tier.
const LOADOUT = ['wear', 'team', 'beast'];
const PRIORITY = {
  burst: [
    LOADOUT,
    ['jingang'],
    ['refine_guard', 'cuiti', 'refine_vital', 'spring', 'cultivate', 'break'],
  ],
  slow: [LOADOUT, ['longhu'], ['upgrade', 'refine_edge', 'jiuzhuan', 'break']],
  close: [
    LOADOUT,
    ['potions', 'jingang', 'longhu'],
    ['upgrade', 'cultivate', 'spring', 'cuiti', 'break'],
  ],
};

export function deriveDefeatReviewAdvisor(events) {
  const { cause, tips } = readDefeatReview(events);
  if (!cause) return { cause: null, steps: [] };
  const tiers = PRIORITY[cause];
  const steps = tips.map(({ s, n }) => {
    const tier = tiers.findIndex((keys) => keys.includes(s));
    return { s, n, tier: tier < 0 ? tiers.length : tier };
  });
  steps.sort((a, b) => a.tier - b.tier);
  return { cause, steps };
}
