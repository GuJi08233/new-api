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

import { CLASSES } from '../../dungeon/text';
import content from './content.json';

// controller/game_rift.go returns named records, newest first. Match the
// five visible slots even for sparse or oversized arrays.
const HISTORY_LIMIT = 5;
const schoolTags = content.rift_synergies.map(({ tag }) => tag);
const isCount = (n) => Number.isSafeInteger(n) && n >= 0;
const own = (object, key) =>
  Object.hasOwn(object, key) ? object[key] : undefined;

// A throwing getter also counts as a read. Cache its failure for any other
// slot pointing to the same record or array, for this snapshot only.
function readOnce(cache, source, read) {
  if (!cache.has(source)) {
    cache.set(source, null);
    cache.set(source, read(source));
  }
  return cache.get(source);
}

function readSynergies(tags) {
  if (tags == null) return [];
  if (!Array.isArray(tags)) return null;
  const length = own(tags, 'length');
  if (!isCount(length) || length > schoolTags.length) return null;
  const synergies = [];
  for (let i = 0; i < length; i++) {
    const tag = own(tags, i);
    if (typeof tag !== 'string' || !/^[a-z]+$/.test(tag)) return null;
    synergies.push(tag);
  }
  // Match RecordRift and the visible log: each active school once, in
  // catalog order. Unknown tags cannot turn a duplicate into a new run.
  return schoolTags.filter((tag) => synergies.includes(tag));
}

function readRun(record, tagCache) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return null;
  }
  const at = own(record, 'at');
  const classId = own(record, 'class');
  const floor = own(record, 'floor');
  const cleared = own(record, 'cleared');
  const crystals = own(record, 'crystals');
  const won = own(record, 'won');
  const abandoned = own(record, 'abandoned');
  if (
    !isCount(at) ||
    !CLASSES.includes(classId) ||
    !isCount(floor) ||
    floor === 0 ||
    !isCount(cleared) ||
    !isCount(crystals) ||
    typeof won !== 'boolean' ||
    (abandoned !== undefined && typeof abandoned !== 'boolean') ||
    (abandoned && won)
  ) {
    return null;
  }

  const tags = own(record, 'synergies');
  const synergies = readOnce(tagCache, tags, readSynergies);
  if (!synergies) return null;
  return {
    at,
    class: classId,
    floor,
    cleared,
    crystals,
    won,
    abandoned: abandoned === true,
    synergies,
  };
}

// Share a plain snapshot with the existing log. A bad accessor only discards
// its own row, and repeated references never re-read the same accessor.
export function readRiftHistory(history) {
  let length;
  try {
    if (!Array.isArray(history)) return [];
    length = own(history, 'length');
  } catch {
    return [];
  }
  if (!isCount(length)) return [];
  const records = new Map();
  // A circular row must not read the history slots again as school tags.
  const tagCache = new Map([[history, null]]);
  const readRecord = (record) => readRun(record, tagCache);
  const rows = [];
  for (let i = 0; i < Math.min(length, HISTORY_LIMIT); i++) {
    try {
      const row = readOnce(records, own(history, i), readRecord);
      if (row) rows.push(row);
    } catch {
      // Ignore unreadable slots and fields without losing adjacent runs.
    }
  }
  return rows;
}

function clearRate(runs) {
  const wins = runs.filter((run) => run.won).length;
  return Math.round((wins / runs.length) * 100);
}

export function deriveRiftHistoryAdvisor(history) {
  // Go preserves write order for same-second runs. Only identical snapshots
  // count as duplicates, never the timestamp alone.
  const seen = new Set();
  const runs = readRiftHistory(history).filter((run) => {
    const { at, floor, cleared, crystals, won, abandoned, synergies } = run;
    const key = [
      at,
      run.class,
      floor,
      cleared,
      crystals,
      won,
      abandoned,
      ...synergies,
    ].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const total = runs.length;
  if (!total) return null;
  runs.sort((a, b) => b.at - a.at);

  let won = 0;
  let retreats = 0;
  let bestFloor = 0;
  let bestRooms = 0;
  const stops = new Map();
  for (const run of runs) {
    bestFloor = Math.max(bestFloor, run.floor);
    bestRooms = Math.max(bestRooms, run.cleared);
    if (run.abandoned) retreats++;
    else if (run.won) won++;
    else stops.set(run.floor, (stops.get(run.floor) ?? 0) + 1);
  }

  // Map insertion order breaks ties in favour of the latest stop.
  let commonStop = null;
  for (const [floor, count] of stops) {
    if (!commonStop || count > commonStop.count) commonStop = { floor, count };
  }
  let advice = 'success';
  if (commonStop) advice = won ? 'compare' : 'guide';
  else if (retreats) advice = 'retreat';

  const trend =
    total < 4
      ? null
      : {
          previous: clearRate(runs.slice(2, 4)),
          recent: clearRate(runs.slice(0, 2)),
        };
  return {
    total,
    won,
    retreats,
    stopped: total - won - retreats,
    rate: clearRate(runs),
    bestFloor,
    bestRooms,
    commonStop,
    trend,
    advice,
  };
}
