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

import { validEdges, validPuzzle } from './engine';

function validRecord(value, fields) {
  return (
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === fields
  );
}

export function validReplay(payload) {
  if (
    !validRecord(payload, 3) ||
    !validEdges(payload.size, payload.stitches) ||
    !payload.stitches.length
  )
    return false;
  const used = new Set();
  for (const [r, c, y, x] of payload.stitches) {
    used.add(r * payload.size + c).add(y * payload.size + x);
  }
  return used.size === 2 * payload.stitches.length;
}

// Bind local notes to all public clues, including after a session ID is reused.
export function publicBoard({ level, size, regions, rowCounts, colCounts }) {
  return { level, size, regions, rowCounts, colCounts };
}

export function parseDraft(value) {
  if (!validRecord(value, 2)) return null;
  const { marks } = value;
  const board = marks?.board;
  if (
    !validPuzzle(board) ||
    Object.keys(board).length !== 5 ||
    Object.keys(marks).length !== 3
  )
    return null;
  const { size: n, regions } = board;
  const { stitches, dots } = marks;
  if (!validEdges(n, stitches) || !Array.isArray(dots) || dots.length > n * n)
    return null;
  const excluded = new Set();
  for (const i of dots) {
    if (
      !Number.isSafeInteger(i) ||
      Object.is(i, -0) ||
      i < 0 ||
      i >= n * n ||
      excluded.has(i)
    )
      return null;
    excluded.add(i);
  }
  for (const [r, c, y, x] of stitches) {
    if (
      regions[r][c] === regions[y][x] ||
      excluded.has(r * n + c) ||
      excluded.has(y * n + x)
    )
      return null;
  }
  return value;
}

export function restoreMarks(puzzle, saved) {
  if (
    !parseDraft({ session_id: puzzle.session_id, marks: saved }) ||
    JSON.stringify(publicBoard(saved.board)) !==
      JSON.stringify(publicBoard(puzzle))
  )
    return { stitches: [], dots: [] };
  return { stitches: saved.stitches, dots: saved.dots };
}

export function editDraft(state, action) {
  const { marks, history, future } = state;
  const { type } = action;
  if (type === 'undo')
    return history.length
      ? {
          marks: history.at(-1),
          history: history.slice(0, -1),
          future: [...future, marks],
        }
      : state;
  if (type === 'redo')
    return future.length
      ? {
          marks: future.at(-1),
          history: [...history, marks],
          future: future.slice(0, -1),
        }
      : state;
  const { stitches, dots } = marks;
  let next;
  if (type === 'reset') next = { stitches: [], dots: [] };
  else if (type === 'dot') {
    const { i } = action;
    next = {
      stitches,
      dots: dots.includes(i) ? dots.filter((v) => v !== i) : [...dots, i],
    };
  } else {
    const { a, b, n } = action;
    const index = stitches.findIndex(([r, c, y, x]) => {
      const i = r * n + c,
        j = y * n + x;
      return (i === a && j === b) || (i === b && j === a);
    });
    const edge = [Math.floor(a / n), a % n, Math.floor(b / n), b % n];
    next = {
      stitches:
        index < 0
          ? [...stitches, edge]
          : stitches.filter((_, i) => i !== index),
      dots: dots.filter((i) => i !== a && i !== b),
    };
  }
  return { marks: next, history: [...history.slice(-199), marks], future: [] };
}
