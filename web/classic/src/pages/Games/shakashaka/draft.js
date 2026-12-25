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

import { PUZZLE_STORAGE_LIMIT, REPLAY_TTL_MS } from '../common/gameStorage';
import { SIZES, validPuzzle, verify } from './engine';

export { SIZES };

export function draftSession(value) {
  return Number.isSafeInteger(value?.session_id) && value.session_id > 0
    ? value.session_id
    : null;
}

export function emptyMarks(puzzle) {
  return Array.from({ length: puzzle.size }, (_, row) =>
    Array.from({ length: puzzle.size }, (_, col) =>
      puzzle.walls[row * puzzle.size + col] === -2 ? 0 : -1,
    ),
  );
}

export function validMarks(puzzle, marks) {
  return (
    Array.isArray(marks) &&
    marks.length === puzzle.size &&
    Array.from(marks).every(
      (row, r) =>
        Array.isArray(row) &&
        row.length === puzzle.size &&
        Array.from(row).every((value, c) => {
          const wall = puzzle.walls[r * puzzle.size + c] !== -2;
          return (
            Number.isInteger(value) &&
            !Object.is(value, -0) &&
            (wall ? value === -1 : value >= 0 && value <= 4)
          );
        }),
    )
  );
}

export function initialDraft(puzzle, saved) {
  if (
    !draftSession(saved) ||
    draftSession(saved) !== puzzle.session_id ||
    saved.board !== puzzle.walls.join(',') ||
    !validMarks(puzzle, saved.marks)
  )
    return emptyMarks(puzzle);
  return saved.marks.map((row) => row.slice());
}

export function readShakashakaRecord(host, key, userId, now = Date.now()) {
  let raw;
  try {
    raw = host.localStorage.getItem(key);
    if (raw === null) return { raw, value: null };
    if (raw.length > PUZZLE_STORAGE_LIMIT) return { raw: false, invalid: true };
    const value = JSON.parse(raw);
    const validTime =
      Number.isSafeInteger(value?.savedAt) &&
      value.savedAt > 0 &&
      value.savedAt <= now;
    if (key === `shakashaka:v1:${userId}`) {
      const size = value?.size;
      const walls =
        typeof value?.board === 'string'
          ? value.board.split(',').map(Number)
          : [];
      const board = { level: SIZES.indexOf(size) + 1, size, walls };
      if (
        draftSession(value) &&
        validPuzzle(board) &&
        walls.join(',') === value.board &&
        validMarks(board, value.marks) &&
        (value.savedAt === undefined || validTime)
      )
        return { raw, value };
    } else {
      const payload = value?.payload;
      const id = draftSession(payload);
      if (
        id &&
        key === `game-replay:v1:${userId}:shakashaka:${id}` &&
        Object.keys(value).length === 8 &&
        value.version === 1 &&
        value.game === 'shakashaka' &&
        value.userId === userId &&
        value.sessionId === id &&
        validTime &&
        Number.isSafeInteger(value.startedAt) &&
        value.startedAt > 0 &&
        value.startedAt <= value.savedAt &&
        value.expiresAt === value.startedAt + REPLAY_TTL_MS &&
        value.expiresAt > now &&
        Object.keys(payload).length === 5 &&
        validPuzzle(payload) &&
        validMarks(payload, payload.marks) &&
        verify(payload, payload.marks)
      )
        return { raw, value };
    }
  } catch {
    // Storage unavailable or malformed. Never erase a key we could not read.
  }
  return { raw, invalid: true };
}

export function editDraft(state, action) {
  const { marks, history, future = [] } = state;
  if (action.type === 'undo') {
    if (!history.length) return state;
    return {
      marks: history.at(-1),
      history: history.slice(0, -1),
      future: [...future, marks],
    };
  }
  if (action.type === 'redo') {
    if (!future.length) return state;
    return {
      marks: future.at(-1),
      history: [...history, marks],
      future: future.slice(0, -1),
    };
  }
  let next;
  if (action.type === 'reset') {
    if (!marks.some((row) => row.some((value) => value > 0))) return state;
    next = emptyMarks(action.puzzle);
  } else {
    const { row, col, value } = action;
    const old = marks[row]?.[col];
    if (old === undefined || old < 0) return state;
    const mark = value === undefined ? (old + 1) % 5 : value;
    if (
      mark === old ||
      !Number.isInteger(mark) ||
      Object.is(mark, -0) ||
      mark < 0 ||
      mark > 4
    )
      return state;
    next = marks.slice();
    next[row] = marks[row].slice();
    next[row][col] = mark;
  }
  return { marks: next, history: [...history.slice(-199), marks], future: [] };
}
