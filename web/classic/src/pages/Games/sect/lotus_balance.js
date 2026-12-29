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

import { dailyPuzzleSnapshot, isPuzzleRecord } from '../wendao/world/qi_slide';

const indices = [0, 1, 2, 3];
const fields = new Set([
  'day',
  'initial',
  'done',
  'solves',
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

const validGrid = (grid) =>
  four(grid, (row) => four(row, (cell) => Object.is(cell, 0) || cell === 1));

// 每条线单独计数，未填满的线不参与查重。4 格中某一方超过 2 枚也覆盖了连三。
export function lotusBalanceProgress(initial, grid) {
  let filled = 0;
  let conflicts = 0;
  let excess = false;
  let duplicate = false;
  for (const column of [false, true]) {
    const seen = new Map();
    for (let i = 0; i < 4; i++) {
      let yin = 0;
      let yang = 0;
      let pattern = 0;
      let yinCells = 0;
      let yangCells = 0;
      for (let j = 0; j < 4; j++) {
        const r = column ? j : i;
        const c = column ? i : j;
        const bit = 1 << (4 * r + c);
        const value = grid[r][c];
        if (initial[r][c] !== -1 && initial[r][c] !== value) conflicts |= bit;
        if (value === -1) continue;
        if (Object.is(value, 0)) {
          yin++;
          yinCells |= bit;
        } else if (value === 1) {
          yang++;
          yangCells |= bit;
          pattern |= 1 << j;
        } else conflicts |= bit;
      }
      if (!column) filled += yin + yang;
      if (yin > 2 || yang > 2) {
        conflicts |= yin > 2 ? yinCells : yangCells;
        excess = true;
      }
      if (yin + yang !== 4) continue;
      const cells = yinCells | yangCells;
      if (seen.has(pattern)) {
        duplicate = true;
        conflicts |= cells | seen.get(pattern);
      }
      seen.set(pattern, cells);
    }
  }
  return {
    filled,
    conflicts,
    excess,
    duplicate,
    solved: filled === 16 && !conflicts,
  };
}

// 仅在接收服务器题面时枚举十个空格，确认存在解后即丢弃。
function validInitial(initial) {
  if (
    !four(initial, (row) =>
      four(row, (v) => v === -1 || Object.is(v, 0) || v === 1),
    )
  )
    return false;
  const cells = initial.flat();
  if (
    cells.filter((v) => v === 0).length !== 3 ||
    cells.filter((v) => v === 1).length !== 3
  )
    return false;
  const empty = [];
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === -1) empty.push(i);
  }
  const grid = initial.map((row) => row.slice());
  for (let mask = 0; mask < 1 << empty.length; mask++) {
    for (let j = 0; j < empty.length; j++) {
      const i = empty[j];
      grid[i >> 2][i % 4] = (mask >> j) & 1;
    }
    if (lotusBalanceProgress(initial, grid).solved) return true;
  }
  return false;
}

export function validLotusBalanceView(view, previous, grid) {
  view = dailyPuzzleSnapshot(view);
  if (previous != null) {
    previous = dailyPuzzleSnapshot(previous);
    if (!validLotusBalanceView(previous)) return false;
  }
  if (grid !== undefined) grid = dailyPuzzleSnapshot(grid);
  if (
    !isPuzzleRecord(view) ||
    typeof view.day !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(view.day) ||
    Object.keys(view).some((key) => !fields.has(key))
  )
    return false;
  const { day, initial, solves, done, full, history, reward } = view;
  const date = Date.parse(day);
  if (
    !Number.isFinite(date) ||
    new Date(date).toISOString().slice(0, 10) !== day ||
    !validInitial(initial) ||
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
      initial.join('|') !== previous.initial.join('|') ||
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
      !validGrid(grid) ||
      !lotusBalanceProgress(initial, grid).solved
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
    validLotusBalanceView(
      history,
      elapsed === 0 ? previous.history : previous,
    ) &&
    date - Date.parse(history.day) === 86400000
  );
}

export const lotusBalancePuzzle = {
  slug: 'lotus-balance',
  submitPath: '/solve',
  result: 'lotus_balance_result',
  request(day, grid) {
    grid = dailyPuzzleSnapshot(grid);
    if (!validGrid(grid)) return null;
    return Object.freeze({
      request_id: `lotus-balance:${day}:${grid.flat().join('')}`,
      expected_day: day,
      grid,
    });
  },
  validate: validLotusBalanceView,
  validateSubmission: validLotusBalanceView,
};
