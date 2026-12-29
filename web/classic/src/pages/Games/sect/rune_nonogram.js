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
  'rowClues',
  'colClues',
  'done',
  'solves',
  'full',
  'reward',
  'history',
]);

export function runeNonogramRuns(line) {
  const runs = [];
  let length = 0;
  for (const cell of line) {
    if (cell === 1) length++;
    else if (length) {
      runs.push(length);
      length = 0;
    }
  }
  if (length) runs.push(length);
  return runs.length ? runs : [0];
}

function matches(line, clue) {
  const runs = runeNonogramRuns(line);
  return runs.length === clue.length && runs.every((n, i) => n === clue[i]);
}

export function runeNonogramProgress(view, grid) {
  const rows = grid.map((row, r) => matches(row, view.rowClues[r]));
  const cols = view.colClues.map((clue, c) =>
    matches(
      grid.map((row) => row[c]),
      clue,
    ),
  );
  const count = [...rows, ...cols].filter(Boolean).length;
  return { rows, cols, count, solved: count === 8 };
}

function four(values, valid) {
  return (
    Array.isArray(values) &&
    values.length === 4 &&
    indices.every((i) => valid(values[i]))
  );
}

const validGrid = (grid) =>
  four(grid, (row) => four(row, (cell) => Object.is(cell, 0) || cell === 1));

// 每行最多四种排法。只确认有可行解，不保留或显示答案。
function validClues(rows, cols) {
  const valid = (line) =>
    Array.isArray(line) &&
    (line.length === 1 || line.length === 2) &&
    Number.isInteger(line[0]) &&
    line[0] > 0 &&
    line[0] < 4 &&
    (line.length === 1 ||
      (Number.isInteger(line[1]) && line[1] > 0 && line[0] + line[1] <= 3));
  if (!four(rows, valid) || !four(cols, valid)) return false;
  const sum = (lines) => lines.flat().reduce((a, b) => a + b, 0);
  const lit = sum(rows);
  if (lit < 6 || lit > 10 || lit !== sum(cols)) return false;
  const lines = Array.from({ length: 14 }, (_, i) =>
    indices.map((j) => ((i + 1) >> j) & 1),
  );
  const choices = rows.map((clue) =>
    lines.filter((line) => matches(line, clue)),
  );
  const grid = [];
  const possible = (r) => {
    if (r === 4)
      return cols.every((clue, c) =>
        matches(
          grid.map((row) => row[c]),
          clue,
        ),
      );
    return choices[r].some((line) => {
      grid[r] = line;
      return possible(r + 1);
    });
  };
  return possible(0);
}

export function validRuneNonogramView(view, previous, grid) {
  view = dailyPuzzleSnapshot(view);
  if (previous != null) {
    previous = dailyPuzzleSnapshot(previous);
    if (!validRuneNonogramView(previous)) return false;
  }
  if (grid !== undefined) grid = dailyPuzzleSnapshot(grid);
  if (
    !isPuzzleRecord(view) ||
    typeof view.day !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(view.day) ||
    Object.keys(view).some((key) => !fields.has(key))
  )
    return false;
  const { day, rowClues, colClues, solves, done, full, history, reward } = view;
  const date = Date.parse(day);
  if (
    !Number.isFinite(date) ||
    new Date(date).toISOString().slice(0, 10) !== day ||
    !validClues(rowClues, colClues) ||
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
      rowClues.join('|') !== previous.rowClues.join('|') ||
      colClues.join('|') !== previous.colClues.join('|') ||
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
      !runeNonogramProgress(view, grid).solved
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
    validRuneNonogramView(
      history,
      elapsed === 0 ? previous.history : previous,
    ) &&
    date - Date.parse(history.day) === 86400000
  );
}

export const runeNonogramPuzzle = {
  slug: 'rune-nonogram',
  submitPath: '/solve',
  result: 'rune_nonogram_result',
  request(day, grid) {
    grid = dailyPuzzleSnapshot(grid);
    if (!validGrid(grid)) return null;
    return {
      request_id: `rune-nonogram:${day}:${grid.flat().join('')}`,
      expected_day: day,
      grid,
    };
  },
  validate: validRuneNonogramView,
  validateSubmission: validRuneNonogramView,
};
