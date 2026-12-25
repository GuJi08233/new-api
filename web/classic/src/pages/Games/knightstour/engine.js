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
  { difficulty: 1, size: 5 },
  { difficulty: 2, size: 6 },
  { difficulty: 3, size: 8 },
];

const KNIGHT_MOVES = [
  [2, 1],
  [2, -1],
  [-2, 1],
  [-2, -1],
  [1, 2],
  [1, -2],
  [-1, 2],
  [-1, -2],
];

export function levelOf(difficulty) {
  return LEVELS.find((level) => level.difficulty === difficulty) || null;
}

// Keep the seed-to-opening mapping byte-for-byte equivalent to the Go package.
export function startPosition(difficulty, seed) {
  const level = levelOf(difficulty);
  if (!level || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    return null;
  const index =
    level.size === 5 ? 2 * (seed % 13) : seed % (level.size * level.size);
  return [Math.floor(index / level.size), index % level.size];
}

export function createGame(difficulty, startR, startC) {
  const level = levelOf(difficulty);
  if (arguments.length < 3) {
    const start = startPosition(difficulty, startR === undefined ? 0 : startR);
    if (!start) return null;
    [startR, startC] = start;
  }
  if (!level || !Number.isInteger(startR) || !Number.isInteger(startC))
    return null;
  if (!onBoard(level.size, startR, startC)) return null;
  if (difficulty === 1 && (startR + startC) % 2 !== 0) return null;
  const visited = Array(level.size * level.size).fill(0);
  visited[startR * level.size + startC] = 1;
  return {
    difficulty,
    size: level.size,
    start: [startR, startC],
    current: [startR, startC],
    visited,
    path: [[startR, startC]],
    steps: [],
  };
}

export function isKnightMove(from, to) {
  if (
    !Array.isArray(from) ||
    !Array.isArray(to) ||
    from.length !== 2 ||
    to.length !== 2 ||
    !Number.isInteger(from[0]) ||
    !Number.isInteger(from[1]) ||
    !Number.isInteger(to[0]) ||
    !Number.isInteger(to[1])
  )
    return false;
  const dr = Math.abs(from[0] - to[0]);
  const dc = Math.abs(from[1] - to[1]);
  return (dr === 2 && dc === 1) || (dr === 1 && dc === 2);
}

export function canMove(game, to) {
  if (
    !game ||
    !Array.isArray(game.current) ||
    !Array.isArray(game.visited) ||
    !Array.isArray(to) ||
    to.length !== 2
  )
    return false;
  const [r, c] = to;
  if (!onBoard(game.size, r, c)) return false;
  if (game.visited[r * game.size + c] !== 0) return false;
  return isKnightMove(game.current, to);
}

export function availableMoves(game) {
  if (!game || !Number.isInteger(game.size) || !Array.isArray(game.current))
    return [];
  return KNIGHT_MOVES.map(([dr, dc]) => [
    game.current[0] + dr,
    game.current[1] + dc,
  ]).filter((to) => canMove(game, to));
}

// Warnsdorff's rule favors the square with the fewest onward moves.
// Leave the decision to the player and avoid dead ends when possible.
export function suggestMove(game) {
  let best = null;
  let fewest = Infinity;
  for (const to of availableMoves(game)) {
    const next = move(game, to);
    if (isComplete(next)) return to;
    const count = availableMoves(next).length;
    if (count > 0 && count < fewest) {
      best = to;
      fewest = count;
    }
  }
  return best;
}

export function move(game, to) {
  if (!canMove(game, to)) return game;
  const index = to[0] * game.size + to[1];
  const visited = game.visited.slice();
  visited[index] = game.path.length + 1;
  const path = [...game.path, [...to]];
  return { ...game, current: [...to], visited, path, steps: path.slice(1) };
}

export function undo(game) {
  if (!game?.path || game.path.length <= 1) return game;
  const path = game.path.slice(0, -1);
  const visited = game.visited.slice();
  visited[game.current[0] * game.size + game.current[1]] = 0;
  const current = [...path.at(-1)];
  return { ...game, current, visited, path, steps: path.slice(1) };
}

export function isComplete(game) {
  return !!game?.path && game.path.length === game.size * game.size;
}

export function closedTour(game) {
  return isComplete(game) && isKnightMove(game.current, game.start);
}

export function replay(difficulty, startR, startC, steps) {
  let game = createGame(difficulty, startR, startC);
  if (
    !game ||
    !Array.isArray(steps) ||
    steps.length !== game.size * game.size - 1
  )
    return null;
  for (const step of steps) {
    if (!Array.isArray(step) || step.length !== 2) return null;
    const next = move(game, step);
    if (next === game) return null;
    game = next;
  }
  return isComplete(game) ? game : null;
}

export function onBoard(size, row, col) {
  return (
    Number.isInteger(row) &&
    Number.isInteger(col) &&
    row >= 0 &&
    row < size &&
    col >= 0 &&
    col < size
  );
}

// The server and client both use [row, column] destinations. This helper is
// convenient for rendering and makes accidental index wrapping impossible.
export function positionKey(position) {
  return `${position[0]}:${position[1]}`;
}
