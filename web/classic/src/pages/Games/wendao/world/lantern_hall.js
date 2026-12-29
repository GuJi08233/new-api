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

import {
  sealSnapshot,
  sealInputs,
  sealRecord,
  validSealDay,
} from '../journey/seal_view';

export const emptyCell = -2;
const fields = new Set([
  'day',
  'initial',
  'done',
  'solves',
  'full',
  'reward',
  'history',
]);

// 低位从左上角开始。空格的视野包括自身，墙的视野只包括四邻空格。
export function lanternHallLayout(initial) {
  initial = sealSnapshot(initial);
  if (!Array.isArray(initial) || initial.length !== 16) return null;
  let open = 0;
  const clues = [];
  let walls = 0;
  for (let i = 0; i < 16; i++) {
    const value = initial[i];
    if (
      !Number.isInteger(value) ||
      Object.is(value, -0) ||
      value < emptyCell ||
      value > 4
    )
      return null;
    if (value === emptyCell) open |= 1 << i;
    else walls++;
    if (value >= 0) clues.push(i);
  }
  if (walls < 4 || walls > 6 || clues.length < 2 || clues.length >= walls)
    return null;
  const sight = initial.map((value, i) => {
    let mask = open & (1 << i);
    for (const step of [-4, -1, 1, 4]) {
      for (let j = i + step; j >= 0 && j < 16; j += step) {
        if (Math.abs(step) === 1 && i >> 2 !== j >> 2) break;
        if (initial[j] !== emptyCell) break;
        mask |= 1 << j;
        if (value !== emptyCell) break;
      }
    }
    return mask;
  });
  return { initial, open, sight, clues };
}

function countBits(mask) {
  let n = 0;
  while (mask) {
    n++;
    mask &= mask - 1;
  }
  return n;
}

export function lanternHallProgress(layout, lamps) {
  const { initial, open, sight, clues } = layout;
  let lit = 0;
  let conflicts = 0;
  for (let i = 0; i < 16; i++) {
    const bit = 1 << i;
    if (!(lamps & bit)) continue;
    lit |= sight[i];
    if (!(open & bit) || sight[i] & lamps & ~bit) conflicts |= bit;
  }
  const counts = [];
  let matched = 0;
  let excess = false;
  for (const i of clues) {
    counts[i] = countBits(sight[i] & lamps);
    if (counts[i] === initial[i]) matched++;
    if (counts[i] > initial[i]) excess = true;
  }
  return {
    lit,
    litCount: countBits(lit),
    total: countBits(open),
    conflicts,
    counts,
    matched,
    excess,
    solved: !conflicts && lit === open && matched === clues.length,
  };
}

export function lanternHallGrid(lamps) {
  return Array.from({ length: 4 }, (_, r) =>
    Array.from({ length: 4 }, (_, c) => (lamps >> (4 * r + c)) & 1),
  );
}

// 只枚举空格子集，最多 4096 种。校验完成即丢弃灯位。
function solvable(layout) {
  for (let lamps = layout.open; lamps; lamps = (lamps - 1) & layout.open) {
    if (lanternHallProgress(layout, lamps).solved) return true;
  }
  return false;
}

function lampMask(grid) {
  if (!Array.isArray(grid) || grid.length !== 4) return null;
  let lamps = 0;
  for (let r = 0; r < 4; r++) {
    const row = grid[r];
    if (!Array.isArray(row) || row.length !== 4) return null;
    for (let c = 0; c < 4; c++) {
      if (row[c] === 1) lamps |= 1 << (r * 4 + c);
      else if (!Object.is(row[c], 0)) return null;
    }
  }
  return lamps;
}

export function validLanternHallView(view, previous, grid) {
  [view, previous, grid] = sealInputs(view, previous, grid);
  if (
    !sealRecord(view) ||
    !validSealDay(view.day) ||
    (previous !== null && !validLanternHallView(previous)) ||
    (grid !== undefined && (!previous || previous.done || previous.full)) ||
    Object.keys(view).some((key) => !fields.has(key))
  )
    return false;
  const { day, initial, solves: total, done, full, history, reward } = view;
  const date = Date.parse(day);
  const layout = lanternHallLayout(initial);
  if (
    !layout ||
    !Number.isSafeInteger(total) ||
    total < 0 ||
    Object.is(total, -0) ||
    typeof done !== 'boolean' ||
    (full !== undefined && typeof full !== 'boolean')
  )
    return false;

  const elapsed = previous
    ? (date - Date.parse(previous.day)) / 86400000
    : null;
  if (elapsed === 0) {
    if (
      initial.join() !== previous.initial.join() ||
      (previous.done && !done) ||
      (!done && !!history !== !!previous.history) ||
      total !== previous.solves + Number(done && !previous.done)
    )
      return false;
  } else if (previous) {
    const gained = total - previous.solves;
    if (
      elapsed < 0 ||
      gained < Number(done) ||
      gained > elapsed - Number(previous.done) + Number(done)
    )
      return false;
  }
  if (grid !== undefined) {
    const lamps = lampMask(grid);
    if (
      elapsed !== 0 ||
      !done ||
      lamps === null ||
      !lanternHallProgress(layout, lamps).solved
    )
      return false;
  } else if (!solvable(layout)) return false;
  if (done) {
    return (
      !full &&
      total > 0 &&
      history === undefined &&
      sealRecord(reward) &&
      reward.exp === 10 &&
      Object.keys(reward).length === 1
    );
  }
  if (reward !== undefined) return false;
  if (history === undefined) {
    return (
      !previous ||
      elapsed === 0 ||
      total - previous.solves <= elapsed - 1 - Number(previous.done)
    );
  }
  return (
    sealRecord(history) &&
    history.done === true &&
    history.solves === total &&
    validLanternHallView(
      history,
      elapsed === 0 ? previous.history : previous,
    ) &&
    date - Date.parse(history.day) === 86400000
  );
}

export const lanternHallPuzzle = {
  slug: 'lantern-hall',
  submitPath: '/solve',
  result: 'lantern_hall_result',
  request(day, grid) {
    grid = sealSnapshot(grid);
    if (!validSealDay(day) || lampMask(grid) === null) return null;
    return Object.freeze({
      request_id: `lantern-hall:${day}:${grid.flat().join('')}`,
      expected_day: day,
      grid,
    });
  },
  validate: validLanternHallView,
  validateSubmission: validLanternHallView,
};
