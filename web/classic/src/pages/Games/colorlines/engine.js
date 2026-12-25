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

// The replay protocol mirrors pkg/colorlines/colorlines.go. Keep integer draw
// order, BFS neighbours, line directions and score arithmetic in sync.
export const SIZE = 9;
export const COLORS = 7;
export const INITIAL_BALLS = 5;
export const PREVIEW_BALLS = 3;
export const MAX_MOVES = 8192;
export const MAX_MOVES_PER_SECOND = 4;
export const MAX_COMBO = 5;

const DIRECTIONS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

function integerIndex(index) {
  return Number.isInteger(index) && index >= 0 && index < SIZE * SIZE;
}

function draw(game, n) {
  game.rng = (game.rng + 0x6d2b79f5) >>> 0;
  let t = game.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
  return (((t ^ (t >>> 14)) >>> 0) % n) >>> 0;
}

function emptyCells(board) {
  const empty = [];
  board.forEach((value, index) => {
    if (!value) empty.push(index);
  });
  return empty;
}

function spawnRandom(game, count) {
  const spawned = [];
  for (let i = 0; i < count; i++) {
    const empty = emptyCells(game.board);
    if (!empty.length) break;
    const color = draw(game, COLORS) + 1;
    const index = empty[draw(game, empty.length)];
    game.board[index] = color;
    spawned.push(index);
  }
  return spawned;
}

export function reachable(board, from, to) {
  if (
    !Array.isArray(board) ||
    board.length !== SIZE * SIZE ||
    !integerIndex(from) ||
    !integerIndex(to) ||
    from === to ||
    !board[from] ||
    board[to]
  )
    return false;
  const seen = Array(board.length).fill(false);
  const queue = [from];
  seen[from] = true;
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head];
    if (index === to) return true;
    const row = Math.floor(index / SIZE);
    const col = index % SIZE;
    const neighbours = [index - SIZE, index + SIZE, index - 1, index + 1];
    for (const next of neighbours) {
      if (
        (next === index - 1 && col === 0) ||
        (next === index + 1 && col === SIZE - 1) ||
        !integerIndex(next) ||
        seen[next]
      )
        continue;
      if (next !== from && board[next]) continue;
      seen[next] = true;
      queue.push(next);
    }
  }
  return false;
}

function linePoints(length) {
  return length >= 5 ? length * (length - 3) : 0;
}

export function scoreForLine(length, combo = 1) {
  const multiplier = Math.max(1, Math.min(MAX_COMBO, combo));
  return linePoints(length) * multiplier;
}

function collectLines(board, seeds, combo) {
  const marked = Array(board.length).fill(false);
  const seen = new Set();
  let lines = 0;
  let points = 0;
  for (const seed of seeds) {
    if (!integerIndex(seed) || !board[seed]) continue;
    const color = board[seed];
    for (let direction = 0; direction < DIRECTIONS.length; direction++) {
      const [dr, dc] = DIRECTIONS[direction];
      let row = Math.floor(seed / SIZE);
      let col = seed % SIZE;
      while (
        row - dr >= 0 &&
        row - dr < SIZE &&
        col - dc >= 0 &&
        col - dc < SIZE &&
        board[(row - dr) * SIZE + col - dc] === color
      ) {
        row -= dr;
        col -= dc;
      }
      const start = row * SIZE + col;
      const key = `${start}:${direction}:${color}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const cells = [];
      while (
        row >= 0 &&
        row < SIZE &&
        col >= 0 &&
        col < SIZE &&
        board[row * SIZE + col] === color
      ) {
        cells.push(row * SIZE + col);
        row += dr;
        col += dc;
      }
      if (cells.length < 5) continue;
      lines++;
      points += scoreForLine(cells.length, combo);
      cells.forEach((cell) => {
        marked[cell] = true;
      });
    }
  }
  const cleared = [];
  marked.forEach((value, index) => {
    if (value) cleared.push(index);
  });
  return { cleared, lines, points };
}

function clearAt(game, index) {
  const result = collectLines(
    game.board,
    [index],
    Math.min(game.combo + 1, MAX_COMBO),
  );
  if (!result.lines) {
    game.combo = 0;
    return result;
  }
  game.combo++;
  game.bestCombo = Math.max(game.bestCombo, game.combo);
  result.cleared.forEach((cell) => {
    game.board[cell] = 0;
  });
  game.lines += result.lines;
  return result;
}

function clearSpawned(game, cells) {
  const result = collectLines(
    game.board,
    cells,
    Math.min(game.combo + 1, MAX_COMBO),
  );
  if (!result.lines) return result;
  game.combo++;
  game.bestCombo = Math.max(game.bestCombo, game.combo);
  result.cleared.forEach((cell) => {
    game.board[cell] = 0;
  });
  game.lines += result.lines;
  return result;
}

export function newGame(seed) {
  const game = {
    rng: seed >>> 0,
    board: Array(SIZE * SIZE).fill(0),
    next: Array(PREVIEW_BALLS).fill(0),
    score: 0,
    moves: 0,
    combo: 0,
    bestCombo: 0,
    lines: 0,
    over: false,
    last: null,
  };
  spawnRandom(game, INITIAL_BALLS);
  game.next = Array.from(
    { length: PREVIEW_BALLS },
    () => draw(game, COLORS) + 1,
  );
  return game;
}

export function place(game, from, to) {
  if (game.over || game.moves >= MAX_MOVES || !reachable(game.board, from, to))
    return null;
  const board = game.board.slice();
  const next = game.next.slice();
  const result = {
    from,
    to,
    moved: board[from],
    cleared: [],
    spawned: [],
    lines: 0,
    points: 0,
    combo: 0,
    over: false,
  };
  board[from] = 0;
  board[to] = result.moved;
  const step = { ...game, board, next, moves: game.moves + 1 };
  let clear = clearAt(step, to);
  result.cleared = clear.cleared;
  result.lines = clear.lines;
  result.points = clear.points;
  if (!clear.lines) {
    for (const color of step.next) {
      const empty = emptyCells(step.board);
      if (!empty.length) break;
      const cell = empty[draw(step, empty.length)];
      step.board[cell] = color;
      result.spawned.push(cell);
    }
    step.next = Array.from(
      { length: PREVIEW_BALLS },
      () => draw(step, COLORS) + 1,
    );
    if (result.spawned.length) {
      clear = clearSpawned(step, result.spawned);
      result.cleared = result.cleared.concat(clear.cleared);
      result.lines += clear.lines;
      result.points += clear.points;
    }
  }
  step.score += result.points;
  result.combo = step.combo;
  step.over = emptyCells(step.board).length === 0;
  result.over = step.over;
  step.last = result;
  return step;
}

export function move(game, from, to) {
  return place(game, from, to);
}

export function replay(seed, moves) {
  if (!Array.isArray(moves) || moves.length > MAX_MOVES) return null;
  let game = newGame(seed);
  for (const move of moves) {
    if (!Array.isArray(move) || move.length !== 2) return null;
    const [from, to] = move;
    if (!Number.isInteger(from) || !Number.isInteger(to)) return null;
    game = place(game, from, to);
    if (!game) return null;
  }
  return game;
}
