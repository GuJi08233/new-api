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

export const M_SLASH = -1,
  M_BACK = -2;
export const GHOST = 1,
  VAMPIRE = 2,
  ZOMBIE = 3;
export const LEVELS = [4, 5, 6].map((size, i) => ({ level: i + 1, size }));
const species = ['ghost', 'vampire', 'zombie'];
const edges = ['top', 'bottom', 'left', 'right'];
const minMirrors = (area) => Math.ceil((area * 28) / 100);
const maxMirrors = (area) => Math.floor((area * 42) / 100);
const inRange = (v, max) =>
  Number.isInteger(v) && v >= 0 && v <= max && !Object.is(v, -0);

// Construct clues directly from the filled maze. A boundary ray always exits
// because every port has a unique predecessor. Fewer than 4N² visits would
// leave an internal circuit invisible from all four edges.
function setClues(puzzle, solution) {
  const n = puzzle.size;
  let visits = 0,
    deep = false;
  for (const side of edges) {
    for (let i = 0; i < n; i++) {
      let r = 0,
        c = i,
        dr = 1,
        dc = 0;
      if (side === 'bottom') {
        r = n - 1;
        dr = -1;
      }
      if (side === 'left') {
        r = i;
        c = 0;
        dr = 0;
        dc = 1;
      }
      if (side === 'right') {
        r = i;
        c = n - 1;
        dr = 0;
        dc = -1;
      }
      let turns = 0,
        visible = 0;
      while (r >= 0 && r < n && c >= 0 && c < n) {
        visits++;
        const v = solution[r][c];
        if (v < 0) {
          const sign = v === M_SLASH ? -1 : 1;
          // Keep the zero component an integer when the sign flips.
          const next = (sign * dc) | 0;
          dc = (sign * dr) | 0;
          dr = next;
          turns++;
        } else {
          if (turns >= 2) deep = true;
          if (
            v === ZOMBIE ||
            (v === GHOST && turns > 0) ||
            (v === VAMPIRE && turns === 0)
          )
            visible++;
        }
        r += dr;
        c += dc;
      }
      puzzle[side][i] = visible;
    }
  }
  return deep && visits === 4 * n * n;
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !LEVELS[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const draw = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  const n = LEVELS[level - 1].size,
    area = n * n;
  const mirrors = [],
    solution = [],
    order = new Uint8Array(area);
  for (let i = 0; i < n; i++) {
    mirrors.push(Array(n).fill(0));
    solution.push(Array(n).fill(0));
  }
  const puzzle = {
    level,
    size: n,
    mirrors,
    counts: null,
    top: [],
    bottom: [],
    left: [],
    right: [],
  };
  const low = minMirrors(area);
  do {
    const count = low + draw(maxMirrors(area) - low + 1);
    for (let i = 0; i < area; i++) {
      const j = draw(i + 1);
      order[i] = order[j];
      order[j] = i;
    }
    const totals = [0, 0, 0, 0];
    for (let i = 0; i < area; i++) {
      const r = Math.floor(order[i] / n),
        c = order[i] % n;
      if (i < count) {
        mirrors[r][c] = solution[r][c] = -1 - (i < 2 ? i : draw(2));
      } else {
        const v = 1 + (i < count + 6 ? (i - count) % 3 : draw(3));
        mirrors[r][c] = 0;
        solution[r][c] = v;
        totals[v]++;
      }
    }
    puzzle.counts = { ghost: totals[1], vampire: totals[2], zombie: totals[3] };
  } while (!setClues(puzzle, solution));
  return { puzzle, solution };
}

// Trace independently of generation, using clockwise directions N, E, S, W.
// Keep every visit, even when the same room occurs on both segments.
const dr = [-1, 0, 1, 0],
  dc = [0, 1, 0, -1];
export function traceRay(mirrors, side, index) {
  const n = mirrors.length;
  let d = { top: 2, bottom: 0, left: 1, right: 3 }[side];
  let r = d === 2 ? -1 : d === 0 ? n : index;
  let c = d === 1 ? -1 : d === 3 ? n : index;
  const from = { r, c },
    steps = [];
  let reflected = false;
  for (;;) {
    r += dr[d];
    c += dc[d];
    if (r < 0 || c < 0 || r >= n || c >= n)
      return { from, steps, to: { r, c } };
    const mirror = mirrors[r][c];
    steps.push({ r, c, mirror, reflected });
    if (mirror) {
      d ^= mirror === M_SLASH ? 1 : 3;
      reflected = true;
    }
  }
}

function square(grid, n, min, max) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const v of row)
      if (!Number.isInteger(v) || Object.is(v, -0) || v < min || v > max)
        return false;
  }
  return true;
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size;
  if (
    !Number.isInteger(puzzle?.level) ||
    !Number.isInteger(n) ||
    LEVELS[puzzle.level - 1]?.size !== n ||
    !square(puzzle.mirrors, n, M_BACK, 0)
  )
    return false;
  const { mirrors, counts } = puzzle;
  const rooms = mirrors.flat().filter((v) => v === 0).length;
  if (
    Object.keys(counts ?? {}).length !== 3 ||
    !species.every((k) => inRange(counts[k], rooms)) ||
    counts.ghost + counts.vampire + counts.zombie !== rooms
  )
    return false;
  for (const side of edges) {
    const clues = puzzle[side];
    if (!Array.isArray(clues) || clues.length !== n) return false;
    for (let i = 0; i < n; i++) {
      const { steps } = traceRay(mirrors, side, i);
      if (!inRange(clues[i], steps.filter((step) => !step.mirror).length))
        return false;
    }
  }
  return true;
}

export function initialMarks(puzzle) {
  return puzzle.mirrors.map((row) => row.slice());
}

export function validMarks(puzzle, marks) {
  return (
    square(marks, puzzle.size, M_BACK, ZOMBIE) &&
    marks.every((row, r) =>
      row.every((v, c) => Math.min(v, 0) === puzzle.mirrors[r][c]),
    )
  );
}

export function analyze(puzzle, marks) {
  if (!validPuzzle(puzzle) || !validMarks(puzzle, marks))
    return { solved: false };
  const counts = { ghost: 0, vampire: 0, zombie: 0 };
  let empty = 0;
  for (const row of marks)
    for (const v of row) {
      if (v === 0) empty++;
      if (v > 0) counts[species[v - 1]]++;
    }
  const rays = [];
  for (const side of edges) {
    for (let index = 0; index < puzzle.size; index++) {
      const path = traceRay(puzzle.mirrors, side, index);
      let seen = 0,
        open = 0;
      for (const step of path.steps) {
        if (step.mirror) continue;
        const v = marks[step.r][step.c];
        if (!v) open++;
        step.visible = v === ZOMBIE || v === (step.reflected ? GHOST : VAMPIRE);
        if (step.visible) seen++;
      }
      const target = puzzle[side][index];
      const status =
        seen === target ? 'met' : seen > target || !open ? 'over' : 'open';
      rays.push({ ...path, side, index, seen, target, status });
    }
  }
  const solved =
    !empty &&
    species.every((k) => counts[k] === puzzle.counts[k]) &&
    rays.every((ray) => ray.status === 'met');
  return { counts, empty, rays, solved };
}

export function verify(puzzle, grid) {
  return analyze(puzzle, grid).solved;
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
  return sessionShape(session, 9) && validPuzzle(session);
}

export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
  );
}

export function parseDraft(value) {
  if (!sessionShape(value, 2) || !Array.isArray(value.marks)) return null;
  const n = value.marks.length;
  return LEVELS.some((l) => l.size === n) &&
    square(value.marks, n, M_BACK, ZOMBIE)
    ? value
    : null;
}

export function validReplay(payload) {
  if (!sessionShape(payload, 2) || !Array.isArray(payload.grid)) return false;
  const n = payload.grid.length;
  if (
    !LEVELS.some((l) => l.size === n) ||
    !square(payload.grid, n, M_BACK, ZOMBIE)
  )
    return false;
  const cells = payload.grid.flat();
  // The recovery queue has no public clues. Discard layouts that the
  // server cannot have issued before offering to resubmit them.
  const mirrors = cells.filter((v) => v < 0).length;
  return (
    !cells.includes(0) &&
    cells.includes(M_SLASH) &&
    cells.includes(M_BACK) &&
    mirrors >= minMirrors(cells.length) &&
    mirrors <= maxMirrors(cells.length) &&
    [GHOST, VAMPIRE, ZOMBIE].every(
      (v) => cells.filter((x) => x === v).length >= 2,
    )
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
    data.key === 'undead' &&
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
      LEVELS.find((level) => level.size === payload.grid.length).level &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}
