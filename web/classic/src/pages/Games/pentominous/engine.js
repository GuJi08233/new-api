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

export const LEVELS = [5, 6, 7].map((cols, i) => ({
  level: i + 1,
  rows: 5,
  cols,
}));

// The reference card and recognizer share the twelve free pentominoes.
export const SHAPES = {
  F: ['.##', '##.', '.#.'],
  I: ['#####'],
  L: ['#', '#', '#', '##'],
  N: ['##..', '.###'],
  P: ['##', '##', '#'],
  T: ['###', '.#', '.#'],
  U: ['#.#', '###'],
  V: ['#', '#', '###'],
  W: ['#', '##', '.##'],
  X: ['.#', '###', '.#'],
  Y: ['.#..', '####'],
  Z: ['##', '.#', '.##'],
};

function offsets(points) {
  const top = Math.min(...points.map(([y]) => y)),
    left = Math.min(...points.map(([, x]) => x));
  return points.map(([y, x]) => (y - top) * 5 + x - left).sort((a, b) => a - b);
}

const orientations = new Map();
for (const [letter, pattern] of Object.entries(SHAPES)) {
  let points = pattern.flatMap((line, r) =>
    Array.from(line, (ch, c) => (ch === '#' ? [r, c] : null)).filter(Boolean),
  );
  for (let t = 0; t < 8; t++) {
    const cells = offsets(points);
    orientations.set(cells.join(), { letter, cells });
    points = points.map(([r, c]) => (t === 3 ? [r, -c] : [c, -r]));
  }
}

export function identify(cells, cols) {
  if (cells.length !== 5) return '';
  const key = offsets(cells.map((i) => [Math.floor(i / cols), i % cols]));
  return orientations.get(key.join())?.letter ?? '';
}

const matrix = (rows, cols, value = 0) =>
  Array.from({ length: rows }, () => Array(cols).fill(value));

export function initialMarks({ rows, cols }) {
  return { hWalls: matrix(rows - 1, cols), vWalls: matrix(rows, cols - 1) };
}

function unsigned(x, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(x) && !Object.is(x, -0) && x >= 0 && x <= max;
}

function validMatrix(m, rows, cols, test) {
  if (!Array.isArray(m) || m.length !== rows) return false;
  for (const row of m) {
    if (!Array.isArray(row) || row.length !== cols) return false;
    for (const value of row) if (!test(value)) return false;
  }
  return true;
}

export function validPuzzle(p) {
  const spec = LEVELS.find(({ level }) => level === p?.level);
  return (
    !!spec &&
    p.rows === spec.rows &&
    p.cols === spec.cols &&
    validMatrix(
      p.clues,
      p.rows,
      p.cols,
      (x) => x === '' || (typeof x === 'string' && Object.hasOwn(SHAPES, x)),
    )
  );
}

// Marks are 0 (open), 1 (wall) or 2 (a pencil cross on an open edge).
export function validMarks({ rows, cols }, marks, max = 2) {
  return (
    validMatrix(marks?.hWalls, rows - 1, cols, (x) => unsigned(x, max)) &&
    validMatrix(marks.vWalls, rows, cols - 1, (x) => unsigned(x, max))
  );
}

export function answerWalls({ hWalls, vWalls }) {
  const binary = (row) => row.map((v) => Number(v === 1));
  return { hWalls: hWalls.map(binary), vWalls: vWalls.map(binary) };
}

// Rebuild all regions solely from the player's walls. A five-cell area has
// a badge even if it violates a clue or touches another copy of its shape.
export function analyze({ rows, cols, clues }, { hWalls, vWalls }) {
  const component = Array(rows * cols).fill(-1),
    areas = [],
    letters = [],
    badges = [];
  const conflicts = new Set(),
    redundant = new Set(),
    wrong = new Set(),
    adjacent = new Set();
  let total = 0,
    satisfied = 0,
    complete = 0;
  for (let i = 0; i < component.length; i++) {
    if (component[i] !== -1) continue;
    const id = areas.length,
      cells = [i];
    component[i] = id;
    for (const j of cells) {
      const r = Math.floor(j / cols),
        c = j % cols;
      for (const [wall, k] of [
        [hWalls[r - 1]?.[c], j - cols],
        [hWalls[r]?.[c], j + cols],
        [vWalls[r][c - 1], j - 1],
        [vWalls[r][c], j + 1],
      ]) {
        if (wall === undefined || wall === 1 || component[k] !== -1) continue;
        component[k] = id;
        cells.push(k);
      }
    }
    const letter = identify(cells, cols);
    areas.push(cells.length);
    letters.push(letter);
    if (letter) {
      complete++;
      badges[id] =
        cells.find((j) => !clues[Math.floor(j / cols)][j % cols]) ?? i;
    }
    for (const j of cells) {
      const clue = clues[Math.floor(j / cols)][j % cols];
      if (!clue) continue;
      total++;
      if (letter === clue) satisfied++;
      else if (letter) wrong.add(id);
    }
  }
  for (let i = 0; i < component.length; i++) {
    const r = Math.floor(i / cols),
      c = i % cols,
      id = component[i];
    for (const [axis, mark, other] of [
      ['hWalls', hWalls[r]?.[c], i + cols],
      ['vWalls', vWalls[r][c], i + 1],
    ]) {
      if (mark !== 1) continue;
      const next = component[other];
      if (next === id) {
        redundant.add([axis, r, c].join('-'));
        continue;
      }
      if (letters[id] && letters[id] === letters[next]) {
        adjacent.add(id);
        adjacent.add(next);
      }
    }
  }
  component.forEach((id, i) => {
    if (!letters[id] || wrong.has(id) || adjacent.has(id)) conflicts.add(i);
  });
  const solved = !conflicts.size && !redundant.size && total === satisfied;
  return {
    component,
    areas,
    letters,
    badges,
    wrong,
    adjacent,
    conflicts,
    redundant,
    total,
    satisfied,
    complete,
    solved,
  };
}

export function verify(puzzle, walls) {
  return (
    validPuzzle(puzzle) &&
    validMarks(puzzle, walls, 1) &&
    analyze(puzzle, walls).solved
  );
}

function envelope(value, count) {
  return (
    !Array.isArray(value) &&
    unsigned(value?.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === count
  );
}

export function validSession(p) {
  return (
    envelope(p, 5) && validPuzzle(p) && p.clues.some((row) => row.some(Boolean))
  );
}

export function validState(data) {
  return (
    Object.keys(data ?? {}).length === 1 &&
    (data.session === null || validSession(data.session))
  );
}

export function validReplay(payload) {
  if (!envelope(payload, 3)) return false;
  const spec = LEVELS.find((level) => validMarks(level, payload, 1));
  return (
    !!spec &&
    verify({ ...spec, clues: matrix(spec.rows, spec.cols, '') }, payload)
  );
}

export function publicBoard({ level, rows, cols, clues }) {
  return { level, rows, cols, clues };
}

export function parseDraft(value) {
  const marks = value?.marks,
    board = marks?.board;
  if (
    !envelope(value, 2) ||
    !validPuzzle(board) ||
    Object.keys(board).length !== 4 ||
    !board.clues.some((row) => row.some(Boolean)) ||
    Object.keys(marks).length !== 3 ||
    !validMarks(board, marks)
  )
    return null;
  return value;
}

export function restoreMarks(puzzle, saved) {
  if (
    parseDraft({ session_id: puzzle.session_id, marks: saved }) &&
    JSON.stringify(publicBoard(saved.board)) ===
      JSON.stringify(publicBoard(puzzle))
  ) {
    return { hWalls: saved.hWalls, vWalls: saved.vWalls };
  }
  return initialMarks(puzzle);
}

export function editDraft(state, action) {
  const { marks, history, future } = state;
  if (action.type === 'undo')
    return history.length
      ? {
          marks: history.at(-1),
          history: history.slice(0, -1),
          future: [...future, marks],
        }
      : state;
  if (action.type === 'redo')
    return future.length
      ? {
          marks: future.at(-1),
          history: [...history, marks],
          future: future.slice(0, -1),
        }
      : state;
  const { edges, stroke, value } = action;
  let next;
  if (action.type === 'reset')
    next = initialMarks({
      rows: marks.vWalls.length,
      cols: marks.hWalls[0].length,
    });
  else {
    if (edges.every(([axis, r, c]) => marks[axis][r][c] === value))
      return state;
    next = { ...marks };
    for (const [axis, r, c] of edges) {
      if (next[axis] === marks[axis]) next[axis] = marks[axis].slice();
      if (next[axis][r] === marks[axis][r])
        next[axis][r] = marks[axis][r].slice();
      next[axis][r][c] = value;
    }
  }
  return {
    marks: next,
    stroke,
    history:
      stroke && stroke === state.stroke
        ? history
        : [...history.slice(-199), marks],
    future: [],
  };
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
  return (
    Number.isFinite(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER &&
    !Object.is(value, -0)
  );
}

// These values feed both the sidebar and the result text. A partial response
// must not replace good data or consume a pending replay.
export function validRewardView(data) {
  const rule = data?.rule;
  const progress = data?.progress;
  if (
    rule === null ||
    typeof rule !== 'object' ||
    Array.isArray(rule) ||
    progress === null ||
    typeof progress !== 'object' ||
    Array.isArray(progress)
  )
    return false;
  return (
    nonnegative(data?.balance) &&
    unsigned(data.best_score, LEVELS.length) &&
    unsigned(data.free_daily_limit) &&
    unsigned(rule?.daily_rewards) &&
    unsigned(rule.min_seconds_per_coin) &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= LEVELS.length &&
    Array.from(rule.tiers).every(
      (tier, index, tiers) =>
        unsigned(tier?.score, LEVELS.length) &&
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
    progressCounts.every((key) => unsigned(progress[key])) &&
    progressCoins.every((key) => nonnegative(progress[key]))
  );
}

export function validInfo(data) {
  const turnstile = data?.play_turnstile;
  return (
    validRewardView(data) &&
    Object.keys(data).length === 14 &&
    data.key === 'pentominous' &&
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
    validRewardView(data) &&
    Object.keys(data).length === 9 &&
    validReplay(payload) &&
    data.session_id === payload.session_id &&
    data.score ===
      LEVELS.find((level) => level.cols === payload.hWalls[0].length).level &&
    data.best_score >= data.score &&
    nonnegative(data.reward) &&
    ['', 'time', 'daily', 'ip', 'total', 'speed'].includes(data.limited_by)
  );
}

// Seeded generator for cross-language fixtures. Live rounds come from
// /start and neither rendering nor verification calls this search.
const boards = new Map();
function geometry(cols) {
  const n = 5 * cols;
  const first = Array.from({ length: n }, () => []);
  for (const { cells, letter } of orientations.values()) {
    const width = Math.max(...cells.map((v) => v % 5)) + 1;
    for (let r = 0; r + Math.floor(cells[4] / 5) < 5; r++) {
      for (let c = 0; c + width <= cols; c++) {
        const positions = cells.map(
          (v) => (r + Math.floor(v / 5)) * cols + c + (v % 5),
        );
        const border = new Set();
        for (const i of positions) {
          if (i >= cols) border.add(i - cols);
          if (i + cols < n) border.add(i + cols);
          if (i % cols) border.add(i - 1);
          if (i % cols < cols - 1) border.add(i + 1);
        }
        for (const i of positions) border.delete(i);
        // Index relative to the first cell. A connected piece reaches at
        // most four steps ahead (28 positions on the widest board).
        const mask = positions.reduce(
          (m, i) => m | (1 << (i - positions[0])),
          0,
        );
        first[positions[0]].push({
          letter,
          mask,
          positions,
          border: [...border],
        });
      }
    }
  }
  return first;
}

function tile(first, pick, labels, clues) {
  const placed = Array(first.length).fill(''),
    pieces = [],
    options = [];
  const fill = (cell, occupied, depth) => {
    if (cell === placed.length)
      return !labels || labels.some((letter, i) => placed[i] !== letter);
    const list = (options[cell] ??= pick
      ? first[cell]
      : first[cell].filter(({ letter, positions }) =>
          positions.every((i) => !clues[i] || clues[i] === letter),
        ));
    const start = pick ? pick(list.length) : 0;
    candidate: for (let i = 0; i < list.length; i++) {
      const { letter, mask, positions, border } =
        list[(start + i) % list.length];
      if (mask & occupied) continue;
      for (const j of border) if (placed[j] === letter) continue candidate;
      for (const j of positions) placed[j] = letter;
      pieces[depth] = positions;
      // Slide the mask past the occupied prefix to the next empty cell.
      let used = occupied | mask,
        next = cell;
      while (used & 1) {
        used >>>= 1;
        next++;
      }
      if (fill(next, used, depth + 1)) return true;
      for (const j of positions) placed[j] = '';
    }
    return false;
  };
  return fill(0, 0, 0) ? { placed, pieces } : null;
}

export function generate(level, seed) {
  const spec = LEVELS.find((entry) => entry.level === level);
  if (!spec || !unsigned(seed, 0xffffffff)) return null;
  const { rows, cols } = spec;
  if (!boards.has(cols)) boards.set(cols, geometry(cols));
  const board = boards.get(cols);
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 4294967296);
  };
  const { placed: labels, pieces } = tile(board, pick);
  for (let i = pieces.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [pieces[i], pieces[j]] = [pieces[j], pieces[i]];
  }
  const clues = Array(labels.length).fill('');
  for (const piece of pieces.slice(0, cols - level + 1)) {
    const cell = piece[pick(5)];
    clues[cell] = labels[cell];
  }
  for (;;) {
    const other = tile(board, null, labels, clues);
    if (!other) break;
    const diff = [];
    labels.forEach((name, i) => {
      if (other.placed[i] !== name) diff.push(i);
    });
    const cell = diff[pick(diff.length)];
    clues[cell] = labels[cell];
  }
  const puzzle = { ...spec, clues: matrix(rows, cols, '') },
    solution = initialMarks(spec);
  labels.forEach((name, i) => {
    const r = Math.floor(i / cols),
      c = i % cols;
    puzzle.clues[r][c] = clues[i];
    if (r < rows - 1 && name !== labels[i + cols]) solution.hWalls[r][c] = 1;
    if (c < cols - 1 && name !== labels[i + 1]) solution.vWalls[r][c] = 1;
  });
  return { puzzle, solution };
}
