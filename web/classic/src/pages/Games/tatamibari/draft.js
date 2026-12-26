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

import { SIZES, crossConflicts, layout, validPuzzle } from './engine';
import { PUZZLE_STORAGE_LIMIT, REPLAY_TTL_MS } from '../common/gameStorage';

export function draftSession(value) {
  return Number.isSafeInteger(value?.session_id) && value.session_id > 0
    ? value.session_id
    : null;
}

// Only restore edits for this exact server board, including clue positions.
export function initialDraft(puzzle, saved) {
  return draftSession(saved) === puzzle.session_id &&
    saved.board === JSON.stringify(puzzle.clues) &&
    layout(puzzle.size, saved.rects)
    ? saved.rects
    : [];
}

export function readTatamibariRecord(host, key, userId, now = Date.now()) {
  let raw;
  try {
    raw = host.localStorage.getItem(key);
    if (raw === null) return { raw, value: null };
    // Bound input before parsing even when a different tab wrote the data.
    if (raw.length > PUZZLE_STORAGE_LIMIT) return { raw: false, invalid: true };
    const value = JSON.parse(raw);
    if (
      !Number.isSafeInteger(value?.savedAt) ||
      value.savedAt <= 0 ||
      value.savedAt > now ||
      JSON.stringify(value) !== raw
    )
      return { raw, invalid: true };

    if (key === `tatamibari:v1:${userId}`) {
      const clues = JSON.parse(value.board);
      const size = clues?.length;
      if (
        draftSession(value) &&
        Object.keys(value).length === 4 &&
        JSON.stringify(clues) === value.board &&
        validPuzzle({ clues, size, level: SIZES.indexOf(size) + 1 }) &&
        layout(size, value.rects)
      )
        return { raw, value };
    } else {
      const { payload } = value;
      const id = draftSession(payload);
      const size = Number.isInteger(payload?.level) && SIZES[payload.level - 1];
      const owners = size && layout(size, payload.rects);
      if (
        id &&
        key === `game-replay:v1:${userId}:tatamibari:${id}` &&
        Object.keys(value).length === 8 &&
        value.version === 1 &&
        value.game === 'tatamibari' &&
        value.userId === userId &&
        value.sessionId === id &&
        Number.isSafeInteger(value.startedAt) &&
        value.startedAt > 0 &&
        value.startedAt <= value.savedAt &&
        value.expiresAt === value.startedAt + REPLAY_TTL_MS &&
        value.expiresAt > now &&
        Object.keys(payload).length === 3 &&
        owners &&
        !owners.includes(-1) &&
        crossConflicts(size, owners).length === 0
      )
        return { raw, value };
    }
  } catch {
    // Undefined means the read itself failed. Never overwrite an unseen key.
  }
  return { raw, invalid: true };
}

export function editDraft(state, action) {
  const { rects, past, future } = state;
  if (action.type === 'undo') {
    if (!past.length) return state;
    return {
      rects: past.at(-1),
      past: past.slice(0, -1),
      future: [...future, rects],
    };
  }
  if (action.type === 'redo') {
    if (!future.length) return state;
    return {
      rects: future.at(-1),
      past: [...past, rects],
      future: future.slice(0, -1),
    };
  }
  let next;
  if (action.type === 'reset') next = [];
  else if (action.type === 'remove')
    next = rects.filter((_, i) => i !== action.index);
  else if (action.type === 'draw') {
    next = rects.slice();
    next[action.index < 0 ? next.length : action.index] = action.box;
  } else return state;
  return { rects: next, past: [...past.slice(-199), rects], future: [] };
}
