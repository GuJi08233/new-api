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

// The IDs, draw sequence and scoring are the replay protocol in pkg/blockblast.
export const SIZE = 8;
export const MAX_MOVES = 8192;
export const MAX_MOVES_PER_SECOND = 4;
export const MAX_MULTIPLIER = 5;
export const ALL_CLEAR_BONUS = 500;
const LINE_POINTS = [0, 100, 300, 600, 1000, 2000, 4000];

// ID 0 means a spent slot. Offsets use a fixed 8-cell stride.
export const SHAPES = [
  '',
  '#',
  '##',
  '#/#',
  '###',
  '#/#/#',
  '####',
  '#/#/#/#',
  '#####',
  '#/#/#/#/#',
  '##/##',
  '###/###/###',
  '#./##',
  '##/.#',
  '.#/##',
  '#./#./##',
  '.#/.#/##',
  '###/.#.',
  '##./.##',
  '.##/##.',
].map((pattern) => {
  const rows = pattern.split('/');
  const cells = [];
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      if (row[c] === '#') cells.push(r * SIZE + c);
    }
  });
  return { width: rows[0].length, height: rows.length, cells };
});

function fits(board, id, row, col) {
  const shape = SHAPES[id];
  if (
    !id ||
    row < 0 ||
    col < 0 ||
    row + shape.height > SIZE ||
    col + shape.width > SIZE
  )
    return false;
  return shape.cells.every((offset) => board[row * SIZE + col + offset] === 0);
}

export function firstFit(board, id) {
  if (!id) return -1;
  for (let i = 0; i < board.length; i++) {
    if (fits(board, id, Math.floor(i / SIZE), i % SIZE)) return i;
  }
  return -1;
}

function hasMove(game) {
  return game.hand.some((id) => firstFit(game.board, id) >= 0);
}

// Only deal into a new state. Mulberry32 uses unsigned wraparound like Go.
function deal(game) {
  const draw = (n) => {
    game.rng = (game.rng + 0x6d2b79f5) >>> 0;
    let t = game.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
  game.hand = Array.from({ length: 3 }, () => 1 + draw(SHAPES.length - 1));
  if (hasMove(game)) return;
  const legal = [];
  for (let id = 1; id < SHAPES.length; id++) {
    if (firstFit(game.board, id) >= 0) legal.push(id);
  }
  if (!legal.length) {
    game.over = true;
    return;
  }
  game.hand[draw(3)] = legal[draw(legal.length)];
}

export function newGame(seed) {
  const game = {
    rng: seed >>> 0,
    board: Array(SIZE * SIZE).fill(0),
    score: 0,
    moves: 0,
    lines: 0,
    combo: 0,
    bestCombo: 0,
    allClears: 0,
    over: false,
  };
  deal(game);
  return game;
}

// Preview and placement share a single simulation. Identify both axes before
// removing any cells, so crossings count twice but disappear only once.
export function preview(game, slot, row, col) {
  if (
    game.over ||
    game.moves >= MAX_MOVES ||
    !Number.isInteger(slot) ||
    !Number.isInteger(row) ||
    !Number.isInteger(col) ||
    slot < 0 ||
    slot >= 3
  )
    return null;
  const id = game.hand[slot];
  if (!fits(game.board, id, row, col)) return null;
  const cells = SHAPES[id].cells.map((offset) => row * SIZE + col + offset);
  const board = game.board.slice();
  for (const i of cells) board[i] = id;
  const rows = Array(SIZE).fill(0);
  const cols = Array(SIZE).fill(0);
  board.forEach((value, i) => {
    if (value) {
      rows[Math.floor(i / SIZE)]++;
      cols[i % SIZE]++;
    }
  });
  const lines =
    rows.filter((n) => n === SIZE).length +
    cols.filter((n) => n === SIZE).length;
  const cleared = new Set();
  if (lines) {
    for (let i = 0; i < board.length; i++) {
      if (rows[Math.floor(i / SIZE)] === SIZE || cols[i % SIZE] === SIZE) {
        board[i] = 0;
        cleared.add(i);
      }
    }
  }
  const allClear = lines > 0 && !board.some(Boolean);
  const combo = lines ? game.combo + 1 : 0;
  const points =
    cells.length * 10 +
    LINE_POINTS[lines] * Math.min(combo, MAX_MULTIPLIER) +
    (allClear ? ALL_CLEAR_BONUS : 0);
  return { board, id, cells, cleared, lines, allClear, combo, points };
}

export function place(game, slot, row, col) {
  const step = preview(game, slot, row, col);
  if (!step) return null;
  const { board, ...last } = step;
  const next = {
    ...game,
    board,
    hand: game.hand.slice(),
    last,
    moves: game.moves + 1,
    score: game.score + last.points,
    lines: game.lines + last.lines,
    combo: last.combo,
    bestCombo: Math.max(game.bestCombo, last.combo),
    allClears: game.allClears + Number(last.allClear),
  };
  next.hand[slot] = 0;
  if (next.hand.some(Boolean)) next.over = !hasMove(next);
  else deal(next);
  return next;
}

export function replay(seed, moves) {
  if (!Array.isArray(moves) || moves.length > MAX_MOVES) return null;
  let game = newGame(seed);
  for (const move of moves) {
    if (!move) return null;
    game = place(game, move.slot, move.row, move.col);
    if (!game) return null;
  }
  return game;
}
