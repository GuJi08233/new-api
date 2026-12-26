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

import { emptyAnswer, validAnswer } from './engine';

function validRecord(value, fields) {
  return (
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === fields
  );
}

export function validReplay(value) {
  return validRecord(value, 4) && validAnswer(value.black?.length, value);
}

// A fixed-width fingerprint ties each draft to the public arrows, even
// when a database replacement reuses a numeric session ID.
export function boardKey({ clues }) {
  return clues
    .map(({ row, col, dir, count }) => [row, col, dir, count].join(''))
    .join('');
}

export function parseDraft(value) {
  if (!validRecord(value, 2)) return null;
  const { marks } = value;
  const n = marks?.black?.length;
  if (
    !validAnswer(n, marks) ||
    Object.keys(marks).length !== 4 ||
    typeof marks.board !== 'string' ||
    marks.board.length > 4 * n * n ||
    !/^(?:[0-9]{2}[NESW][0-5])+$/.test(marks.board)
  )
    return null;
  return { session_id: value.session_id, marks };
}

export function restoreMarks(puzzle, saved) {
  const n = puzzle.size;
  if (!validAnswer(n, saved) || saved.board !== boardKey(puzzle))
    return emptyAnswer(n);
  const { black, h, v } = saved;
  for (const { row: r, col: c } of puzzle.clues) {
    if (black[r][c] || h[r][c - 1] || h[r][c] || v[r - 1]?.[c] || v[r]?.[c])
      return emptyAnswer(n);
  }
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (black[r][c] && (h[r][c - 1] || h[r][c] || v[r - 1]?.[c] || v[r]?.[c]))
        return emptyAnswer(n);
    }
  return { black, h, v };
}

// A drag paints or removes edges according to its first segment. A new
// stroke clears redo, and every stroke gets just one history entry.
export function editDraft(state, action) {
  const { marks, history, future } = state;
  const { type, stroke } = action;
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
  const n = marks.black.length;
  const same = stroke && stroke === state.stroke;
  let next, value;
  if (type === 'reset') next = emptyAnswer(n);
  else if (type === 'black') {
    const { row, col } = action;
    const black = marks.black.slice();
    black[row] = black[row].slice();
    black[row][col] ^= 1;
    next = { ...marks, black };
  } else {
    const { segments } = action;
    const [axis, r, c] = segments[0];
    value = same ? state.value : 1 - marks[axis][r][c];
    if (segments.every(([key, y, x]) => marks[key][y][x] === value))
      return state;
    next = { black: marks.black, h: marks.h.slice(), v: marks.v.slice() };
    for (const [key, y, x] of segments) {
      if (next[key][y] === marks[key][y]) next[key][y] = marks[key][y].slice();
      next[key][y][x] = value;
    }
  }
  return {
    marks: next,
    stroke,
    value,
    history: same ? history : [...history.slice(-199), marks],
    future: [],
  };
}
