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

const indices = [0, 1, 2, 3];
const fields = new Set([
  'day',
  'clues',
  'solves',
  'done',
  'full',
  'conflicts',
  'retryable',
  'reward',
  'history',
]);

function four(values, valid) {
  return (
    Array.isArray(values) &&
    values.length === 4 &&
    indices.every((i) => valid(values[i], i))
  );
}

function validGrid(grid, clues) {
  return four(grid, (row, r) =>
    four(
      row,
      (n, c) =>
        Number.isInteger(n) &&
        !Object.is(n, -0) &&
        n >= (clues ? 1 : 0) &&
        n <= 4 &&
        (!clues?.[r][c] || n === clues[r][c]),
    ),
  );
}

// 冲突按行、列、宫独立统计，只标记真正重复的格子。空格不参与比较。
export function fourPalaceConflicts(grid) {
  const conflicts = { rows: [], columns: [], boxes: [] };
  const cells = new Set();
  const values = grid.flat();
  for (const i of indices) {
    const units = {
      rows: indices.map((j) => i * 4 + j),
      columns: indices.map((j) => j * 4 + i),
      boxes: indices.map(
        (j) => (i >> 1) * 8 + (i % 2) * 2 + (j >> 1) * 4 + (j % 2),
      ),
    };
    for (const [name, positions] of Object.entries(units)) {
      const seen = new Map();
      conflicts[name][i] = false;
      for (const pos of positions) {
        const n = values[pos];
        if (!n) continue;
        if (seen.has(n)) {
          conflicts[name][i] = true;
          cells.add(seen.get(n));
          cells.add(pos);
        }
        seen.set(n, pos);
      }
    }
  }
  return { cells, conflicts };
}

export function validFourPalaceView(view, previous, grid) {
  if (
    typeof view?.day !== 'string' ||
    Object.keys(view).some((k) => !fields.has(k))
  )
    return false;
  const {
    day,
    clues,
    solves,
    done,
    full,
    reward,
    conflicts,
    retryable,
    history,
  } = view;
  const date = Date.parse(day);
  if (
    !Number.isFinite(date) ||
    new Date(date).toISOString().slice(0, 10) !== day ||
    !validGrid(clues) ||
    !Number.isSafeInteger(solves) ||
    solves < 0 ||
    typeof done !== 'boolean' ||
    (full !== undefined && typeof full !== 'boolean')
  )
    return false;
  const count = clues.flat().filter(Boolean).length;
  if (count < 6 || count > 8 || fourPalaceConflicts(clues).cells.size)
    return false;

  const elapsed = previous
    ? (date - Date.parse(previous.day)) / 86400000
    : null;
  if (elapsed === 0) {
    if (
      clues.join() !== previous.clues.join() ||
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
    if (elapsed !== 0 || full || previous.done || !validGrid(grid, clues))
      return false;
    const check = fourPalaceConflicts(grid);
    if (done !== (check.cells.size === 0)) return false;
    if (
      !done &&
      (retryable !== true ||
        !conflicts ||
        Object.keys(conflicts).length !== 3 ||
        !Object.keys(check.conflicts).every((key) =>
          four(conflicts[key], (v, i) => v === check.conflicts[key][i]),
        ))
    )
      return false;
  }
  if (
    (grid === undefined || done) &&
    (conflicts !== undefined || retryable !== undefined)
  )
    return false;
  if (done) {
    return (
      !full &&
      solves > 0 &&
      history === undefined &&
      reward?.exp === 10 &&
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
    history?.done === true &&
    history.solves === solves &&
    validFourPalaceView(history, elapsed === 0 ? previous.history : previous) &&
    date - Date.parse(history.day) === 86400000
  );
}

export const fourPalacePuzzle = {
  slug: 'four-palace',
  submitPath: '/solve',
  result: 'four_palace_result',
  request(day, grid) {
    return {
      request_id: `palace:${day}:${grid.flat().join('')}`,
      expected_day: day,
      grid,
    };
  },
  validate: validFourPalaceView,
  validateSubmission: validFourPalaceView,
};
