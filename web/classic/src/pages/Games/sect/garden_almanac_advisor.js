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

import { almanacCalendar } from './almanac_advisor';
import { gardenBoard, isGardenCrop } from './sect_garden_advisor';

// garden_almanac.go identifies tiers by key and target, even in compact views.
export const GARDEN_ALMANAC_TIERS = Object.freeze([
  Object.freeze({ key: 'first', target: 1 }),
  Object.freeze({ key: 'familiar', target: 10 }),
  Object.freeze({ key: 'master', target: 30 }),
]);
const SPECIES = 6;
const MAX_PLOTS = 7;
const DAY = 86400;
const invalid = Symbol('unreadable');
const valid = (n) => Number.isSafeInteger(n) && n >= 0;

function record(value) {
  try {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  } catch {
    return false;
  }
}

// Read each own field at most once per report, including shared array slots.
// An unreadable field must not be treated as an empty plot or a false flag.
export function gardenSnapshotReader() {
  const cache = new WeakMap();
  return (source, key) => {
    if (!source || typeof source !== 'object') return undefined;
    let fields = cache.get(source);
    if (!fields) {
      fields = Object.create(null);
      cache.set(source, fields);
    }
    if (!Object.hasOwn(fields, key)) {
      try {
        fields[key] = Object.hasOwn(source, key) ? source[key] : undefined;
      } catch {
        fields[key] = invalid;
      }
    }
    return fields[key];
  };
}

function rows(source, limit, read) {
  try {
    if (!Array.isArray(source)) return null;
  } catch {
    return null;
  }
  const length = read(source, 'length');
  if (!valid(length) || length > limit) return null;
  return Array.from({ length }, (_, i) => read(source, i));
}

function almanacEntries(almanac, read) {
  const entries = read(almanac, 'entries');
  if (entries === invalid) return null;
  try {
    const source = Array.isArray(entries) ? entries : read(almanac, 'herbs');
    return rows(source, SPECIES, read);
  } catch {
    // A revoked entries proxy is unreadable, not a compact herbs list.
    return null;
  }
}

function almanacDate(almanac, read) {
  const term = read(almanac, 'term');
  return {
    day: read(almanac, 'day'),
    term: record(term)
      ? {
          key: read(term, 'key'),
          harvest_pct: read(term, 'harvest_pct'),
          herb_flat_bonus: read(term, 'herb_flat_bonus'),
        }
      : null,
  };
}

// The grid already needs these fields while the advisor is closed. Keep the
// original flags (including unreadable ones) for both consumers, before the
// grid applies its compact-view defaults. Only the grid reads rewards.
export function gardenAlmanacSnapshot(almanac) {
  if (!record(almanac)) return { day: undefined, term: null, entries: [] };
  const read = gardenSnapshotReader();
  const date = almanacDate(almanac, read);
  const entries = almanacEntries(almanac, read);
  return {
    ...date,
    entries: entries?.map((entry) => {
      const key = record(entry) && read(entry, 'key');
      if (!isGardenCrop(key)) return null;
      const tiers = rows(
        read(entry, 'milestones'),
        GARDEN_ALMANAC_TIERS.length,
        read,
      );
      return {
        key,
        count: read(entry, 'count'),
        milestones: tiers?.map((item) =>
          record(item)
            ? {
                key: read(item, 'key'),
                target: read(item, 'target'),
                claimed: read(item, 'claimed'),
                claimable: read(item, 'claimable'),
                source: item,
              }
            : null,
        ),
      };
    }),
  };
}

// Duplicate records cannot establish a unique count, claim state or duration.
function byKey(list, read) {
  const index = Object.create(null);
  for (const row of list ?? []) {
    if (!record(row)) continue;
    const key = read(row, 'key');
    if (typeof key !== 'string') continue;
    index[key] = Object.hasOwn(index, key) ? null : row;
  }
  return index;
}

function collectionProgress(entry, key, read) {
  const count = read(entry, 'count');
  if (!valid(count)) return null;
  const tiers = GARDEN_ALMANAC_TIERS;
  const milestones = byKey(
    rows(read(entry, 'milestones'), tiers.length, read),
    read,
  );
  const pending = [];
  const unknown = [];
  let next = null;
  for (const tier of tiers) {
    if (count < tier.target) {
      next = tier;
      break;
    }
    const item = milestones[tier.key];
    const target = read(item, 'target');
    const claimed = read(item, 'claimed');
    const claimable = read(item, 'claimable');
    if (target === tier.target && claimed === false && claimable === true)
      pending.push(tier.key);
    else if (target !== tier.target || claimed !== true || claimable !== false)
      unknown.push(tier.key);
  }
  return Object.freeze({
    key,
    count,
    next,
    gap: next ? next.target - count : 0,
    pending: Object.freeze(pending),
    unknown: Object.freeze(unknown),
  });
}

function seasonalPlan(snapshot, almanac, progress, read) {
  const at = read(snapshot, 'snapshotAt');
  if (!valid(at)) return null;
  const field = read(snapshot, 'field');
  const hall = read(snapshot, 'hall');
  const level = read(field, 'level');
  const calendar = almanacCalendar(
    almanacDate(almanac, read),
    {
      founded: read(snapshot, 'founded'),
      day: read(snapshot, 'day'),
      snapshotAt: at,
      field: field == null ? null : { level },
      hall: hall == null ? null : { level: read(hall, 'level') },
    },
    read(snapshot, 'utcDayIndex'),
  );
  if (calendar.status !== 'ready') return null;

  // One harvest advances the codex by one, regardless of yield or bonuses.
  // A plot ripening at midnight belongs to the following UTC term.
  const plots = rows(read(snapshot, 'plots'), MAX_PLOTS, read);
  if (!plots?.length) return null;
  const plans = Object.create(null);
  for (const { key, gap, next } of progress) {
    if (gap)
      plans[key] = {
        key,
        gap,
        tier: next.key,
        ready: 0,
        today: 0,
        tomorrow: 0,
        sow: 0,
      };
  }
  let empty = 0;
  for (const plot of plots) {
    if (!record(plot)) return null;
    const key = read(plot, 'crop');
    const ripe = read(plot, 'ripe');
    if ((key === undefined || key === '') && ripe === undefined) {
      empty++;
      continue;
    }
    if (
      !isGardenCrop(key) ||
      !valid(ripe) ||
      !ripe ||
      ripe >= calendar.end + DAY
    )
      return null;
    const plan = plans[key];
    if (!plan) continue;
    if (ripe <= at) plan.ready++;
    if (ripe < calendar.end) plan.today++;
    else plan.tomorrow++;
    plan.gap = Math.max(0, plan.gap - 1);
  }

  const order = Object.values(plans).sort((a, b) => a.gap - b.gap);
  if (empty && level) {
    // Reuse CropSpec bounds on a projection that excludes prices and rewards.
    const specs = byKey(rows(read(snapshot, 'crops'), SPECIES, read), read);
    const crops = order.map(({ key }) => ({
      __proto__: null,
      key,
      field: read(specs[key], 'field'),
      seconds: read(specs[key], 'seconds'),
    }));
    const board = gardenBoard({ __proto__: null, crops });
    // Spend each vacant slot once, preferring the closest remaining tier.
    for (const crop of board.crops) {
      const plan = plans[crop.key];
      if (!crop.seconds || crop.field > level || !plan.gap) continue;
      plan.sow = Math.min(empty, plan.gap);
      if (at + crop.seconds < calendar.end) plan.today += plan.sow;
      else plan.tomorrow += plan.sow;
      plan.gap -= plan.sow;
      empty -= plan.sow;
      if (!empty) break;
    }
  }
  return Object.freeze({
    today: calendar.term.key,
    tomorrow: calendar.next.key,
    order: Object.freeze(
      order.filter((row) => row.today || row.tomorrow).map(Object.freeze),
    ),
  });
}

export function deriveGardenAlmanacAdvisor(snapshot) {
  try {
    if (!record(snapshot)) return null;
    const read = gardenSnapshotReader();
    const almanac = read(snapshot, 'almanac');
    if (!record(almanac)) return null;
    const index = byKey(almanacEntries(almanac, read), read);
    const progress = [];
    let collected = 0;
    let reached = 0;
    let pending = 0;
    for (const key of Object.keys(index)) {
      if (!isGardenCrop(key)) continue;
      const row = collectionProgress(index[key], key, read);
      if (!row) continue;
      if (row.count > 0) collected++;
      reached += GARDEN_ALMANAC_TIERS.filter(
        (tier) => row.count >= tier.target,
      ).length;
      pending += row.pending.length;
      progress.push(row);
    }
    if (!progress.length) return null;
    // Prefer first harvests on equal gaps. Leave completed species at the end.
    progress.sort((a, b) => {
      if (!a.gap || !b.gap) return b.gap - a.gap;
      return a.gap - b.gap || a.count - b.count;
    });
    let season = null;
    if (progress[0].gap) {
      try {
        season = seasonalPlan(snapshot, almanac, progress, read);
      } catch {
        // Broken plot or calendar proxies do not erase lifetime progress.
      }
    }
    return Object.freeze({
      collected,
      reached,
      pending,
      total: progress.length * GARDEN_ALMANAC_TIERS.length,
      missing: SPECIES - progress.length,
      progress: Object.freeze(progress),
      season,
    });
  } catch {
    return null;
  }
}
