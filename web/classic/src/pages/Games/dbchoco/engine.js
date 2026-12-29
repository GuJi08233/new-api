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

export const LEVELS = [
  { level: 1, rows: 4, cols: 4 },
  { level: 2, rows: 5, cols: 4 },
  { level: 3, rows: 6, cols: 6 },
];

const integer = (value) => Number.isSafeInteger(value) && !Object.is(value, -0);
const matrix = (value, rows, cols, max) =>
  Array.isArray(value) &&
  value.length === rows &&
  Array.from(value).every(
    (row) =>
      Array.isArray(row) &&
      row.length === cols &&
      Array.from(row).every(
        (cell) => integer(cell) && cell >= 0 && cell <= max,
      ),
  );

export const blankWalls = (rows, cols) => ({
  hWalls: Array.from({ length: rows - 1 }, () => Array(cols).fill(0)),
  vWalls: Array.from({ length: rows }, () => Array(cols - 1).fill(0)),
});

export const validPuzzle = (puzzle) => {
  const level = LEVELS.find((item) => item.level === puzzle?.level);
  return (
    !!level &&
    puzzle.rows === level.rows &&
    puzzle.cols === level.cols &&
    matrix(puzzle.colors, level.rows, level.cols, 1) &&
    matrix(puzzle.clues, level.rows, level.cols, (level.rows * level.cols) / 2)
  );
};

export const validWalls = (puzzle, walls) =>
  validPuzzle(puzzle) &&
  matrix(walls?.hWalls, puzzle.rows - 1, puzzle.cols, 1) &&
  matrix(walls?.vWalls, puzzle.rows, puzzle.cols - 1, 1);

const key = (r, c) => `${r},${c}`;
const directions = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

function shape(cells) {
  const transforms = [
    ([r, c]) => [r, c],
    ([r, c]) => [r, -c],
    ([r, c]) => [-r, -c],
    ([r, c]) => [-r, c],
    ([r, c]) => [c, r],
    ([r, c]) => [c, -r],
    ([r, c]) => [-c, -r],
    ([r, c]) => [-c, r],
  ];
  const points = [...cells].map((value) => value.split(',').map(Number));
  return transforms
    .map((transform) => {
      const values = points.map(transform);
      const minR = Math.min(...values.map(([r]) => r));
      const minC = Math.min(...values.map(([, c]) => c));
      return values
        .map(([r, c]) => [r - minR, c - minC])
        .sort(([ar, ac], [br, bc]) => ar - br || ac - bc)
        .map(([r, c]) => `${r},${c}`)
        .join(';');
    })
    .sort()[0];
}

function connected(cells, rows, cols) {
  if (!cells.size) return false;
  const queue = [cells.values().next().value];
  const seen = new Set(queue);
  while (queue.length) {
    const [r, c] = queue.shift().split(',').map(Number);
    for (const [dr, dc] of directions) {
      const nr = r + dr;
      const nc = c + dc;
      const next = key(nr, nc);
      if (
        nr >= 0 &&
        nr < rows &&
        nc >= 0 &&
        nc < cols &&
        cells.has(next) &&
        !seen.has(next)
      ) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen.size === cells.size;
}

export function analyze(puzzle, walls) {
  const violations = [];
  const badCells = new Set();
  const badEdges = new Set();
  if (!validWalls(puzzle, walls))
    return {
      valid: false,
      violations: ['invalid'],
      badCells,
      badEdges,
      regions: [],
    };
  const { rows, cols } = puzzle;
  const owner = Array(rows * cols).fill(-1);
  const regions = [];
  for (let first = 0; first < owner.length; first++) {
    if (owner[first] >= 0) continue;
    const queue = [first];
    owner[first] = regions.length;
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      const r = Math.floor(i / cols);
      const c = i % cols;
      for (let d = 0; d < directions.length; d++) {
        const [dr, dc] = directions[d];
        const nr = r + dr;
        const nc = c + dc;
        const open =
          (d === 0 && r > 0 && !walls.hWalls[r - 1][c]) ||
          (d === 1 && r + 1 < rows && !walls.hWalls[r][c]) ||
          (d === 2 && c > 0 && !walls.vWalls[r][c - 1]) ||
          (d === 3 && c + 1 < cols && !walls.vWalls[r][c]);
        const next = nr * cols + nc;
        if (open && owner[next] < 0) {
          owner[next] = regions.length;
          queue.push(next);
        }
      }
    }
    const white = new Set();
    const grey = new Set();
    let clue = 0;
    let conflict = false;
    for (const i of queue) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      (puzzle.colors[r][c] === 0 ? white : grey).add(key(r, c));
      if (puzzle.clues[r][c]) {
        if (clue && clue !== puzzle.clues[r][c]) {
          conflict = true;
        }
        clue = puzzle.clues[r][c];
      }
    }
    let reason;
    if (white.size !== grey.size) reason = 'area';
    else if (!connected(white, rows, cols) || !connected(grey, rows, cols))
      reason = 'connected';
    else if (shape(white) !== shape(grey)) reason = 'shape';
    else if (conflict || (clue && clue !== white.size)) reason = 'clue';
    if (reason) {
      violations.push(reason);
      queue.forEach((i) => badCells.add(i));
    }
    regions.push({ cells: queue, white, grey, clue, valid: !reason });
  }
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < cols; c++)
      if (
        walls.hWalls[r][c] &&
        owner[r * cols + c] === owner[(r + 1) * cols + c]
      ) {
        violations.push('wall');
        badEdges.add(`h:${r}:${c}`);
      }
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols - 1; c++)
      if (
        walls.vWalls[r][c] &&
        owner[r * cols + c] === owner[r * cols + c + 1]
      ) {
        violations.push('wall');
        badEdges.add(`v:${r}:${c}`);
      }
  return {
    valid: violations.length === 0,
    violations: [...new Set(violations)],
    badCells,
    badEdges,
    regions,
  };
}

export const verify = (puzzle, walls) => analyze(puzzle, walls).valid;

// Same ordered congruent pairs and unsigned LCG as pkg/dbchoco.
const tiles = [
  ['001', '011'],
  ['00', '01', '11'],
  ['0001', '0111'],
  ['00.', '011', '..1'],
  ['000', '011', '..1', '..1'],
  ['0011'],
  ['00', '11'],
  ['01', '01'],
  ['0', '0', '1', '1'],
  ['01'],
  ['0', '1'],
];

export function generate(level, seed = 0) {
  const item = LEVELS.find((spec) => spec.level === level);
  if (!item || !integer(seed) || seed < 0 || seed > 0xffffffff) return null;
  let state = seed >>> 0;
  const draw = (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state * n) / 2 ** 32);
  };
  const puzzle = {
    level,
    rows: item.rows,
    cols: item.cols,
    colors: Array.from({ length: item.rows }, () => Array(item.cols).fill(0)),
    clues: Array.from({ length: item.rows }, () => Array(item.cols).fill(0)),
  };
  const { rows, cols } = item;
  const walls = blankWalls(rows, cols);
  const flipR = draw(2),
    flipC = draw(2);
  const owner = Array(rows * cols).fill(0);
  const layout = Array(rows * cols);
  function cover(id) {
    const first = owner.indexOf(0);
    if (first < 0) return true;
    const choices =
      id === 1 ? tiles.slice(0, 5) : id === 2 ? tiles.slice(5) : tiles;
    const offset = draw(choices.length);
    const r = Math.floor(first / cols),
      c = first % cols;
    for (let k = 0; k < choices.length; k++) {
      const tile = choices[(offset + k) % choices.length];
      if (r + tile.length > rows || c + tile[0].length > cols) continue;
      const cells = [];
      for (let y = 0; y < tile.length; y++)
        for (let x = 0; x < tile[y].length; x++)
          if (tile[y][x] !== '.') cells.push(first + y * cols + x);
      if (cells.some((i) => owner[i])) continue;
      for (const i of cells) owner[i] = id;
      if (!cover(id + 1)) {
        for (const i of cells) owner[i] = 0;
        continue;
      }
      const color = draw(2);
      const clue = draw(cells.length);
      const show = id <= 2 || draw(4) >= level - 1;
      cells.forEach((i, j) => {
        const y = Math.floor(i / cols),
          x = i % cols;
        const row = flipR ? rows - 1 - y : y;
        const col = flipC ? cols - 1 - x : x;
        layout[row * cols + col] = id;
        puzzle.colors[row][col] = Number(tile[y - r][x - c]) ^ color;
        if (show && j === clue) puzzle.clues[row][col] = cells.length / 2;
      });
      return true;
    }
    return false;
  }
  if (!cover(1)) return null;
  layout.forEach((id, i) => {
    const r = Math.floor(i / cols),
      c = i % cols;
    if (r + 1 < rows && layout[i + cols] !== id) walls.hWalls[r][c] = 1;
    if (c + 1 < cols && layout[i + 1] !== id) walls.vWalls[r][c] = 1;
  });
  return { puzzle, walls };
}

const record = (v, size) =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).length === size;
const unsigned = (v) => integer(v) && v >= 0;
const coins = (v) =>
  Number.isFinite(v) &&
  v >= 0 &&
  !Object.is(v, -0) &&
  v <= Number.MAX_SAFE_INTEGER;

export const validSession = (puzzle) =>
  record(puzzle, 6) &&
  validPuzzle(puzzle) &&
  unsigned(puzzle.session_id) &&
  puzzle.session_id > 0;

export const validState = (data) =>
  record(data, 1) && (data.session === null || validSession(data.session));

function validRewards(data) {
  const { rule, progress } = data;
  return (
    coins(data.balance) &&
    unsigned(data.best_score) &&
    data.best_score <= LEVELS.length &&
    unsigned(data.free_daily_limit) &&
    record(progress, 8) &&
    ['plays_today', 'rewards_today', 'ip_rewards_today', 'seconds_today'].every(
      (k) => unsigned(progress[k]),
    ) &&
    [
      'earned_today',
      'free_earned_today',
      'ip_free_earned_today',
      'pending_reward',
    ].every((k) => coins(progress[k])) &&
    record(rule, 3) &&
    unsigned(rule.daily_rewards) &&
    unsigned(rule.min_seconds_per_coin) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= LEVELS.length &&
    Array.from(rule.tiers).every(
      (tier, i, tiers) =>
        record(tier, 2) &&
        unsigned(tier.score) &&
        tier.score > 0 &&
        tier.score <= LEVELS.length &&
        coins(tier.coins) &&
        tier.coins > 0 &&
        (!i ||
          (tier.score > tiers[i - 1].score &&
            tier.coins >= tiers[i - 1].coins)),
    )
  );
}

export const validInfo = (data) =>
  record(data, 14) &&
  data.key === 'dbchoco' &&
  data.kind === 'skill' &&
  data.enabled === true &&
  typeof data.symbol === 'string' &&
  typeof data.game_day === 'string' &&
  integer(data.server_time) &&
  integer(data.day_ends_at) &&
  data.day_ends_at > data.server_time &&
  record(data.play_turnstile, 2) &&
  typeof data.play_turnstile.required === 'boolean' &&
  typeof data.play_turnstile.site_key === 'string' &&
  validRewards(data) &&
  Array.isArray(data.levels) &&
  data.levels.length === LEVELS.length &&
  LEVELS.every(({ level, rows, cols }, i) => {
    const item = data.levels[i];
    return (
      record(item, 3) &&
      item.level === level &&
      item.rows === rows &&
      item.cols === cols
    );
  });

// Replay only the exact public submission. No board or private metadata.
export function validReplay(value) {
  if (!record(value, 6) || !unsigned(value.session_id) || !value.session_id)
    return false;
  const spec = LEVELS.find(({ level }) => level === value.level);
  return (
    !!spec &&
    spec.rows === value.rows &&
    spec.cols === value.cols &&
    matrix(value.hWalls, spec.rows - 1, spec.cols, 1) &&
    matrix(value.vWalls, spec.rows, spec.cols - 1, 1)
  );
}

export const validReceipt = (data, payload) =>
  record(data, 9) &&
  validReplay(payload) &&
  data.session_id === payload.session_id &&
  data.score === payload.level &&
  data.best_score >= data.score &&
  coins(data.reward) &&
  ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by) &&
  validRewards(data);

export function parseDraft(value) {
  const marks = value?.marks;
  if (
    !record(value, 2) ||
    !record(marks, 3) ||
    !validSession(marks.puzzle) ||
    marks.puzzle.session_id !== value.session_id ||
    !validWalls(marks.puzzle, marks)
  )
    return null;
  return value;
}

export function restoreWalls(puzzle, saved) {
  const board = saved?.puzzle;
  if (
    !validSession(board) ||
    !validWalls(puzzle, saved) ||
    puzzle.session_id !== board.session_id ||
    puzzle.level !== board.level ||
    JSON.stringify(puzzle.colors) !== JSON.stringify(board.colors) ||
    JSON.stringify(puzzle.clues) !== JSON.stringify(board.clues)
  )
    return blankWalls(puzzle.rows, puzzle.cols);
  return { hWalls: saved.hWalls, vWalls: saved.vWalls };
}
