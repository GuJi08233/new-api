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

import { readGameStorage } from '../common/gameStorage';
import { emptyLinks, validLinks, singleLoop, validPuzzle } from './engine';

// Match the account read by the API interceptor. useSyncExternalStore needs
// a stable snapshot even if another tab writes an invalid object as the ID.
export function storedUserId(storage) {
  const id = readGameStorage('user', Infinity, storage).value?.id;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function publicBoard({ level, size, clues }) {
  return { level, size, clues };
}

function validRecord(data, fields) {
  return (
    Number.isSafeInteger(data?.session_id) &&
    data.session_id > 0 &&
    Object.keys(data).length === fields
  );
}

export function validReplay(data) {
  return validRecord(data, 4) && singleLoop(data.size, data);
}

export function parseDraft(data) {
  if (!validRecord(data, 2)) return null;
  const { marks } = data;
  const board = marks?.board;
  if (
    !validPuzzle(board) ||
    Object.keys(board).length !== 3 ||
    Object.keys(marks).length !== 3 ||
    !validLinks(board.size, marks, 2)
  )
    return null;
  // A locked edge cannot carry either a line or a pencil mark.
  for (const { row: r, col: c } of board.clues) {
    if (
      marks.hLinks[r][c] ||
      marks.hLinks[r][c - 1] ||
      marks.vLinks[r]?.[c] ||
      marks.vLinks[r - 1]?.[c]
    )
      return null;
  }
  return data;
}

export function restoreMarks(puzzle, saved) {
  if (
    !parseDraft({ session_id: puzzle.session_id, marks: saved }) ||
    JSON.stringify(publicBoard(saved.board)) !==
      JSON.stringify(publicBoard(puzzle))
  )
    return emptyLinks(puzzle.size);
  return { hLinks: saved.hLinks, vLinks: saved.vLinks };
}

// Exclusions are private pencil marks. Only binary links go on the wire.
export function answerLinks({ hLinks, vLinks }) {
  const binary = (row) => row.map((v) => (v === 1 ? 1 : 0));
  return { hLinks: hLinks.map(binary), vLinks: vLinks.map(binary) };
}

export function editDraft(state, action) {
  const { marks, history, future } = state;
  if (action.type === 'undo')
    return history.length
      ? {
          marks: history.at(-1),
          history: history.slice(0, -1),
          future: [...future, marks],
        }
      : state;
  if (action.type === 'redo')
    return future.length
      ? {
          marks: future.at(-1),
          history: [...history, marks],
          future: future.slice(0, -1),
        }
      : state;
  const n = marks.hLinks.length;
  let next;
  if (action.type === 'reset') next = emptyLinks(n);
  else {
    const { a, b, mode } = action;
    const i = Math.min(a, b),
      r = Math.floor(i / n),
      c = i % n;
    const key = Math.abs(a - b) === 1 ? 'hLinks' : 'vLinks';
    const rows = marks[key].slice();
    rows[r] = rows[r].slice();
    rows[r][c] = rows[r][c] === mode ? 0 : mode;
    next = { ...marks, [key]: rows };
  }
  // A continuous stroke is one undo unit. Unchanged rows are shared.
  const continued = action.stroke && state.stroke === action.stroke;
  return {
    marks: next,
    history: continued ? history : [...history.slice(-199), marks],
    future: [],
    stroke: action.stroke,
  };
}
