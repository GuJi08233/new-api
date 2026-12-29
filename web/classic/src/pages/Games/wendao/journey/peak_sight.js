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

import { dailyPuzzleSnapshot, isPuzzleRecord } from '../world/qi_slide';

const indices = [0, 1, 2, 3];
const sides = ['top', 'bottom', 'left', 'right'];
const fields = new Set([
  'day',
  ...sides,
  'solves',
  'done',
  'full',
  'reward',
  'history',
]);

function four(values, valid) {
  return (
    Array.isArray(values) &&
    values.length === 4 &&
    indices.every((i) => valid(values[i]))
  );
}

function height(n) {
  return Number.isInteger(n) && n >= 1 && n <= 4;
}

function visible(line) {
  let high = 0;
  let count = 0;
  for (const n of line) {
    if (n > high) {
      high = n;
      count++;
    }
  }
  return count;
}

// 重复的高度立即标记。整行或整列填好后，才从两端核对可见数。
export function peakSightProgress(view, grid) {
  const conflicts = new Set();
  const clues = { top: [], bottom: [], left: [], right: [] };
  let matched = 0;
  let missed = 0;
  let filled = 0;
  for (const i of indices) {
    for (const n of grid[i]) if (height(n)) filled++;
    for (const column of [false, true]) {
      const line = column ? grid.map((row) => row[i]) : grid[i];
      let complete = true;
      for (const j of indices) {
        const n = line[j];
        if (!height(n)) complete = false;
        else if (line.indexOf(n) !== line.lastIndexOf(n)) {
          conflicts.add(column ? j * 4 + i : i * 4 + j);
          complete = false;
        }
      }
      if (!complete) continue;
      const [near, far] = column ? ['top', 'bottom'] : ['left', 'right'];
      for (const side of [near, far]) {
        if (!view[side][i]) continue;
        const count = visible(side === near ? line : line.slice().reverse());
        const ok = count === view[side][i];
        clues[side][i] = ok;
        if (ok) matched++;
        else missed++;
      }
    }
  }
  return {
    conflicts,
    clues,
    matched,
    missed,
    filled,
    solved: filled === 16 && !conflicts.size && !missed,
  };
}

// 拒绝无解和约束过少的回包。只统计解数，最多遍历 576 个拉丁方，不保存答案。
function validClues(view) {
  for (const side of sides) {
    const line = view[side];
    if (
      !four(line, (n) => Object.is(n, 0) || height(n)) ||
      line.filter(Boolean).length !== 2
    )
      return false;
  }
  const grid = indices.map(() => [0, 0, 0, 0]);
  const rows = [0, 0, 0, 0];
  const cols = [0, 0, 0, 0];
  let count = 0;
  function matches(line, near, far) {
    return (
      (!near || visible(line) === near) &&
      (!far || visible(line.slice().reverse()) === far)
    );
  }
  function visit(pos) {
    if (pos === 16) {
      if (
        indices.every((c) =>
          matches(
            grid.map((row) => row[c]),
            view.top[c],
            view.bottom[c],
          ),
        )
      )
        count++;
      return;
    }
    const r = Math.floor(pos / 4);
    const c = pos % 4;
    for (let n = 1; n <= 4 && count < 3; n++) {
      const bit = 1 << n;
      if ((rows[r] | cols[c]) & bit) continue;
      grid[r][c] = n;
      if (c === 3 && !matches(grid[r], view.left[r], view.right[r])) continue;
      rows[r] |= bit;
      cols[c] |= bit;
      visit(pos + 1);
      rows[r] &= ~bit;
      cols[c] &= ~bit;
    }
  }
  visit(0);
  return count === 1 || count === 2;
}

export function validPeakSightView(view, previous, grid) {
  view = dailyPuzzleSnapshot(view);
  if (previous != null) {
    previous = dailyPuzzleSnapshot(previous);
    if (!validPeakSightView(previous)) return false;
  }
  if (grid !== undefined) grid = dailyPuzzleSnapshot(grid);
  if (
    !isPuzzleRecord(view) ||
    typeof view.day !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(view.day) ||
    Object.keys(view).some((key) => !fields.has(key))
  )
    return false;
  const { day, solves, done, full, history, reward } = view;
  const date = Date.parse(day);
  if (
    !Number.isFinite(date) ||
    new Date(date).toISOString().slice(0, 10) !== day ||
    !validClues(view) ||
    !Number.isSafeInteger(solves) ||
    solves < 0 ||
    Object.is(solves, -0) ||
    typeof done !== 'boolean' ||
    (full !== undefined && typeof full !== 'boolean')
  )
    return false;

  const elapsed = previous
    ? (date - Date.parse(previous.day)) / 86400000
    : null;
  if (elapsed === 0) {
    if (
      sides.some((side) => view[side].join() !== previous[side].join()) ||
      (previous.done && !done) ||
      (!done && !!history !== !!previous.history) ||
      solves !== previous.solves + Number(done && !previous.done)
    )
      return false;
  } else if (previous) {
    const gained = solves - previous.solves;
    if (
      elapsed < 0 ||
      gained < Number(done) ||
      gained > elapsed - Number(previous.done) + Number(done)
    )
      return false;
  }
  if (grid !== undefined) {
    if (
      elapsed !== 0 ||
      previous.done ||
      previous.full ||
      !done ||
      !four(grid, (row) => four(row, height)) ||
      !peakSightProgress(view, grid).solved
    )
      return false;
  }
  if (done) {
    return (
      !full &&
      solves > 0 &&
      history === undefined &&
      isPuzzleRecord(reward) &&
      reward.exp === 10 &&
      Object.keys(reward).length === 1
    );
  }
  if (reward !== undefined) return false;
  if (history === undefined) {
    return (
      !previous ||
      elapsed === 0 ||
      solves - previous.solves <= elapsed - 1 - Number(previous.done)
    );
  }
  return (
    isPuzzleRecord(history) &&
    history.done === true &&
    history.solves === solves &&
    validPeakSightView(history, elapsed === 0 ? previous.history : previous) &&
    date - Date.parse(history.day) === 86400000
  );
}

export const peakSightPuzzle = {
  slug: 'peak-sight',
  submitPath: '/solve',
  result: 'peak_sight_result',
  request(day, grid) {
    grid = dailyPuzzleSnapshot(grid);
    if (!four(grid, (row) => four(row, height))) return null;
    return Object.freeze({
      request_id: `peak-sight:${day}:${grid.flat().join('')}`,
      expected_day: day,
      grid,
    });
  },
  validate: validPeakSightView,
  validateSubmission: validPeakSightView,
};
