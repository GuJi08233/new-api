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

// 今日和昨日各至多 15 笼。最深到 history.cages[i].cells，含数组 length 共至多 197 个字段。
const runeSumSnapshot = (source) =>
  dailyPuzzleSnapshot(source, { maxDepth: 4, maxKeys: 16, maxFields: 197 });

const fields = new Set([
  'day',
  'cages',
  'done',
  'solves',
  'full',
  'reward',
  'history',
]);

// 题面按行优先排列，笼的首格放角标。三格以内，正交边数为格数减一即连通。
export function runeSumLayout(cages) {
  if (!Array.isArray(cages) || cages.length < 6 || cages.length >= 16)
    return null;
  const layout = Array(16).fill(null);
  let anchor = -1;
  for (const cage of cages) {
    if (!isPuzzleRecord(cage) || Object.keys(cage).length !== 3) return null;
    const { op, cells, target } = cage;
    if (!Array.isArray(cells) || !Number.isInteger(target) || target < 1)
      return null;
    const size = cells.length;
    const validOp =
      (op === '=' && size === 1 && target <= 4) ||
      (op === '-' && size === 2 && target <= 3) ||
      (op === '+' &&
        (size === 2 || size === 3) &&
        target >= size &&
        target <= size * 4);
    if (!validOp) return null;

    if (!Number.isInteger(cells[0]) || cells[0] <= anchor) return null;
    anchor = cells[0];
    let prev = -1;
    let edges = 0;
    for (const i of cells) {
      if (
        !Number.isInteger(i) ||
        Object.is(i, -0) ||
        i <= prev ||
        i >= 16 ||
        layout[i]
      )
        return null;
      if (i % 4 && layout[i - 1] === cage) edges++;
      if (i >= 4 && layout[i - 4] === cage) edges++;
      layout[i] = cage;
      prev = i;
    }
    if (edges !== size - 1) return null;
  }
  return layout.includes(null) ? null : layout;
}

function cageResult({ op, cells }, grid) {
  const first = cells[0];
  let total = grid[first >> 2][first % 4];
  if (!total) return null;
  for (let j = 1; j < cells.length; j++) {
    const i = cells[j];
    const value = grid[i >> 2][i % 4];
    if (!value) return null;
    total = op === '-' ? Math.abs(total - value) : total + value;
  }
  return total;
}

// 空格用 0 表示。行列重复和算笼不符分别标记，只有完整无冲突的盘面可以送出。
export function runeSumProgress(cages, grid) {
  if (!Array.isArray(grid) || grid.length !== 4) return null;
  let repeats = 0;
  let wrong = 0;
  let filled = 0;
  for (let r = 0; r < 4; r++) {
    const row = grid[r];
    if (!Array.isArray(row) || row.length !== 4) return null;
    for (let c = 0; c < 4; c++) {
      const n = row[c];
      if (Object.is(n, 0)) continue;
      if (!Number.isInteger(n) || n < 1 || n > 4) return null;
      filled++;
      const bit = 1 << (r * 4 + c);
      for (let i = 0; i < r; i++) {
        if (grid[i][c] === n) repeats |= bit | (1 << (i * 4 + c));
      }
      for (let i = 0; i < c; i++) {
        if (row[i] === n) repeats |= bit | (1 << (r * 4 + i));
      }
    }
  }
  let matched = 0;
  for (const cage of cages) {
    const result = cageResult(cage, grid);
    if (result === null) continue;
    if (result === cage.target) matched++;
    else for (const i of cage.cells) wrong |= 1 << i;
  }
  return {
    filled,
    matched,
    repeats,
    wrong,
    solved: !repeats && filled === 16 && matched === cages.length,
  };
}

// 读盘时只确认存在合法解。按行列剪枝，笼填完就核算，不保留搜索结果。
function solvable(layout) {
  const grid = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  const rows = [0, 0, 0, 0];
  const cols = [0, 0, 0, 0];
  function search(i) {
    if (i === 16) return true;
    const r = i >> 2,
      c = i % 4;
    const cage = layout[i];
    for (let n = 1; n <= 4; n++) {
      const bit = 1 << n;
      if ((rows[r] | cols[c]) & bit) continue;
      grid[r][c] = n;
      if (i === cage.cells.at(-1) && cageResult(cage, grid) !== cage.target)
        continue;
      rows[r] |= bit;
      cols[c] |= bit;
      if (search(i + 1)) return true;
      rows[r] ^= bit;
      cols[c] ^= bit;
    }
    return false;
  }
  return search(0);
}

export function validRuneSumView(view, previous, grid) {
  view = runeSumSnapshot(view);
  if (previous != null) {
    previous = runeSumSnapshot(previous);
    if (!validRuneSumView(previous)) return false;
  }
  if (grid !== undefined) grid = dailyPuzzleSnapshot(grid);
  if (
    !isPuzzleRecord(view) ||
    typeof view.day !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(view.day) ||
    Object.keys(view).some((key) => !fields.has(key))
  )
    return false;
  const { day, cages, solves, done, full, history, reward } = view;
  const date = Date.parse(day);
  const layout = runeSumLayout(cages);
  if (
    !Number.isFinite(date) ||
    new Date(date).toISOString().slice(0, 10) !== day ||
    !layout ||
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
      cages.length !== previous.cages.length ||
      cages.some(({ op, cells, target }, i) => {
        const prev = previous.cages[i];
        return (
          op !== prev.op ||
          target !== prev.target ||
          cells.join() !== prev.cells.join()
        );
      }) ||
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
      !runeSumProgress(cages, grid)?.solved
    )
      return false;
  } else if (!solvable(layout)) return false;

  if (done) {
    if (
      full ||
      !solves ||
      history !== undefined ||
      !isPuzzleRecord(reward) ||
      reward.exp !== 10 ||
      Object.keys(reward).length !== 1
    )
      return false;
  } else {
    if (reward !== undefined) return false;
    if (history === undefined) {
      if (
        previous &&
        elapsed !== 0 &&
        solves - previous.solves > elapsed - 1 - Number(previous.done)
      )
        return false;
    } else if (
      !isPuzzleRecord(history) ||
      history.done !== true ||
      history.solves !== solves ||
      typeof history.day !== 'string' ||
      date - Date.parse(history.day) !== 86400000 ||
      !validRuneSumView(history, elapsed === 0 ? previous.history : previous)
    )
      return false;
  }
  return true;
}

export const runeSumPuzzle = {
  slug: 'rune-sum',
  submitPath: '/solve',
  result: 'rune_sum_result',
  snapshot: runeSumSnapshot,
  request(day, grid) {
    const snapshot = dailyPuzzleSnapshot(grid);
    if (
      !Array.isArray(snapshot) ||
      snapshot.length !== 4 ||
      snapshot.some(
        (row) =>
          !Array.isArray(row) ||
          row.length !== 4 ||
          row.some((n) => !Number.isInteger(n) || n < 1 || n > 4),
      )
    )
      return null;
    return Object.freeze({
      request_id: `rune-sum:${day}:${snapshot.flat().join('')}`,
      expected_day: day,
      grid: snapshot,
    });
  },
  validate: validRuneSumView,
  validateSubmission: validRuneSumView,
};
