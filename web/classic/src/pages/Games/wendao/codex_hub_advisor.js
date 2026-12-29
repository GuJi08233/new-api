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

import { readCodexItems } from './codex_overview_advisor';

// CodexHubView includes both sect collections even before founding a sect.
// Catalogue order also breaks ties between equally close collections.
const catalogue = {
  travel_atlas: 18,
  gazette: 14,
  affix_codex: 10,
  beast_bonds: 6,
  meridian: 24,
  dao_titles: 8,
  garden_almanac: 6,
  manuals: 3,
};
const keys = Object.keys(catalogue);
const catalogueTotal = Object.values(catalogue).reduce((sum, n) => sum + n, 0);
// Remember identities, never values, across the modal's sanitized copy.
const hubInputs = new WeakMap();
const count = (n) => Number.isSafeInteger(n) && n >= 0;
const matches = (value, expected) => value === undefined || value === expected;

// Only missing fields may use a display default. A failed read is invalid.
export function codexHubField(source, key, array = false) {
  try {
    if (
      !source ||
      typeof source !== 'object' ||
      Array.isArray(source) !== array
    )
      return null;
    return Object.hasOwn(source, key) ? (source[key] ?? null) : undefined;
  } catch {
    return null;
  }
}

// The modal needs the original order, navigation and display counters. Read
// them once, without running the advisor or trusting array methods on input.
export function readCodexHub(source, withNavigation = false) {
  const seen = new Map();
  function readRows(list, hints = false) {
    const size = codexHubField(list, 'length', true);
    if (!count(size) || (!hints && size > keys.length)) return null;
    const length = hints ? Math.min(size, 3) : size;
    const rows = [];
    const used = new Set();
    for (let i = 0; i < length; i++) {
      const item = codexHubField(list, i, true);
      if (item === source) return null;
      let row = seen.get(item);
      if (!row) {
        const key = codexHubField(item, 'key');
        const collected = codexHubField(item, 'collected');
        const total = codexHubField(item, 'total');
        const percent = codexHubField(item, 'percent');
        if (
          !keys.includes(key) ||
          !count(collected) ||
          !count(total) ||
          !total ||
          collected > total ||
          (percent !== undefined && (!count(percent) || percent > 100))
        )
          return null;
        row = { __proto__: null, key, collected, total };
        if (percent !== undefined) row.percent = percent;
        if (withNavigation) row.navigation = item;
        seen.set(item, row);
      }
      if (used.has(row.key)) return null;
      used.add(row.key);
      rows.push(row);
    }
    return rows;
  }

  const list = codexHubField(source, 'dimensions');
  const dimensions = readRows(list);
  if (!dimensions) return null;
  const hub = { __proto__: null, dimensions };
  for (const key of ['collected', 'total', 'percent', 'rank']) {
    const value = codexHubField(source, key);
    if (value === undefined) continue;
    if (!count(value)) return null;
    hub[key] = value;
  }
  const hints = withNavigation ? codexHubField(source, 'next_hints') : null;
  if (withNavigation) {
    hub.next_hints =
      hints === list ? dimensions.slice(0, 3) : (readRows(hints, true) ?? []);
    hub.complete =
      hub.total === catalogueTotal &&
      hub.collected === hub.total &&
      matches(hub.rank, 4) &&
      matches(hub.percent, 100) &&
      dimensions.length === keys.length &&
      dimensions.every(
        (row) =>
          row.total === catalogue[row.key] &&
          row.collected === row.total &&
          matches(row.percent, 100),
      );
  }
  const inputs = new WeakSet([source, list, ...seen.keys()]);
  if (hints && typeof hints === 'object') inputs.add(hints);
  hubInputs.set(hub, inputs);
  return hub;
}

// Ranks have no rewards. Only verified AchieveView rows can be claimable.
// Reject a partial list or contradictory counters without losing hub progress.
function codexMilestones(achieves, inputs) {
  if (inputs.has(achieves)) return null;
  if (!matches(codexHubField(achieves, 'partial'), false)) return null;
  const items = codexHubField(achieves, 'items');
  if (inputs.has(items)) return null;
  const snapshot = readCodexItems(
    items,
    false,
    (row) => row === achieves || inputs.has(row),
  );
  if (
    !snapshot?.items.length ||
    snapshot.partial ||
    codexHubField(achieves, 'total') !== snapshot.items.length
  )
    return null;
  const ready = [];
  let claimed = 0;
  let nearest = null;
  for (const item of snapshot.items) {
    if (item.claimed) {
      claimed++;
    } else if (item.done) {
      // Legacy flag-only rows cannot verify that the goal was reached.
      if (item.target === undefined) return null;
      ready.push(item.id);
    } else if (item.target !== undefined) {
      const { id, target, progress } = item;
      const gap = target - progress;
      if (
        !nearest ||
        gap < nearest.gap ||
        (gap === nearest.gap && target > nearest.target)
      )
        nearest = { id, progress, target, gap };
    }
  }
  if (
    codexHubField(achieves, 'done') !== claimed + ready.length ||
    codexHubField(achieves, 'claimed') !== claimed ||
    codexHubField(achieves, 'unclaimed') !== ready.length
  )
    return null;
  return { ready, nearest };
}

export function deriveCodexHubAdvisor(source, achieves) {
  const hub = readCodexHub(source);
  if (hub?.dimensions.length !== keys.length) return null;
  const rows = [];
  let collected = 0;
  let total = 0;
  const byKey = new Map(hub.dimensions.map((row) => [row.key, row]));
  for (const key of keys) {
    const row = byKey.get(key);
    if (row?.total !== catalogue[key]) return null;
    const percent = Math.round((row.collected * 100) / row.total);
    if (!matches(row.percent, percent)) return null;
    collected += row.collected;
    total += row.total;
    rows.push({ ...row, percent, gap: row.total - row.collected });
  }
  // The rank uses the rounded percentage. Invert that rounding to find
  // the first count that reaches the next 25-point boundary.
  const percent = Math.round((collected * 100) / total);
  const rank = Math.floor(percent / 25);
  if (
    !matches(hub.collected, collected) ||
    !matches(hub.total, total) ||
    !matches(hub.percent, percent) ||
    !matches(hub.rank, rank)
  )
    return null;
  const next =
    rank < 4
      ? {
          rank: rank + 1,
          gap: Math.ceil((((rank + 1) * 25 - 0.5) * total) / 100) - collected,
        }
      : null;
  // Match NextHints without reading navigation targets or sorting the save.
  const gapPercent = (row) => Math.ceil((100 * row.gap) / row.total);
  const priorities = rows
    .filter((row) => row.gap > 0)
    .sort((a, b) => gapPercent(a) - gapPercent(b))
    .slice(0, 3);
  return {
    collected,
    total,
    percent,
    rank,
    next,
    rows,
    priorities,
    milestones: codexMilestones(
      achieves,
      hubInputs.get(source) ?? hubInputs.get(hub),
    ),
  };
}
