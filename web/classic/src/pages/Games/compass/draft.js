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

import { emptyGrid, validMarks, validPuzzle } from './engine';

export function publicBoard({ level, size, compasses }) {
  return { level, size, compasses };
}

export function openSession(draft, session) {
  if (draft.refresh()) return null;
  return { data: session, marks: draft.open(session.session_id) };
}

export function parseDraft(value) {
  const marks = value?.marks;
  const board = marks?.board;
  if (
    !Number.isSafeInteger(value?.session_id) ||
    value.session_id <= 0 ||
    Object.keys(value).length !== 2 ||
    !validPuzzle(board) ||
    Object.keys(board).length !== 3 ||
    Object.keys(marks).length !== 2 ||
    !validMarks(board, marks.grid)
  )
    return null;
  return value;
}

// A reused session ID cannot restore paint from a different clue layout.
export function restoreMarks(puzzle, saved) {
  return parseDraft({ session_id: puzzle.session_id, marks: saved }) &&
    JSON.stringify(saved.board) === JSON.stringify(publicBoard(puzzle))
    ? saved.grid
    : emptyGrid(puzzle);
}

export function editDraft(state, action) {
  const { marks, history, future } = state;
  const { type, puzzle, stroke, points, tool } = action;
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
  const next = type === 'reset' ? emptyGrid(puzzle) : marks.slice();
  let changed = type === 'reset';
  if (!changed) {
    for (const { row, col } of points) {
      if (
        next[row][col] === tool ||
        puzzle.compasses.some((a) => a.row === row && a.col === col)
      )
        continue;
      if (next[row] === marks[row]) next[row] = marks[row].slice();
      next[row][col] = tool;
      changed = true;
    }
  }
  if (!changed) return state;
  return {
    marks: next,
    stroke,
    history:
      stroke && stroke === state.stroke
        ? history
        : [...history.slice(-199), marks],
    future: [],
  };
}
