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

import { sealSnapshot, validSealDay, validSealView } from './seal_view';

export const towerSealLimit = 16;
const lines = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export function towerSealSums(board) {
  return lines.map(([a, b, c]) => board[a] + board[b] + board[c]);
}

function validMoves(swaps) {
  return (
    Array.isArray(swaps) &&
    swaps.length <= towerSealLimit &&
    swaps.every(
      (move) =>
        Array.isArray(move) &&
        move.length === 2 &&
        move[0] !== move[1] &&
        move.every((i) => Number.isInteger(i) && i >= 0 && i <= 8),
    )
  );
}

export function replayTowerSeal(initial, swaps) {
  [initial, swaps] = sealSnapshot([initial, swaps]) ?? [];
  if (!validBoard(initial) || !validMoves(swaps)) return [];
  const board = [...initial];
  for (const [a, b] of swaps) [board[a], board[b]] = [board[b], board[a]];
  return board;
}

export function towerSealTier(board, steps, par) {
  if (!towerSealSums(board).every((n) => n === 15)) return 'steady';
  if (steps <= par) return 'supreme';
  return steps <= par + 2 ? 'refined' : 'steady';
}

function validBoard(board) {
  return (
    Array.isArray(board) &&
    board.length === 9 &&
    new Set(board).size === 9 &&
    board.every((n) => Number.isInteger(n) && n >= 1 && n <= 9)
  );
}

// 两个排列之间的最少对调数等于格数减去置换环数。
function distance(start, end) {
  const seen = new Set();
  let swaps = 9;
  for (let i = 0; i < 9; i++) {
    if (seen.has(i)) continue;
    swaps--;
    for (let j = i; !seen.has(j); j = start.indexOf(end[j])) seen.add(j);
  }
  return swaps;
}

function validInitial(board, par) {
  if (
    !validBoard(board) ||
    ![3, 4, 5].includes(par) ||
    towerSealSums(board).filter((n) => n !== 15).length < 4
  )
    return false;
  // 洛书四角为偶数，对角互补。只校验服务端步数，不保留解法。
  let best = 9;
  for (const a of [2, 4, 6, 8]) {
    for (const b of [2, 4, 6, 8]) {
      if (a === b || a + b === 10) continue;
      best = Math.min(
        best,
        distance(board, [
          a,
          15 - a - b,
          b,
          5 + b - a,
          5,
          5 + a - b,
          10 - b,
          a + b - 5,
          10 - a,
        ]),
      );
    }
  }
  return par === best;
}

const rules = {
  validBoard,
  validInitial,
  distance,
  period: 2,
  limit: towerSealLimit,
  tier: towerSealTier,
};

export function validTowerSealView(view, previous) {
  return validSealView(view, previous, rules);
}

export function towerSealRequest(day, swaps) {
  swaps = sealSnapshot(swaps);
  if (!validSealDay(day) || !validMoves(swaps)) return null;
  return Object.freeze({
    request_id: 'tower:' + day + ':' + swaps.flat().join(''),
    expected_day: day,
    swaps,
  });
}
