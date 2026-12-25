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

import { SIZES, emptyEdges, validEdges } from './engine';
import { REPLAY_TTL_MS } from '../common/gameStorage';

export function draftSession(draft) {
  return Number.isSafeInteger(draft?.session_id) && draft.session_id > 0
    ? draft.session_id
    : null;
}

// Storage is untrusted. Only marks bound to this server board may be restored.
export function initialDraft(puzzle, saved) {
  if (
    draftSession(saved) !== puzzle.session_id ||
    saved.board !== puzzle.pearls.flat().join('') ||
    !validEdges(puzzle.size, saved.marks, 2)
  )
    return emptyEdges(puzzle.size);
  return { h_edges: saved.marks.h_edges, v_edges: saved.marks.v_edges };
}

// Even the 10×10 draft and replay envelopes are under 1 KiB. Bound the
// input before parsing and never forward properties supplied by storage.
export function readMasyuRecord(host, key, userId, now = Date.now()) {
  let raw;
  try {
    raw = host.localStorage.getItem(key);
    if (raw === null) return { raw, value: null };
    if (raw.length > 4096) return { raw: false, invalid: true };
    const value = JSON.parse(raw);
    const validTime =
      Number.isSafeInteger(value?.savedAt) &&
      value.savedAt > 0 &&
      value.savedAt <= now;
    if (key === `masyu:v1:${userId}`) {
      const n = value?.marks?.h_edges?.length;
      if (
        draftSession(value) &&
        SIZES.includes(n) &&
        typeof value.board === 'string' &&
        value.board.length === n * n &&
        /^[012]+$/.test(value.board) &&
        (value.savedAt === undefined || validTime) &&
        validEdges(n, value.marks, 2)
      )
        return { raw, value };
    } else {
      const payload = value?.payload;
      const id = draftSession(payload);
      const n = payload?.h_edges?.length;
      if (
        id &&
        key === `game-replay:v1:${userId}:masyu:${id}` &&
        value.version === 1 &&
        value.game === 'masyu' &&
        value.userId === userId &&
        value.sessionId === id &&
        validTime &&
        Number.isSafeInteger(value.startedAt) &&
        value.startedAt > 0 &&
        value.startedAt <= value.savedAt &&
        value.expiresAt === value.startedAt + REPLAY_TTL_MS &&
        value.expiresAt > now &&
        SIZES.includes(n) &&
        Object.keys(payload).length === 3 &&
        validEdges(n, payload)
      )
        return { raw, value };
    }
  } catch {
    // Undefined means the read itself failed. Never overwrite an unseen key.
  }
  return { raw, invalid: true };
}

export function linesOnly(marks) {
  const lines = (rows) => rows.map((row) => row.map((x) => Number(x === 1)));
  return { h_edges: lines(marks.h_edges), v_edges: lines(marks.v_edges) };
}

// Doubled cell coordinates put each edge exactly halfway between its cells.
// A horizontal edge has odd x, a vertical one has odd y.
export function edgeValue(marks, { x, y }) {
  return marks[y % 2 ? 'v_edges' : 'h_edges'][y >> 1][x >> 1];
}

export function editDraft(state, action) {
  const { marks, history } = state;
  if (action.type === 'undo') {
    if (!history.length) return state;
    return { marks: history.at(-1), history: history.slice(0, -1) };
  }
  if (action.type === 'reset')
    return {
      marks: emptyEdges(marks.h_edges.length),
      history: [...history.slice(-199), marks],
    };
  const { points, stroke, tool } = action;
  const sameStroke = stroke && stroke === state.stroke;
  const value = sameStroke
    ? state.value
    : edgeValue(marks, points[0]) === tool
      ? 0
      : tool;
  if (points.every((point) => edgeValue(marks, point) === value)) return state;
  const next = {
    h_edges: marks.h_edges.slice(),
    v_edges: marks.v_edges.slice(),
  };
  for (const { x, y } of points) {
    const rows = next[y % 2 ? 'v_edges' : 'h_edges'];
    rows[y >> 1] = rows[y >> 1].slice();
    rows[y >> 1][x >> 1] = value;
  }
  return {
    marks: next,
    stroke,
    value,
    history: sameStroke ? history : [...history.slice(-199), marks],
  };
}
