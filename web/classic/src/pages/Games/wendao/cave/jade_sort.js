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

const goal = [1, 2, 3, 4, 5];

function validBoard(board) {
  return (
    Array.isArray(board) &&
    board.length === goal.length &&
    goal.every((n) => board.includes(n))
  );
}

// 相邻交换只改变一对玉简的相对顺序，逆序数就是还需的最少步数。
export function jadeSortInversions(board) {
  let count = 0;
  for (let i = 0; i < board.length; i++) {
    for (let j = i + 1; j < board.length; j++) {
      if (board[i] > board[j]) count++;
    }
  }
  return count;
}

export function replayJadeSort(initial, swaps) {
  if (!validBoard(initial) || !Array.isArray(swaps) || swaps.length > 10)
    return null;
  const board = initial.slice();
  for (const i of swaps) {
    if (!Number.isInteger(i) || i < 0 || i > 3 || Object.is(i, -0)) return null;
    [board[i], board[i + 1]] = [board[i + 1], board[i]];
  }
  return board;
}

const fields = new Set([
  'day',
  'initial',
  'par',
  'solves',
  'done',
  'full',
  'steps',
  'final',
  'reward',
  'history',
]);

export function validJadeSortView(view, previous, swaps) {
  if (
    typeof view?.day !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(view.day) ||
    Object.keys(view).some((k) => !fields.has(k))
  )
    return false;
  const {
    day,
    initial,
    par,
    solves,
    done,
    full,
    steps,
    final,
    reward,
    history,
  } = view;
  const date = Date.parse(day);
  if (
    !Number.isFinite(date) ||
    new Date(date).toISOString().slice(0, 10) !== day ||
    !validBoard(initial) ||
    par !== jadeSortInversions(initial) ||
    par < 4 ||
    !Number.isSafeInteger(solves) ||
    solves < 0 ||
    Object.is(solves, -0) ||
    typeof done !== 'boolean' ||
    (full !== undefined && typeof full !== 'boolean')
  )
    return false;

  // 同日不能换题或撤销实收，跨日每个 UTC 日至多新增一次。
  const elapsed = previous
    ? (date - Date.parse(previous.day)) / 86400000
    : null;
  if (elapsed === 0) {
    if (
      initial.join() !== previous.initial.join() ||
      (previous.done && !done) ||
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
  if (
    swaps !== undefined &&
    (elapsed !== 0 ||
      !done ||
      swaps?.length !== par ||
      replayJadeSort(initial, swaps)?.join() !== goal.join())
  )
    return false;

  if (done) {
    return (
      !full &&
      solves > 0 &&
      history === undefined &&
      steps === par &&
      validBoard(final) &&
      final.join() === goal.join() &&
      reward?.exp === 10 &&
      Object.keys(reward).length === 1
    );
  }
  if (steps !== undefined || final !== undefined || reward !== undefined)
    return false;
  if (history === undefined) {
    return (
      !previous ||
      elapsed === 0 ||
      solves - previous.solves <= elapsed - 1 - Number(previous.done)
    );
  }
  return (
    history?.done === true &&
    history.solves === solves &&
    validJadeSortView(history, elapsed === 0 ? previous.history : previous) &&
    date - Date.parse(history.day) === 86400000
  );
}

export function jadeSortRequest(day, swaps) {
  return {
    request_id: `jade:${day}:${swaps.join('')}`,
    expected_day: day,
    swaps,
  };
}

export const jadeSortPuzzle = {
  slug: 'jade-sort',
  submitPath: '/solve',
  result: 'jade_sort_result',
  request: jadeSortRequest,
  validate: validJadeSortView,
  validateSubmission: validJadeSortView,
};
