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

export const MAX_MOVES = 512;

export function createGame(difficulty) {
  if (![1, 2, 3].includes(difficulty)) return null;
  const disks = difficulty + 3;
  return {
    difficulty,
    disks,
    minimum_moves: 2 ** disks - 1,
    towers: [Array.from({ length: disks }, (_, i) => disks - i), [], []],
    moves: [],
  };
}

export function solved(game) {
  return game.disks > 0 && game.towers[2].length === game.disks;
}

export function optimal(game) {
  return solved(game) && game.moves.length === game.minimum_moves;
}

export function canMove(game, from, to) {
  if (
    !game ||
    ![0, 1, 2].includes(from) ||
    ![0, 1, 2].includes(to) ||
    from === to ||
    game.moves.length >= MAX_MOVES ||
    solved(game)
  )
    return false;
  const source = game.towers[from];
  const target = game.towers[to];
  return source.length > 0 && (!target.length || source.at(-1) < target.at(-1));
}

// Only mutate a fresh board. Both live input and saved histories use these rules.
function apply(game, from, to) {
  game.towers[to].push(game.towers[from].pop());
  game.moves.push([from, to]);
}

export function move(game, from, to) {
  if (!canMove(game, from, to)) return null;
  const next = {
    ...game,
    towers: game.towers.map((tower) => tower.slice()),
    moves: game.moves.slice(),
  };
  apply(next, from, to);
  return next;
}

export function restoreGame(difficulty, moves) {
  const game = createGame(difficulty);
  if (!game || !Array.isArray(moves) || moves.length > MAX_MOVES) return null;
  for (const pair of moves) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      !canMove(game, pair[0], pair[1])
    )
      return null;
    apply(game, pair[0], pair[1]);
  }
  return game;
}

export function replay(difficulty, moves) {
  const game = restoreGame(difficulty, moves);
  return game && solved(game) ? game : null;
}

// Only a receipt for the submitted round can update records or award a badge.
export function matchesReceipt(payload, result) {
  const game = replay(payload?.difficulty, payload?.moves);
  const detail = result?.detail;
  return !!(
    game &&
    Number.isSafeInteger(payload.session_id) &&
    payload.session_id > 0 &&
    result?.session_id === payload.session_id &&
    result.score === game.difficulty &&
    detail?.won === true &&
    detail.difficulty === game.difficulty &&
    detail.disks === game.disks &&
    detail.minimum_moves === game.minimum_moves &&
    detail.moves === game.moves.length &&
    detail.optimal === optimal(game)
  );
}

export function undo(game) {
  return restoreGame(game.difficulty, game.moves.slice(0, -1));
}
