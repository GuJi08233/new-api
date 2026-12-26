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

export const LEVELS = [6, 8, 10].map((size, i) => ({ level: i + 1, size }));
const directions = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
export const blank = (n) => Array.from({ length: n }, () => Array(n).fill(0));

function inRange(value, max) {
  return (
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= max
  );
}

// A dot is a local pencil mark. Empty squares and dots both submit as white.
export const BLACK = 1;
export const DOT = 2;

function square(grid, n, max) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const v of row) if (!inRange(v, max)) return false;
  }
  return true;
}

// Match the unsigned PRNG, draw order, padded labels and tie breaks of
// pkg/shimaguni. Index 0 is reserved for the border until export.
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
    stride = n + 2,
    padded = stride * stride;
  const count = [8, 14, 21][level - 1],
    steps = [-stride, 1, stride, -1];
  const region = new Uint8Array(padded),
    land = new Uint8Array(padded);
  const area = new Uint8Array(count + 1),
    size = new Uint8Array(count + 1);
  const cells = new Uint8Array((count + 1) * 6),
    used = new Uint8Array(count + 1);
  const visited = new Uint8Array(padded),
    queue = new Uint8Array(6),
    blocked = new Uint8Array(6);
  for (let attempt = 0; ; attempt++) {
    if (attempt === 16) seed = 0;
    land.fill(0);
    used.fill(0);
    size.fill(0);
    visited.fill(0);
    const transpose = draw(2) === 1;
    let wide = (n * n) / 4 - count,
      label = 0;
    for (let y = 1; y <= n; y += 2) {
      let extra = 0;
      if (draw((n - y + 1) / 2) < wide) {
        extra = 2;
        wide--;
      }
      for (let x = 1; x <= n;) {
        let width = 2;
        if (draw((n - x + 1 - extra) / 2) < extra) {
          width++;
          extra--;
        }
        area[++label] = width * 2;
        for (let r = y; r < y + 2; r++) {
          for (let c = x; c < x + width; c++) {
            region[transpose ? c * stride + r : r * stride + c] = label;
          }
        }
        x += width;
      }
    }
    // Transfer a border cell only if its old neighbours remain connected
    // through their common corners.
    for (let move = 0; move < 2 * n * n; move++) {
      const i = (draw(n) + 1) * stride + draw(n) + 1;
      const from = region[i],
        to = region[i + steps[draw(4)]];
      if (!to || from === to || area[from] <= 3 || area[to] >= 6) continue;
      let links = 0;
      for (let j = 0; j < 4; j++) {
        const d = steps[j],
          next = steps[(j + 1) % 4];
        if (region[i + d] !== from) continue;
        links++;
        if (region[i + next] === from && region[i + d + next] === from) links--;
      }
      if (links === 1) {
        region[i] = to;
        area[from]--;
        area[to]++;
      }
    }
    for (let i = 0; i < padded; i++) {
      const id = region[i];
      if (id) cells[6 * id + used[id]++] = i;
    }

    // A BFS prefix is connected. Each prefix accumulates the mask of
    // sizes touching it, so changing the proposed area costs one bit test.
    let contacts = 0,
      distinct = 0,
      seen = 0;
    for (let id = 1; id <= count; id++) {
      const len = area[id],
        start = draw(len);
      for (let j = 0; j < len; j++) {
        const tag = id * 6 + j;
        queue[0] = cells[id * 6 + ((start + j) % len)];
        visited[queue[0]] = tag;
        let tail = 1,
          mask = 0;
        const rotation = draw(4);
        for (let head = 0; head < len - 1; head++) {
          for (let k = 0; k < 4; k++) {
            const i = queue[head] + steps[(rotation + k) % 4];
            if (land[i]) mask |= 1 << land[i];
            if (region[i] === id && visited[i] !== tag) {
              queue[tail++] = i;
              visited[i] = tag;
            }
          }
          blocked[head + 1] = mask;
        }
        const preferred = draw(len - 1);
        for (let k = 0; k < len - 1; k++) {
          const s = 1 + ((preferred + k) % (len - 1));
          if (blocked[s] & (1 << s)) continue;
          for (let pos = 0; pos < s; pos++) land[queue[pos]] = s;
          size[id] = s;
          if (blocked[s]) contacts++;
          if (!(seen & (1 << s))) {
            distinct++;
            seen |= 1 << s;
          }
          break;
        }
        if (size[id]) break;
      }
      if (!size[id]) break;
    }
    if (size[count] && contacts >= 2 && distinct >= 3) break;
  }
  const order = [],
    clues = [];
  for (let id = 0; id < count; id++) {
    const j = draw(id + 1);
    order[id] = order[j];
    order[j] = id;
    clues.push(size[id + 1]);
  }
  for (let i = 0; i < Math.floor((count * 3) / 10); i++) clues[order[i]] = -1;
  const regions = blank(n),
    solution = blank(n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = (r + 1) * stride + c + 1;
      regions[r][c] = region[i] - 1;
      if (land[i]) solution[r][c] = BLACK;
    }
  }
  return { puzzle: { level, size: n, regions, clues }, solution };
}

// Count components per country on the full map or just the marked land.
// Never cross a border, even if land continues on the other side.
function components({ size: n, regions, clues }, marks) {
  const sizes = Array(clues.length).fill(0);
  const split = new Set();
  const seen = blank(n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (seen[r][c] || (marks && marks[r][c] !== BLACK)) continue;
      const id = regions[r][c];
      if (sizes[id]) split.add(id);
      const queue = [r * n + c];
      seen[r][c] = true;
      for (let j = 0; j < queue.length; j++) {
        const y = Math.floor(queue[j] / n),
          x = queue[j] % n;
        for (const [dy, dx] of directions) {
          const row = y + dy,
            col = x + dx;
          if (
            regions[row]?.[col] !== id ||
            seen[row][col] ||
            (marks && marks[row][col] !== BLACK)
          )
            continue;
          seen[row][col] = true;
          queue.push(row * n + col);
        }
      }
      sizes[id] += queue.length;
    }
  }
  return { sizes, split };
}

export function validPuzzle(puzzle) {
  const n = puzzle?.size,
    clues = puzzle?.clues;
  if (
    !Number.isInteger(puzzle?.level) ||
    !Number.isInteger(n) ||
    LEVELS[puzzle.level - 1]?.size !== n ||
    !Array.isArray(clues) ||
    !clues.length ||
    clues.length > n * n ||
    !square(puzzle.regions, n, clues.length - 1)
  )
    return false;
  const { sizes, split } = components(puzzle);
  return (
    !split.size &&
    // -1 is the only no-clue sentinel. Every visible clue is positive.
    sizes.every(
      (area, id) =>
        area > 0 &&
        (clues[id] === -1 || (inRange(clues[id], area) && clues[id] > 0)),
    )
  );
}

export const initialMarks = (puzzle) => blank(puzzle.size);
export const validMarks = (puzzle, marks) => square(marks, puzzle.size, DOT);

export function analyze(puzzle, marks) {
  const { size: n, regions, clues } = puzzle;
  const { sizes, split } = components(puzzle, marks);
  const first = [],
    touching = new Set(),
    edges = blank(n);
  // Inspect each shared side once. Save both ends for border highlighting.
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const id = regions[r][c];
      first[id] ??= r * n + c;
      if (marks[r][c] !== BLACK) continue;
      for (const [y, x, side, opposite] of [
        [r - 1, c, 1, 4],
        [r, c - 1, 8, 2],
      ]) {
        if (marks[y]?.[x] !== BLACK) continue;
        const other = regions[y][x];
        if (other === id || sizes[id] !== sizes[other]) continue;
        touching.add(id);
        touching.add(other);
        edges[r][c] |= side;
        edges[y][x] |= opposite;
      }
    }
  }
  let satisfied = 0,
    excess = 0;
  const status = clues.map((target, id) => {
    if (target > 0 && sizes[id] > target) {
      excess++;
      return 'over';
    }
    if (!sizes[id] || sizes[id] < target) return 'under';
    if (!split.has(id) && !touching.has(id)) satisfied++;
    return 'met';
  });
  return {
    sizes,
    first,
    status,
    split,
    touching,
    edges,
    excess,
    satisfied,
    solved: satisfied === clues.length,
  };
}

export function verify(puzzle, grid) {
  return (
    validPuzzle(puzzle) &&
    square(grid, puzzle.size, BLACK) &&
    analyze(puzzle, grid).solved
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
  return sessionShape(session, 5) && validPuzzle(session);
}

export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
  );
}

export function parseDraft(value) {
  if (!sessionShape(value, 2) || !Array.isArray(value.marks)) return null;
  const size = value.marks.length;
  return LEVELS.some((spec) => spec.size === size) &&
    square(value.marks, size, DOT)
    ? { session_id: value.session_id, marks: value.marks }
    : null;
}

// The replay deliberately carries no clues. The server rechecks those
// against the persisted puzzle even when returning a previous receipt.
export function validReplay(payload) {
  if (!sessionShape(payload, 2) || !Array.isArray(payload.grid)) return false;
  const n = payload.grid.length;
  return (
    LEVELS.some((spec) => spec.size === n) &&
    square(payload.grid, n, BLACK) &&
    payload.grid.some((row) => row.includes(BLACK))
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
    data.key === 'shimaguni' &&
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
