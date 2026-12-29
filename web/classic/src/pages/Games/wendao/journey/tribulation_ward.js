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

export const wardLimit = 16;
export const sealTargets = [
  [0, 1],
  [1, 2],
  [2, 3],
  [0, 1, 3],
];

function validMoves(moves) {
  return (
    Array.isArray(moves) &&
    moves.length <= wardLimit &&
    moves.every((move) => Number.isInteger(move) && move >= 0 && move < 4)
  );
}

export function replayWard(initial, moves) {
  [initial, moves] = sealSnapshot([initial, moves]) ?? [];
  if (!validPhases(initial) || !validMoves(moves)) return [];
  const phases = [...initial];
  for (const seal of moves) {
    for (const gate of sealTargets[seal]) phases[gate] = (phases[gate] + 1) % 4;
  }
  return phases;
}

export function wardTier(phases, steps, par) {
  if (phases.some(Boolean)) return 'steady';
  if (steps <= par) return 'supreme';
  return steps <= par + 4 ? 'refined' : 'steady';
}

const validPhases = (values) =>
  Array.isArray(values) &&
  values.length === 4 &&
  values.every((n) => Number.isInteger(n) && n >= 0 && n < 4);

// 四个相位差决定每枚镇印的次数模 4，实际步数只能在最短距离上加整轮。
function wardDistance(initial, final = [0, 0, 0, 0]) {
  const [east, south, west, north] = initial.map(
    (n, i) => (final[i] - n + 4) % 4,
  );
  const kun = (south - east + 4) % 4;
  const zhen = (west - kun + 4) % 4;
  const xun = (north - zhen + 4) % 4;
  const qian = (east - xun + 4) % 4;
  return qian + kun + zhen + xun;
}

const wardRules = {
  validInitial: (initial, par) =>
    validPhases(initial) &&
    par === wardDistance(initial) &&
    par >= 3 &&
    par <= 6,
  validBoard: validPhases,
  distance: wardDistance,
  period: 4,
  limit: wardLimit,
  tier: wardTier,
};

export function validWardView(view, previous) {
  return validSealView(view, previous, wardRules);
}

export function wardRequest(day, moves) {
  moves = sealSnapshot(moves);
  if (!validSealDay(day) || !validMoves(moves)) return null;
  return Object.freeze({
    request_id: 'ward:' + day + ':' + moves.join(''),
    expected_day: day,
    moves,
  });
}
