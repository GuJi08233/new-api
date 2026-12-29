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

export const LEVELS = [5, 6, 8].map((cols, i) => ({
  level: i + 1,
  rows: 5,
  cols,
}));
const matrix = (rows, cols, value = 0) =>
  Array.from({ length: rows }, () => Array(cols).fill(value));
export function initialMarks({ rows, cols }) {
  return { hEdges: matrix(rows - 1, cols), vEdges: matrix(rows, cols - 1) };
}

function inRange(value, max) {
  return (
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= max
  );
}
function validMatrix(m, rows, cols, clues = false) {
  if (!Array.isArray(m) || m.length !== rows) return false;
  for (const row of m) {
    if (!Array.isArray(row) || row.length !== cols) return false;
    for (const n of row) {
      if (clues && n === -1) continue;
      if (!inRange(n, clues ? 4 : 1)) return false;
    }
  }
  return true;
}
export function validPuzzle(p) {
  return LEVELS.some(
    ({ level, rows, cols }) =>
      p?.level === level &&
      p.rows === rows &&
      p.cols === cols &&
      validMatrix(p.clues, rows, cols, true),
  );
}
export function validMarks({ rows, cols }, marks) {
  return (
    validMatrix(marks?.hEdges, rows - 1, cols) &&
    validMatrix(marks.vEdges, rows, cols - 1)
  );
}

// Interior horizontal edges are indexed by the cell above, vertical edges
// by the one on the left. The outer frame always counts (计入棋盘外框边界).
export function analyze({ rows, cols, clues }, { hEdges, vEdges }) {
  const component = Array(rows * cols).fill(-1);
  const areas = [];
  const counts = [];
  const invalid = new Set();
  const redundant = new Set();
  let satisfied = 0,
    total = 0;
  for (let i = 0; i < component.length; i++) {
    if (component[i] !== -1) continue;
    const id = areas.length;
    const cells = [i];
    component[i] = id;
    for (const j of cells) {
      const r = Math.floor(j / cols),
        c = j % cols;
      const walls = [
        hEdges[r - 1]?.[c] ?? 1,
        hEdges[r]?.[c] ?? 1,
        vEdges[r][c - 1] ?? 1,
        vEdges[r][c] ?? 1,
      ];
      const neighbors = [j - cols, j + cols, j - 1, j + 1];
      let count = 0;
      for (let side = 0; side < 4; side++) {
        if (walls[side]) {
          count++;
          continue;
        }
        const k = neighbors[side];
        if (component[k] === -1) {
          component[k] = id;
          cells.push(k);
        }
      }
      counts[j] = count;
      const clue = clues[r][c];
      if (clue === -1) continue;
      total++;
      if (count === clue) satisfied++;
      if (count > clue) invalid.add(j);
    }
    areas.push(cells.length);
    // Only adding walls can never repair a non-multiple of five. A larger
    // multiple can still be subdivided, so flag it in the inspector only.
    if (cells.length % 5 !== 0) for (const j of cells) invalid.add(j);
  }
  for (let i = 0; i < component.length; i++) {
    const r = Math.floor(i / cols),
      c = i % cols,
      id = component[i];
    for (const [wall, other, axis] of [
      [hEdges[r]?.[c], i + cols, 'hEdges'],
      [vEdges[r][c], i + 1, 'vEdges'],
    ]) {
      if (!wall || id !== component[other]) continue;
      redundant.add(axis + '-' + r + '-' + c);
      if (areas[id] <= 5) {
        invalid.add(i);
        invalid.add(other);
      }
    }
    if (areas[id] === 5 && clues[r][c] >= 0 && counts[i] !== clues[r][c])
      invalid.add(i);
  }
  const complete = areas.filter((size) => size === 5).length;
  const solved =
    complete === areas.length && !redundant.size && satisfied === total;
  return {
    component,
    areas,
    counts,
    invalid,
    redundant,
    satisfied,
    total,
    complete,
    solved,
  };
}

export function verify(puzzle, edges) {
  return (
    validPuzzle(puzzle) &&
    validMarks(puzzle, edges) &&
    analyze(puzzle, edges).solved
  );
}

function sessionShape(value, count) {
  return (
    !Array.isArray(value) &&
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === count
  );
}
export function validSession(session) {
  return (
    sessionShape(session, 5) &&
    validPuzzle(session) &&
    session.clues.some((row) => row.some((n) => n !== -1))
  );
}
export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
  );
}
export function parseDraft(value) {
  if (
    !sessionShape(value, 2) ||
    !LEVELS.some((spec) => validMarks(spec, value.marks)) ||
    Object.keys(value.marks).length !== 2
  )
    return null;
  return { session_id: value.session_id, marks: value.marks };
}
export function validReplay(payload) {
  if (!sessionShape(payload, 3)) return false;
  const level = LEVELS.find((spec) => validMarks(spec, payload));
  return (
    !!level &&
    verify({ ...level, clues: matrix(level.rows, level.cols, -1) }, payload)
  );
}
const progressCounts = [
  'plays_today',
  'rewards_today',
  'ip_rewards_today',
  'seconds_today',
];
const progressCoins = [
  'earned_today',
  'free_earned_today',
  'ip_free_earned_today',
  'pending_reward',
];

function nonnegative(value) {
  return Number.isFinite(value) && value >= 0 && !Object.is(value, -0);
}

// These values feed both the sidebar and the result text. A partial response
// must not replace good data or consume a pending replay.
export function validSummary(data) {
  const rule = data?.rule;
  const progress = data?.progress;
  return (
    nonnegative(data?.balance) &&
    inRange(data.best_score, LEVELS.length) &&
    inRange(data.free_daily_limit, Number.MAX_SAFE_INTEGER) &&
    inRange(rule?.daily_rewards, Number.MAX_SAFE_INTEGER) &&
    inRange(rule.min_seconds_per_coin, Number.MAX_SAFE_INTEGER) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= LEVELS.length &&
    Array.from(rule.tiers).every(
      (tier, index, tiers) =>
        inRange(tier?.score, LEVELS.length) &&
        tier.score > 0 &&
        Object.keys(tier).length === 2 &&
        nonnegative(tier.coins) &&
        tier.coins > 0 &&
        (!index ||
          (tier.score > tiers[index - 1].score &&
            tier.coins >= tiers[index - 1].coins)),
    ) &&
    Object.keys(rule).length === 3 &&
    Object.keys(progress ?? {}).length ===
      progressCounts.length + progressCoins.length &&
    progressCounts.every((key) =>
      inRange(progress[key], Number.MAX_SAFE_INTEGER),
    ) &&
    progressCoins.every((key) => nonnegative(progress[key]))
  );
}

export function validInfo(data) {
  const turnstile = data?.play_turnstile;
  return (
    validSummary(data) &&
    Object.keys(data).length === 14 &&
    data.key === 'fivecells' &&
    data.kind === 'skill' &&
    data.enabled === true &&
    typeof data.symbol === 'string' &&
    typeof data.game_day === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(data.game_day) &&
    Number.isSafeInteger(data.server_time) &&
    Number.isSafeInteger(data.day_ends_at) &&
    data.day_ends_at > data.server_time &&
    typeof turnstile?.required === 'boolean' &&
    typeof turnstile.site_key === 'string' &&
    Object.keys(turnstile).length === 2 &&
    Array.isArray(data.levels) &&
    data.levels.length === LEVELS.length &&
    LEVELS.every(({ level, rows, cols }, i) => {
      const spec = data.levels[i];
      return (
        spec?.level === level &&
        spec.rows === rows &&
        spec.cols === cols &&
        Object.keys(spec).length === 3
      );
    })
  );
}

export function validReceipt(data, payload) {
  return (
    validSummary(data) &&
    Object.keys(data).length === 9 &&
    validReplay(payload) &&
    data.session_id === payload.session_id &&
    data.score ===
      LEVELS.find((level) => level.cols === payload.hEdges[0].length).level &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}
