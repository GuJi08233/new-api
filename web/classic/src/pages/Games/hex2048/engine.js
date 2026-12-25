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

// Replay contract shared with pkg/hex2048. Rows run top to bottom, q increases to the right.
export const RADIUS = 2;
export const MAX_MOVES = 50000;
export const MAX_MOVES_PER_SECOND = 12;
export const CELLS = [];
for (let r = -RADIUS; r <= RADIUS; r++) {
  for (let q = -RADIUS; q <= RADIUS; q++) {
    if (Math.abs(q + r) <= RADIUS) CELLS.push({ q, r });
  }
}

// Up-left, up-right, left, right, down-left, down-right.
// Start each line at its leading edge and walk back along the axis.
const STEPS = [
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
];
const indexOf = (q, r) => CELLS.findIndex((c) => c.q === q && c.r === r);
const LINES = STEPS.map(([dq, dr]) => {
  const lines = [];
  for (const cell of CELLS) {
    let { q, r } = cell;
    if (indexOf(q + dq, r + dr) !== -1) continue;
    const line = [];
    let index = indexOf(q, r);
    while (index !== -1) {
      line.push(index);
      q -= dq;
      r -= dr;
      index = indexOf(q, r);
    }
    lines.push(line);
  }
  return lines;
});

function random(game) {
  game.rng = (game.rng + 0x6d2b79f5) >>> 0;
  let t = game.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

function spawn(game) {
  const free = [];
  game.board.forEach((tile, i) => {
    if (!tile) free.push(i);
  });
  const cell = free[random(game) % free.length];
  game.board[cell] = random(game) % 10 === 0 ? 4 : 2;
  game.maxTile = Math.max(...game.board);
  return cell;
}

export function newGame(seed) {
  const game = {
    rng: seed >>> 0,
    board: Array(CELLS.length).fill(0),
    score: 0,
    moves: 0,
    over: false,
  };
  spawn(game);
  spawn(game);
  return game;
}

function canMove(board) {
  if (board.includes(0)) return true;
  return LINES.slice(0, 3).some((axis) =>
    axis.some((line) =>
      line.some((cell, i) => i > 0 && board[cell] === board[line[i - 1]]),
    ),
  );
}

// Retain the source indices of each output tile for the slide and merge animation.
// Blocked directions return the original state without consuming the next draw.
export function move(game, dir) {
  if (
    game.over ||
    game.moves >= MAX_MOVES ||
    !Number.isInteger(dir) ||
    !LINES[dir]
  )
    return game;
  const board = Array(CELLS.length).fill(0);
  const origins = [];
  let gain = 0;
  for (const line of LINES[dir]) {
    const tiles = line.filter((i) => game.board[i]);
    let target = 0;
    for (let i = 0; i < tiles.length; i++) {
      const to = line[target++];
      const from = tiles[i];
      board[to] = game.board[from];
      origins[to] = [from];
      if (i + 1 < tiles.length && board[to] === game.board[tiles[i + 1]]) {
        origins[to].push(tiles[++i]);
        board[to] *= 2;
        gain += board[to];
      }
    }
  }
  if (board.every((tile, i) => tile === game.board[i])) return game;
  const next = {
    rng: game.rng,
    board,
    moves: game.moves + 1,
    score: game.score + gain,
    last: { origins, gain },
  };
  next.last.spawned = spawn(next);
  next.over = !canMove(board);
  return next;
}

export function replay(seed, moves) {
  if (typeof moves !== 'string' || moves.length > MAX_MOVES) return null;
  let game = newGame(seed);
  for (const code of moves) {
    if (game.over || code < '0' || code > '5') return null;
    game = move(game, Number(code));
  }
  return game;
}
