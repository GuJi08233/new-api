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

// The initial vacancies are fixed. Each opening has a full solution in the
// shared Go fixtures. Neither the client nor the server needs a solver at runtime.
export const LEVELS = [
  { difficulty: 1, widths: [3, 3, 7, 7, 7, 3, 3], vacancy: 24 },
  { difficulty: 2, widths: [3, 5, 7, 7, 7, 5, 3], vacancy: 10 },
  { difficulty: 3, widths: [1, 3, 5, 7, 9, 7, 5, 3, 1], vacancy: 22 },
];

export const OUTSIDE = -1;
export const EMPTY = 0;
export const PEG = 1;

export function createGame(difficulty) {
  const level = LEVELS.find((entry) => entry.difficulty === difficulty);
  if (!level) return null;
  const { widths, vacancy } = level;
  const size = widths.length;
  const board = Array(size * size).fill(OUTSIDE);
  for (const [row, width] of widths.entries()) {
    const start = row * size + (size - width) / 2;
    board.fill(PEG, start, start + width);
  }
  board[vacancy] = EMPTY;
  return { difficulty, size, board, jumps: [] };
}

// Positions use indices in the full square, including the outside corners.
export function canJump(game, from, to) {
  const { board, size } = game || {};
  const level = LEVELS.find(
    ({ difficulty }) => difficulty === game?.difficulty,
  );
  if (
    !Array.isArray(board) ||
    !level ||
    !Number.isInteger(size) ||
    size <= 0 ||
    size !== level.widths.length ||
    board.length !== size * size ||
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to < 0 ||
    from >= board.length ||
    to >= board.length ||
    board[from] === OUTSIDE ||
    board[to] === OUTSIDE
  )
    return false;
  const isHole = (index) => {
    const row = Math.floor(index / size);
    const margin = (size - level.widths[row]) / 2;
    return index % size >= margin && index % size < size - margin;
  };
  if (!isHole(from) || !isHole(to)) return false;
  const dx = Math.abs((from % size) - (to % size));
  const dy = Math.abs(Math.floor(from / size) - Math.floor(to / size));
  if (!((dx === 2 && dy === 0) || (dx === 0 && dy === 2))) return false;
  const middle = (from + to) / 2;
  if (!isHole(middle)) return false;
  return (
    board[middle] !== OUTSIDE &&
    board[from] === PEG &&
    board[middle] === PEG &&
    board[to] === EMPTY
  );
}

export function availableJumps(game) {
  const { size, board } = game || {};
  if (
    !Array.isArray(board) ||
    !Number.isInteger(size) ||
    size <= 0 ||
    board.length !== size * size
  )
    return [];
  const offsets = [-2 * size, -2, 2, 2 * size];
  const moves = [];
  for (const [from, cell] of board.entries()) {
    if (cell !== PEG) continue;
    for (const delta of offsets) {
      const to = from + delta;
      if (canJump(game, from, to)) moves.push([from, to]);
    }
  }
  return moves;
}

export function jump(game, from, to) {
  if (!canJump(game, from, to)) return game;
  const board = game.board.slice();
  board[from] = EMPTY;
  board[(from + to) / 2] = EMPTY;
  board[to] = PEG;
  return { ...game, board, jumps: [...game.jumps, [from, to]] };
}

export function undo(game) {
  if (!game.jumps.length) return game;
  const [from, to] = game.jumps.at(-1);
  const board = game.board.slice();
  board[from] = PEG;
  board[(from + to) / 2] = PEG;
  board[to] = EMPTY;
  return { ...game, board, jumps: game.jumps.slice(0, -1) };
}

export function remaining(game) {
  return game.board.filter((cell) => cell === PEG).length;
}

export function replay(difficulty, jumps) {
  let game = createGame(difficulty);
  if (!game || !Array.isArray(jumps) || jumps.length !== remaining(game) - 1)
    return null;
  for (const move of jumps) {
    if (!Array.isArray(move) || move.length !== 2) return null;
    const next = jump(game, ...move);
    if (next === game) return null;
    game = next;
  }
  return remaining(game) === 1 ? game : null;
}
