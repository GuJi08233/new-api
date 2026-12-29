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

export const LEVELS = [6, 7, 8].map((size, i) => ({ level: i + 1, size }));
const inRange = (v, max) =>
  Number.isSafeInteger(v) && !Object.is(v, -0) && v >= 0 && v <= max;
const record = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const exact = (v, keys) =>
  record(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((key) => Object.hasOwn(v, key));

export function validPuzzle(puzzle) {
  if (!record(puzzle)) return false;
  const { level, size: n, clues } = puzzle;
  if (
    !inRange(level, 3) ||
    !level ||
    LEVELS[level - 1].size !== n ||
    !Array.isArray(clues) ||
    clues.length > n * n
  )
    return false;
  const used = new Set();
  for (const q of clues) {
    if (!record(q)) return false;
    const { r, c, type, dir, number } = q;
    if (!inRange(r, n - 1) || !inRange(c, n - 1) || used.has(r * n + c))
      return false;
    used.add(r * n + c);
    if (type === 'circle') {
      if (exact(q, ['r', 'c', 'type'])) continue;
      const max = 1 + Math.max(r, n - r - 1) + Math.max(c, n - c - 1);
      if (
        !exact(q, ['r', 'c', 'type', 'number']) ||
        !inRange(number, max) ||
        number < 3
      )
        return false;
    } else if (
      type !== 'arrow' ||
      !exact(q, ['r', 'c', 'type', 'dir']) ||
      !(
        (dir === 'U' && r > 0) ||
        (dir === 'D' && r < n - 1) ||
        (dir === 'L' && c > 0) ||
        (dir === 'R' && c < n - 1)
      )
    )
      return false;
  }
  return true;
}

const matrix = (h, w) => Array.from({ length: h }, () => Array(w).fill(0));
export const initialMarks = ({ size: n }) => ({
  hEdges: matrix(n - 1, n),
  vEdges: matrix(n, n - 1),
});
function binary(rows, h, w) {
  if (!Array.isArray(rows) || rows.length !== h) return false;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== w) return false;
    for (const value of row) if (!inRange(value, 1)) return false;
  }
  return true;
}
export function validMarks({ size: n }, marks) {
  return (
    LEVELS.some((x) => x.size === n) &&
    exact(marks, ['hEdges', 'vEdges']) &&
    binary(marks.hEdges, n - 1, n) &&
    binary(marks.vEdges, n, n - 1)
  );
}

export function validSession(session) {
  return (
    exact(session, ['session_id', 'size', 'level', 'clues']) &&
    Number.isSafeInteger(session.session_id) &&
    session.session_id > 0 &&
    validPuzzle(session) &&
    session.clues.length > 0
  );
}
export function validState(data) {
  return (
    exact(data, ['session']) &&
    (data.session === null || validSession(data.session))
  );
}
export function parseDraft(value) {
  if (
    !exact(value, ['session_id', 'marks']) ||
    !Number.isSafeInteger(value.session_id) ||
    value.session_id <= 0
  )
    return null;
  const n = value.marks?.vEdges?.length;
  return validMarks({ size: n }, value.marks) ? value : null;
}
export function validReplay(payload) {
  if (
    !exact(payload, ['session_id', 'hEdges', 'vEdges']) ||
    !Number.isSafeInteger(payload.session_id) ||
    payload.session_id <= 0
  )
    return false;
  const { hEdges, vEdges } = payload;
  const spec = LEVELS.find((x) => x.size === vEdges?.length);
  return !!spec && verify({ ...spec, clues: [] }, { hEdges, vEdges });
}

// Edges are numbered by the cell above or to the left, with the low bit
// denoting a vertical wall. This keeps hit testing and error marks aligned.
export function edgeValue(marks, n, edge) {
  const i = edge >> 1;
  return marks[edge & 1 ? 'vEdges' : 'hEdges'][Math.floor(i / n)][i % n];
}

// Straight-line reach stops at the first wall, even if its two sides
// belong to the same unfinished component via a detour.
function armLength(marks, n, i, step) {
  const horizontal = Math.abs(step) === 1;
  let length = 0;
  for (let j = i + step; j >= 0 && j < n * n; j += step) {
    if (horizontal && Math.floor(j / n) !== Math.floor(i / n)) break;
    const edge = 2 * Math.min(j, j - step) + Number(horizontal);
    if (edgeValue(marks, n, edge)) break;
    length++;
  }
  return length;
}

export function analyze({ size: n, clues }, marks) {
  const { hEdges: h, vEdges: v } = marks;
  const regions = [],
    owner = Array(n * n),
    possibleBends = new Set(),
    loose = new Set(),
    badClues = new Map();
  for (let first = 0; first < n * n; first++) {
    if (owner[first]) continue;
    const region = { cells: [first], bend: null, errors: new Set() };
    regions.push(region);
    owner[first] = region;
    let turns = 0;
    for (const i of region.cells) {
      const r = Math.floor(i / n),
        c = i % n;
      const up = r > 0 && !h[r - 1][c],
        down = r + 1 < n && !h[r][c];
      const left = c > 0 && !v[r][c - 1],
        right = c + 1 < n && !v[r][c];
      if ((up || down) && (left || right)) {
        possibleBends.add(i);
        turns++;
        if (up !== down && left !== right) region.bend = i;
      }
      for (const j of [
        up ? i - n : -1,
        down ? i + n : -1,
        left ? i - 1 : -1,
        right ? i + 1 : -1,
      ]) {
        if (j < 0 || owner[j]) continue;
        owner[j] = region;
        region.cells.push(j);
      }
    }
    // With exactly one right-angle vertex and no branches, both rays
    // must be straight. Any extra turn, T, cross or cycle fails.
    if (turns !== 1 || region.bend === null) {
      region.bend = null;
      region.errors.add('shape');
    }
  }
  let walls = 0;
  for (let i = 0; i < n * n; i++) {
    const r = Math.floor(i / n),
      c = i % n;
    for (const [edge, present, j] of [
      [2 * i, h[r]?.[c], i + n],
      [2 * i + 1, v[r][c], i + 1],
    ]) {
      if (!present) continue;
      walls++;
      if (owner[i] === owner[j]) {
        loose.add(edge);
        owner[i].errors.add('wall');
      }
    }
  }
  for (const { r, c, type, dir, number } of clues) {
    const i = r * n + c,
      region = owner[i],
      b = region.bend;
    let error;
    if (type === 'circle') {
      if (!possibleBends.has(i) || (b !== null && b !== i)) error = 'corner';
      else if (number) {
        const width = Math.max(
          armLength(marks, n, i, -1),
          armLength(marks, n, i, 1),
        );
        const height = Math.max(
          armLength(marks, n, i, -n),
          armLength(marks, n, i, n),
        );
        if (
          number > 1 + width + height ||
          (b !== null && region.cells.length !== number)
        )
          error = 'area';
      }
    } else {
      const step = { U: -n, D: n, L: -1, R: 1 }[dir];
      const distance = armLength(marks, n, i, step);
      // A completed L has exactly one possible bend. During editing, flag
      // only arrows that cannot reach any bend without removing a wall.
      error = 'arrow';
      for (let k = 1; k <= distance; k++) {
        if (possibleBends.has(i + k * step)) {
          error = undefined;
          break;
        }
      }
    }
    if (error) {
      region.errors.add(error);
      badClues.set(i, error);
    }
  }
  const satisfied = regions.filter((region) => !region.errors.size).length;
  return {
    owner,
    regions,
    walls,
    badClues,
    loose,
    satisfied,
    total: regions.length,
    solved: satisfied === regions.length,
  };
}

export function verify(puzzle, marks) {
  return (
    validPuzzle(puzzle) &&
    validMarks(puzzle, marks) &&
    analyze(puzzle, marks).solved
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
    data.key === 'sashigane' &&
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
    LEVELS.every(({ level, size }, i) => {
      const spec = data.levels[i];
      return (
        spec?.level === level &&
        spec.size === size &&
        Object.keys(spec).length === 2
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
      LEVELS.find((level) => level.size === payload.vEdges.length).level &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}
