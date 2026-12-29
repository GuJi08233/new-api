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
import {
  sealSnapshot,
  validSealDay,
  validSealView,
  sealRecord,
} from '../wendao/journey/seal_view';

export const ARRAY_ALIGN_MAX_STEPS = 10;

export const ARRAY_ALIGN_LEVERS = [
  { key: 'tian', delta: [1, 1, 0] },
  { key: 'di', delta: [0, 1, 1] },
  { key: 'ren', delta: [1, 0, 2] },
];

export const ARRAY_ALIGN_TRIGRAMS = [
  '☰',
  '☱',
  '☲',
  '☳',
  '☴',
  '☵',
  '☶',
  '☷',
];

function validBoard(board) {
  return (
    Array.isArray(board) &&
    board.length === 3 &&
    [0, 1, 2].every(
      (i) => Number.isInteger(board[i]) && board[i] >= 0 && board[i] < 8,
    )
  );
}

function validMoves(moves) {
  return (
    Array.isArray(moves) &&
    moves.length <= ARRAY_ALIGN_MAX_STEPS &&
    moves.every(
      (move) =>
        sealRecord(move) &&
        Object.keys(move).length === 2 &&
        Number.isInteger(move.lever) &&
        move.lever >= 0 &&
        move.lever < ARRAY_ALIGN_LEVERS.length &&
        (move.dir === 1 || move.dir === -1),
    )
  );
}

export function replayArrayAlign(initial, moves) {
  [initial, moves] = sealSnapshot([initial, moves]) ?? [];
  if (!validBoard(initial) || !validMoves(moves)) return [];
  const next = [...initial];
  for (const move of moves) {
    const { lever: index, dir } = move;
    const { delta } = ARRAY_ALIGN_LEVERS[index];
    for (let i = 0; i < 3; i += 1) {
      next[i] = (next[i] + dir * delta[i] + 8) % 8;
    }
  }
  return next;
}

// 三个阵眼的净位移由初盘唯一确定。模 8 下 3 的逆元也是 3。
function distance([outer, middle, inner]) {
  const z = 3 * (middle - outer - inner);
  const x = -outer - z;
  const y = -middle - x;
  let steps = 0;
  for (const offset of [x, y, z]) {
    const n = Math.abs(offset % 8);
    steps += Math.min(n, 8 - n);
  }
  return steps;
}

export function arrayAlignTier(finalState, steps, par) {
  if (
    !validBoard(finalState) ||
    finalState.some(Boolean) ||
    !Number.isInteger(steps) ||
    ![4, 5, 6].includes(par)
  )
    return '';
  if (steps === par) return 'supreme';
  if (steps === par + 2) return 'refined';
  if (steps === par + 4) return 'steady';
  return '';
}

const rules = {
  validBoard,
  validInitial: (board, par) =>
    validBoard(board) && [4, 5, 6].includes(par) && distance(board) === par,
  distance,
  period: 2,
  limit: ARRAY_ALIGN_MAX_STEPS,
  tier: arrayAlignTier,
  validReward: (reward, rank) =>
    reward.rep === rank * 4 && reward.exp === rank * 10,
};

export function validArrayAlignView(view, previous) {
  return validSealView(view, previous, rules);
}

export function arrayAlignRequest(day, moves) {
  moves = sealSnapshot(moves);
  if (!validSealDay(day) || !validMoves(moves) || !moves.length) return null;
  const code = moves
    .map(({ lever, dir }) => `${lever}${dir < 0 ? '-' : '+'}`)
    .join('');
  return Object.freeze({
    request_id: `array:${day}:${code}`,
    expected_day: day,
    moves,
  });
}
