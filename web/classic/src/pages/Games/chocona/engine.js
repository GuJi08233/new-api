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

export function validPuzzle(puzzle) {
  const n = puzzle?.size;
  const regions = puzzle?.regions,
    clues = puzzle?.clues;
  if (
    !Number.isInteger(puzzle?.level) ||
    !Number.isInteger(n) ||
    LEVELS[puzzle.level - 1]?.size !== n ||
    !Array.isArray(clues) ||
    clues.length < 1 ||
    clues.length > n * n ||
    !square(regions, n, clues.length - 1)
  )
    return false;
  const seen = new Uint8Array(n * n);
  const used = new Set();
  for (let i = 0; i < n * n; i++) {
    if (seen[i]) continue;
    const id = regions[Math.floor(i / n)][i % n];
    if (used.has(id)) return false;
    used.add(id);
    const queue = [i];
    seen[i] = 1;
    for (let head = 0; head < queue.length; head++) {
      const r = Math.floor(queue[head] / n),
        c = queue[head] % n;
      for (const [dy, dx] of directions) {
        const y = r + dy,
          x = c + dx,
          j = y * n + x;
        if (regions[y]?.[x] === id && !seen[j]) {
          seen[j] = 1;
          queue.push(j);
        }
      }
    }
    if (clues[id] !== -1 && !inRange(clues[id], queue.length)) return false;
  }
  return used.size === clues.length;
}

export const initialMarks = (puzzle) => blank(puzzle.size);
export const validMarks = (puzzle, marks) => square(marks, puzzle.size, DOT);

const shapes = [
  [2, 2],
  [2, 3],
  [3, 2],
  [1, 2],
  [2, 1],
  [1, 3],
  [3, 1],
];

// Mirror pkg/chocona/generate.go, including draw order and all tie breaks.
// Padded cells have owner zero. Interior cells start unclaimed (-1).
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
  const shuffle = (array, len) => {
    for (let i = len - 1; i > 0; i--) {
      const j = draw(i + 1),
        tmp = array[i];
      array[i] = array[j];
      array[j] = tmp;
    }
  };
  const n = LEVELS[level - 1].size,
    cells = n * n,
    stride = n + 2,
    padded = stride * stride;
  const steps = [-stride, stride, -1, 1];
  const order = new Uint8Array(cells),
    black = new Uint8Array(padded),
    blocked = new Uint8Array(padded);
  const owner = new Int8Array(padded),
    sizes = new Uint8Array(cells),
    counts = new Int8Array(cells);
  const frontier = new Uint8Array(40),
    ids = new Uint8Array(cells);
  attempts: for (let attempt = 0; ; attempt++) {
    if (attempt === 32) seed = 0;
    black.fill(0);
    blocked.fill(0);
    for (let i = 0; i < cells; i++)
      order[i] = (Math.floor(i / n) + 1) * stride + (i % n) + 1;
    shuffle(order, cells);
    const target = Math.floor((cells * (36 + draw(16))) / 100);
    let total = 0,
      pieces = 0,
      bars = 0;
    for (let index = 0; index < cells; index++) {
      const i = order[index];
      if (blocked[i]) continue;
      const r = Math.floor(i / stride),
        c = i % stride,
        offset = draw(shapes.length);
      fit: for (let k = 0; k <= shapes.length; k++) {
        const shape = shapes[(offset + k) % shapes.length];
        const h = k === shapes.length ? 1 : shape[0],
          w = k === shapes.length ? 1 : shape[1];
        if (
          (pieces === 0 && (h < 2 || w < 2)) ||
          r + h > n + 1 ||
          c + w > n + 1 ||
          total + h * w > target
        )
          continue;
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++)
            if (blocked[i + y * stride + x]) continue fit;
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const j = i + y * stride + x;
            black[j] = blocked[j] = 1;
            for (let d = 0; d < 4; d++) blocked[j + steps[d]] = 1;
          }
        total += h * w;
        pieces++;
        if (Math.min(h, w) === 1 && Math.max(h, w) > 1) bars++;
        break;
      }
      if (total === target) break;
    }
    if (pieces < 4 || bars === 0 || total * 10 < 3 * cells) continue;
    shuffle(order, cells);
    sizes.fill(0);
    counts.fill(0);
    for (let k = 0; k < cells; k++) owner[order[k]] = -1;
    let num = 0;
    // Start with a white pair, then grow connected regions, giving a
    // second ticket to frontier edges that cross a chocolate boundary.
    for (let k = 0; k < cells && !num; k++) {
      const i = order[k];
      if (black[i]) continue;
      for (let d = 0; d < 4; d++) {
        const j = i + steps[d];
        if (owner[j] < 0 && !black[j]) {
          owner[i] = owner[j] = 1;
          sizes[0] = 2;
          num = 1;
          break;
        }
      }
    }
    if (!num) continue;
    for (let index = 0; index < cells; index++) {
      const i = order[index];
      if (owner[i] >= 0) continue;
      const want = 3 + draw(3);
      let length = 0,
        j = i;
      while (true) {
        owner[j] = num + 1;
        sizes[num]++;
        counts[num] += black[j];
        if (sizes[num] === want) break;
        for (let d = 0; d < 4; d++) {
          const q = j + steps[d];
          if (owner[q] >= 0) continue;
          frontier[length++] = q;
          if (black[q] !== black[j]) frontier[length++] = q;
        }
        while (length) {
          const k = draw(length);
          j = frontier[k];
          frontier[k] = frontier[--length];
          if (owner[j] < 0) break;
        }
        if (owner[j] >= 0) break;
      }
      if (sizes[num] > 1) {
        num++;
        continue;
      }
      let best = -1;
      for (let d = 0; d < 4; d++) {
        const id = owner[i + steps[d]] - 1;
        if (id >= 0 && sizes[id] < 6 && (best < 0 || sizes[id] < sizes[best]))
          best = id;
      }
      if (best < 0) continue attempts;
      owner[i] = best + 1;
      sizes[best]++;
      counts[best] += black[i];
      sizes[num] = counts[num] = 0;
    }
    let zeros = 0,
      mixed = 0,
      multi = 0;
    for (let i = 0; i < num; i++) {
      ids[i] = i;
      if (counts[i] === 0) zeros++;
    }
    shuffle(ids, num);
    let hide = Math.max(
      Math.ceil(num * 0.15),
      Math.floor((num * (20 + draw(11)) + 50) / 100),
    );
    for (let i = 0; i < num && hide > 0 && zeros > 3; i++) {
      const id = ids[i];
      if (counts[id] === 0) {
        counts[id] = -1;
        zeros--;
        hide--;
      }
    }
    for (let i = 0; i < num; i++) {
      const id = ids[i],
        k = counts[id];
      if (k === -1) continue;
      if (hide > 0 && (k > 0 || zeros > 1)) {
        if (k === 0) zeros--;
        counts[id] = -1;
        hide--;
        continue;
      }
      if (k > 0 && k < sizes[id]) mixed++;
      if (k > 1) multi++;
    }
    if (!zeros || zeros > 3 || mixed < 3 || !multi) continue;
    const regions = blank(n),
      solution = blank(n);
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        const i = (r + 1) * stride + 1 + c;
        regions[r][c] = owner[i] - 1;
        solution[r][c] = black[i];
      }
    const clues = Array.from(counts.subarray(0, num));
    return { puzzle: { level, size: n, regions, clues }, solution };
  }
}

// Mark the entire malformed component and each missing fourth corner.
// Dots, like untouched cells, are white for the purpose of both rules.
function rectangles(marks) {
  const n = marks.length,
    seen = new Uint8Array(n * n);
  const invalid = new Set(),
    corners = new Set(),
    blocks = [];
  for (let i = 0; i < n * n; i++) {
    const r = Math.floor(i / n),
      c = i % n;
    if (r && c) {
      const indices = [i - n - 1, i - n, i - 1, i];
      const white = indices.filter(
        (j) => marks[Math.floor(j / n)][j % n] !== BLACK,
      );
      if (white.length === 1) corners.add(white[0]);
    }
    if (seen[i] || marks[r][c] !== BLACK) continue;
    const queue = [i];
    seen[i] = 1;
    let top = r,
      bottom = r,
      left = c,
      right = c;
    for (let head = 0; head < queue.length; head++) {
      const y = Math.floor(queue[head] / n),
        x = queue[head] % n;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      left = Math.min(left, x);
      right = Math.max(right, x);
      for (const [dy, dx] of directions) {
        const j = (y + dy) * n + x + dx;
        if (marks[y + dy]?.[x + dx] === BLACK && !seen[j]) {
          seen[j] = 1;
          queue.push(j);
        }
      }
    }
    const width = right - left + 1,
      height = bottom - top + 1;
    blocks.push({ width, height, area: queue.length });
    if (width * height !== queue.length) for (const j of queue) invalid.add(j);
  }
  return { invalid, corners, blocks };
}

export function analyze(puzzle, marks) {
  const { size: n, regions, clues } = puzzle;
  const areas = clues.map((target) => ({
    target,
    count: 0,
    first: null,
    size: 0,
  }));
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const area = areas[regions[r][c]];
      area.first ??= r * n + c;
      area.size++;
      if (marks[r][c] === BLACK) area.count++;
    }
  let total = 0,
    satisfied = 0,
    excess = 0;
  for (const area of areas) {
    if (area.target < 0) continue;
    total++;
    area.status =
      area.count === area.target
        ? 'met'
        : area.count > area.target
          ? 'over'
          : 'under';
    if (area.status === 'met') satisfied++;
    if (area.status === 'over') excess++;
  }
  const shape = rectangles(marks);
  return {
    ...shape,
    areas,
    total,
    satisfied,
    excess,
    solved: satisfied === total && !shape.invalid.size && !shape.corners.size,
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
  return (
    sessionShape(session, 5) &&
    validPuzzle(session) &&
    session.clues.some((k) => k > 0)
  );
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
    payload.grid.some((row) => row.includes(BLACK)) &&
    payload.grid.some((row) => row.includes(0)) &&
    !rectangles(payload.grid).invalid.size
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
    data.key === 'chocona' &&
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
