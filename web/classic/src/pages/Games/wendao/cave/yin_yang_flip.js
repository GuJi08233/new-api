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
  sealInputs,
  sealRecord,
  validSealDay,
} from '../journey/seal_view';

// 位 4*r+c 代表第 r 行、第 c 列。每步异或自身和盘内的斜邻，两次点击相互抵消。
const masks = Array.from({ length: 16 }, (_, cell) => {
  let mask = 1 << cell;
  for (const dr of [-1, 1]) {
    for (const dc of [-1, 1]) {
      const r = Math.floor(cell / 4) + dr;
      const c = (cell % 4) + dc;
      if (r >= 0 && r < 4 && c >= 0 && c < 4) mask |= 1 << (4 * r + c);
    }
  }
  return mask;
});

function validBoard(initial) {
  return (
    Array.isArray(initial) &&
    initial.length === 16 &&
    masks.every((_, i) => Object.is(initial[i], 0) || initial[i] === 1)
  );
}

function flipMask(moves) {
  if (!Array.isArray(moves) || moves.length > 16) return null;
  let changed = 0;
  let seen = 0;
  for (const pair of moves) {
    if (!Array.isArray(pair) || pair.length !== 2) return null;
    for (const n of pair) {
      if (!Number.isInteger(n) || Object.is(n, -0) || n < 0 || n > 3)
        return null;
    }
    const cell = pair[0] * 4 + pair[1];
    if (seen & (1 << cell)) return null;
    seen |= 1 << cell;
    changed ^= masks[cell];
  }
  return changed;
}

export function replayYinYangFlip(initial, moves) {
  [initial, moves] = sealSnapshot([initial, moves]) ?? [];
  const changed = flipMask(moves);
  if (!validBoard(initial) || changed === null) return [];
  return initial.map((value, i) => value ^ ((changed >> i) & 1));
}

// 斜翻不跨棋盘黑白两色。每色只有 8 格，分别枚举 256 种子集，
// 只保留可达步数，校验初盘难度与战报（允许非最短解）。
function solutionLengths(initial) {
  let lengths = [0];
  for (const color of [0, 1]) {
    let target = 0;
    const flips = [0];
    const counts = [0];
    for (let i = 0; i < 16; i++) {
      if ((Math.floor(i / 4) + i) % 2 !== color) continue;
      if (initial[i] === 0) target |= 1 << i;
      const size = flips.length;
      for (let j = 0; j < size; j++) {
        flips.push(flips[j] ^ masks[i]);
        counts.push(counts[j] + 1);
      }
    }
    const next = [];
    for (let i = 0; i < flips.length; i++) {
      if (flips[i] === target) {
        for (const n of lengths) next.push(n + counts[i]);
      }
    }
    lengths = next;
  }
  return lengths;
}

const fields = new Set([
  'day',
  'initial',
  'done',
  'full',
  'solves',
  'steps',
  'reward',
  'history',
]);

export function validYinYangFlipView(view, previous, moves) {
  [view, previous, moves] = sealInputs(view, previous, moves);
  if (
    !sealRecord(view) ||
    !validSealDay(view.day) ||
    (previous !== null && !validYinYangFlipView(previous)) ||
    (moves !== undefined && (!previous || previous.done || previous.full)) ||
    Object.keys(view).some((key) => !fields.has(key))
  )
    return false;
  const { day, initial, done, full, solves, steps, reward, history } = view;
  const date = Date.parse(day);
  if (
    !validBoard(initial) ||
    typeof done !== 'boolean' ||
    (full !== undefined && typeof full !== 'boolean') ||
    !Number.isSafeInteger(solves) ||
    solves < 0
  )
    return false;
  const lengths = solutionLengths(initial);
  const shortest = Math.min(...lengths);
  if (shortest < 3 || shortest > 5) return false;

  const elapsed = previous
    ? (date - Date.parse(previous.day)) / 86400000
    : null;
  if (elapsed === 0) {
    if (
      initial.join() !== previous.initial.join() ||
      (previous.done && (!done || steps !== previous.steps)) ||
      (!done && !!history !== !!previous.history) ||
      solves !== previous.solves + Number(done && !previous.done)
    )
      return false;
  } else if (previous) {
    const gained = solves - previous.solves;
    if (
      elapsed < 0 ||
      gained < Number(done) ||
      gained > elapsed - Number(previous.done) + Number(done)
    )
      return false;
  }

  if (moves !== undefined) {
    if (
      elapsed !== 0 ||
      !done ||
      !Array.isArray(moves) ||
      steps !== moves.length
    )
      return false;
    const board = replayYinYangFlip(initial, moves);
    if (board.length !== 16 || board.includes(0)) return false;
  }
  if (done) {
    return (
      !full &&
      solves > 0 &&
      history === undefined &&
      lengths.includes(steps) &&
      sealRecord(reward) &&
      reward.exp === 10 &&
      Object.keys(reward).length === 1
    );
  }
  if (reward !== undefined || steps !== undefined) return false;
  if (history === undefined) {
    return (
      !previous ||
      elapsed === 0 ||
      solves - previous.solves <= elapsed - 1 - Number(previous.done)
    );
  }
  return (
    sealRecord(history) &&
    history.done === true &&
    history.solves === solves &&
    validYinYangFlipView(
      history,
      elapsed === 0 ? previous.history : previous,
    ) &&
    date - Date.parse(history.day) === 86400000
  );
}

export function yinYangFlipRequest(day, moves) {
  moves = sealSnapshot(moves);
  if (!validSealDay(day) || flipMask(moves) === null || !moves.length)
    return null;
  // 固定宽度的单个十六进制数对应一次翻转，保留顺序，重试沿用编号。
  const sequence = moves.map(([r, c]) => (4 * r + c).toString(16)).join('');
  return Object.freeze({
    request_id: `yin-yang:${day}:${sequence}`,
    expected_day: day,
    moves,
  });
}

export const yinYangFlipPuzzle = {
  slug: 'yin-yang-flip',
  submitPath: '/solve',
  result: 'yin_yang_flip_result',
  request: yinYangFlipRequest,
  validate: validYinYangFlipView,
  validateSubmission: validYinYangFlipView,
};
