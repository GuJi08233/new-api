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

import { validDraftGrid } from './engine';

export function initialDraft(puzzle, saved) {
  const restored = validDraftGrid(puzzle, saved?.grid);
  const grid = restored ? saved.grid.slice() : puzzle.givens.slice();
  const notes = grid.map((value, i) => {
    const mask = restored && Array.isArray(saved.notes) ? saved.notes[i] : 0;
    return !value &&
      Number.isInteger(mask) &&
      mask > 0 &&
      mask < 1 << puzzle.size
      ? mask
      : 0;
  });
  const selected =
    restored &&
    Number.isInteger(saved.selected) &&
    saved.selected >= 0 &&
    saved.selected < puzzle.size * puzzle.size &&
    !puzzle.givens[saved.selected]
      ? saved.selected
      : puzzle.givens.findIndex((value) => !value);
  return { grid, notes, selected: selected < 0 ? 0 : selected };
}

// An in-flight resume or an older tab may only change the exact snapshot
// it opened. A removed snapshot is significant, too (another tab settled).
export function draftSession(draft) {
  return Number.isSafeInteger(draft?.session_id) && draft.session_id > 0
    ? draft.session_id
    : null;
}

export function canSaveDraft(sessionId, previous, current) {
  const id = draftSession(current);
  if (id && id > sessionId) return false;
  if (draftSession(previous) === sessionId || id === sessionId)
    return JSON.stringify(current) === JSON.stringify(previous);
  return true;
}
