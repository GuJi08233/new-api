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

import { validSealView } from '../wendao/journey/seal_view';

export const BELL_CHIME_MAX_STEPS = 10;

function validBoard(board) {
  return (
    Array.isArray(board) &&
    board.length === 5 &&
    [0, 1, 2, 3, 4].every(
      (i) => [0, 1, 2].includes(board[i]) && !Object.is(board[i], -0),
    )
  );
}

export function replayBellChime(initial, moves) {
  if (
    !validBoard(initial) ||
    !Array.isArray(moves) ||
    moves.length > BELL_CHIME_MAX_STEPS
  )
    return [];
  const board = [...initial];
  for (const bell of moves) {
    if (!Number.isInteger(bell) || Object.is(bell, -0) || bell < 0 || bell > 4)
      return [];
    for (const i of [(bell + 4) % 5, bell, (bell + 1) % 5]) {
      board[i] = (board[i] + 1) % 3;
    }
  }
  return board;
}

// 五口钟各多敲一次，盘面不变。先固定第 0 口为零次，由相邻两项递推，
// 再把三组等价次数分别相加。每组都可以通过连敲三次延长手顺。
function solutionLengths(board) {
  for (let second = 0; second < 3; second++) {
    const counts = [0, second];
    for (let i = 1; i < 4; i++) {
      counts.push((8 - board[i] - counts[i - 1] - counts[i]) % 3);
    }
    if (
      (board[4] + counts[3] + counts[4]) % 3 === 2 &&
      (board[0] + counts[4] + second) % 3 === 2
    ) {
      return [0, 1, 2].map((offset) =>
        counts.reduce((sum, n) => sum + ((n + offset) % 3), 0),
      );
    }
  }
  return [];
}

export function bellChimeTier(final, steps, par) {
  if (
    !validBoard(final) ||
    !final.every((tone) => tone === 2) ||
    ![3, 4].includes(par) ||
    !Number.isInteger(steps) ||
    steps < par ||
    steps > par + 6
  )
    return '';
  if (steps === par) return 'supreme';
  return steps <= par + 3 ? 'refined' : 'steady';
}

const distance = (board) => Math.min(...solutionLengths(board));
const rules = {
  validBoard,
  validInitial: (board, par) =>
    validBoard(board) && [3, 4].includes(par) && distance(board) === par,
  distance,
  period: 1,
  limit: BELL_CHIME_MAX_STEPS,
  tier: bellChimeTier,
  validReward: (reward, rank) =>
    reward.rep === rank * 4 && reward.exp === rank * 10,
};

export function validBellChimeView(view, previous) {
  if (!validSealView(view, previous, rules)) return false;
  const report = view.done ? view : view.history;
  return (
    !report ||
    solutionLengths(report.initial).some(
      (n) => report.steps >= n && (report.steps - n) % 3 === 0,
    )
  );
}

export function bellChimeRequest(day, moves) {
  return {
    request_id: `bell:${day}:${moves.join('')}`,
    expected_day: day,
    moves,
  };
}
