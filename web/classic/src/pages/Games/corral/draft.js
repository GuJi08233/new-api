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

import { emptyEdges, validEdges, validPuzzle } from './engine';

export function publicBoard({ level, size, clues }) {
  return { level, size, clues };
}

// A different tab can queue an answer while /state or /start is in flight.
// Read the queue before taking ownership, even if no storage event arrived.
export function openSession(draft, session) {
  if (draft.refresh()) return null;
  return { data: session, marks: draft.open(session.session_id) };
}

export function parseDraft(value) {
  if (
    !Number.isSafeInteger(value?.session_id) ||
    value.session_id <= 0 ||
    Object.keys(value).length !== 2
  )
    return null;
  const { marks } = value;
  const board = marks?.board;
  if (
    !validPuzzle(board) ||
    Object.keys(board).length !== 3 ||
    Object.keys(marks).length !== 3 ||
    !validEdges(board.size, marks, 2)
  )
    return null;
  return value;
}

// The server can reuse a session ID after a database switch.
export function restoreMarks(puzzle, saved) {
  if (
    !parseDraft({ session_id: puzzle.session_id, marks: saved }) ||
    JSON.stringify(publicBoard(saved.board)) !==
      JSON.stringify(publicBoard(puzzle))
  )
    return emptyEdges(puzzle.size);
  return { hEdges: saved.hEdges, vEdges: saved.vEdges };
}

export function linesOnly(marks) {
  const lines = (rows) => rows.map((row) => row.map((x) => Number(x === 1)));
  return { hEdges: lines(marks.hEdges), vEdges: lines(marks.vEdges) };
}

// Doubled vertex coordinates put each edge exactly halfway between its endpoints.
// A horizontal edge has odd x, a vertical one has odd y.
export function edgeValue(marks, { x, y }) {
  return marks[y % 2 ? 'vEdges' : 'hEdges'][y >> 1][x >> 1];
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

  if (type === 'reset')
    return {
      marks: emptyEdges(marks.vEdges.length),
      history: [...history.slice(-199), marks],
      future: [],
    };
  const { points, stroke, tool } = action;
  const value = tool ?? (edgeValue(marks, points[0]) + 1) % 3;
  if (points.every((point) => edgeValue(marks, point) === value)) return state;
  const next = { hEdges: marks.hEdges.slice(), vEdges: marks.vEdges.slice() };
  for (const { x, y } of points) {
    const axis = y % 2 ? 'vEdges' : 'hEdges';
    const row = y >> 1;
    if (next[axis][row] === marks[axis][row])
      next[axis][row] = marks[axis][row].slice();
    next[axis][row][x >> 1] = value;
  }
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
