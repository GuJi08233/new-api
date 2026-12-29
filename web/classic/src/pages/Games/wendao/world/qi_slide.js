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

// Daily games keep validated replies across renders and offline
// retries. Copy only JSON data properties, including dense array slots. Never
// carry getters, prototype defaults or mutable network objects into React.
const snapshots = new WeakSet();
export function dailyPuzzleSnapshot(
  source,
  { maxDepth = 3, maxKeys = 10, maxFields = 96 } = {},
) {
  if (!source || typeof source !== 'object') return null;
  if (snapshots.has(source)) return source;
  // Bound both individual containers and the whole tree before copying.
  let budget = maxFields;
  const copies = new WeakMap();
  function copy(value, depth) {
    if (
      value === null ||
      ['string', 'number', 'boolean'].includes(typeof value)
    )
      return value;
    if (typeof value !== 'object' || depth > maxDepth)
      throw Error('Invalid puzzle field');
    if (copies.has(value)) {
      const previous = copies.get(value);
      if (!previous) throw Error('Circular puzzle data');
      return previous;
    }
    copies.set(value, null);
    const list = Array.isArray(value);
    const keys = Reflect.ownKeys(value);
    budget -= keys.length;
    if (budget < 0 || keys.length > maxKeys) throw Error('Oversized puzzle');
    const result = list ? [] : Object.create(null);
    if (list) {
      const length = Object.getOwnPropertyDescriptor(value, 'length');
      if (
        !length ||
        !Object.hasOwn(length, 'value') ||
        length.value !== keys.length - 1
      )
        throw Error('Sparse board');
    }
    for (let i = 0; i < keys.length - Number(list); i++) {
      const key = list ? String(i) : keys[i];
      const field = Object.getOwnPropertyDescriptor(value, key);
      if (
        typeof key !== 'string' ||
        !field?.enumerable ||
        !Object.hasOwn(field, 'value')
      )
        throw Error('Invalid puzzle property');
      result[key] = copy(field.value, depth + 1);
    }
    copies.set(value, result);
    snapshots.add(result);
    return Object.freeze(result);
  }
  try {
    return copy(source, 0);
  } catch {
    return null;
  }
}

// Only normalized records have fields. Arrays and scalars still inherit
// properties from Object.prototype, even after the JSON copy.
export const isPuzzleRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const unreadable = Symbol('unreadable');
export function ownPuzzleField(source, key) {
  if (!source || typeof source !== 'object') return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    if (!descriptor) return undefined;
    return Object.hasOwn(descriptor, 'value') ? descriptor.value : unreadable;
  } catch {
    return unreadable;
  }
}

export function isPuzzleUnauthorized(error) {
  return ownPuzzleField(ownPuzzleField(error, 'response'), 'status') === 401;
}

// Keep the shared seal's request lock, abort signal, 401 handling and GET
// reconciliation. Only the result and replay flag belong to these games.
export function dailyPuzzleTransport(
  get,
  post,
  result,
  snapshot = dailyPuzzleSnapshot,
) {
  async function request(submitting, url, payload, config, active) {
    if (submitting && !payload) return null;
    let response;
    try {
      const send = submitting ? post : get;
      response = await send(url, payload, config, active);
    } catch (error) {
      if (config.signal.aborted) return;
      // Only a confirmed HTTP 401 expires the session. Unknown POST
      // outcomes must still reach the shared seal's GET reconciliation.
      return isPuzzleUnauthorized(error)
        ? { __proto__: null, auth: true }
        : null;
    }
    if (config.signal.aborted) return;
    const auth = ownPuzzleField(response, 'auth');
    if (auth === true) return { __proto__: null, auth: true };
    if (auth !== undefined && auth !== false) return null;
    const data = ownPuzzleField(response, 'data');
    if (!submitting) return { __proto__: null, data: snapshot(data) };
    const replayed = ownPuzzleField(data, 'replayed');
    if (replayed !== undefined && typeof replayed !== 'boolean') return null;
    return {
      __proto__: null,
      data: {
        __proto__: null,
        replayed,
        [result]: snapshot(ownPuzzleField(data, result)),
      },
    };
  }
  return {
    get: (url, t, config, active) => request(false, url, t, config, active),
    post: (url, body, config, active) =>
      request(true, url, body, config, active),
  };
}

const goal = [1, 2, 3, 4, 5, 6, 7, 8, 0];
const isTileIndex = (n) =>
  Number.isInteger(n) && n >= 0 && n <= 8 && !Object.is(n, -0);
export const qiSlideAdjacent = [
  [1, 3],
  [0, 2, 4],
  [1, 5],
  [0, 4, 6],
  [1, 3, 5, 7],
  [2, 4, 8],
  [3, 7],
  [4, 6, 8],
  [5, 7],
];

export function qiSlideSolved(board) {
  board = dailyPuzzleSnapshot(board);
  return (
    Array.isArray(board) &&
    board.length === goal.length &&
    goal.every((value, index) => Object.is(board[index], value))
  );
}

// 和服务端一样只缓存从终盘可达的 0..8 步盘面。折叠时不建表，
// 无解、超出步数的盘面也无需遍历整个状态空间。
let distances;
export function qiSlideDistance(initial) {
  initial = dailyPuzzleSnapshot(initial);
  if (
    !Array.isArray(initial) ||
    initial.length !== goal.length ||
    !initial.every(isTileIndex)
  )
    return -1;
  if (!distances) {
    distances = new Map([[goal.join(''), 0]]);
    const queue = [goal];
    for (const board of queue) {
      const depth = distances.get(board.join(''));
      if (depth === 8) break;
      const blank = board.indexOf(0);
      for (const move of qiSlideAdjacent[blank]) {
        const next = board.slice();
        [next[blank], next[move]] = [next[move], next[blank]];
        const key = next.join('');
        if (distances.has(key)) continue;
        distances.set(key, depth + 1);
        queue.push(next);
      }
    }
  }
  return distances.get(initial.join('')) ?? -1;
}

export function replayQiSlide(initial, moves) {
  initial = dailyPuzzleSnapshot(initial);
  moves = dailyPuzzleSnapshot(moves);
  if (!Array.isArray(moves) || moves.length > 8 || qiSlideDistance(initial) < 4)
    return null;
  const board = initial.slice();
  let blank = board.indexOf(0);
  for (const move of moves) {
    if (!isTileIndex(move) || !qiSlideAdjacent[blank].includes(move))
      return null;
    [board[blank], board[move]] = [board[move], board[blank]];
    blank = move;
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

export function validQiSlideView(view, previous, moves) {
  view = dailyPuzzleSnapshot(view);
  if (previous != null) {
    previous = dailyPuzzleSnapshot(previous);
    if (!validQiSlideView(previous)) return false;
  }
  if (
    !isPuzzleRecord(view) ||
    typeof view.day !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(view.day) ||
    Object.keys(view).some((key) => !fields.has(key))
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
    !Number.isSafeInteger(par) ||
    par < 4 ||
    par > 8 ||
    qiSlideDistance(initial) !== par ||
    !Number.isSafeInteger(solves) ||
    solves < 0 ||
    Object.is(solves, -0) ||
    typeof done !== 'boolean' ||
    (full !== undefined && typeof full !== 'boolean')
  )
    return false;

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
    moves = dailyPuzzleSnapshot(moves);
    const board = replayQiSlide(initial, moves);
    if (
      elapsed !== 0 ||
      previous.done ||
      previous.full ||
      !done ||
      !Array.isArray(moves) ||
      moves.length !== par ||
      steps !== moves.length ||
      !qiSlideSolved(board)
    )
      return false;
  }
  if (done) {
    return (
      !full &&
      solves > 0 &&
      history === undefined &&
      steps === par &&
      qiSlideSolved(final) &&
      isPuzzleRecord(reward) &&
      reward.exp === 10 &&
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
    isPuzzleRecord(history) &&
    history.done === true &&
    history.solves === solves &&
    validQiSlideView(history, elapsed === 0 ? previous.history : previous) &&
    date - Date.parse(history.day) === 86400000
  );
}

export function qiSlideRequest(day, moves) {
  moves = dailyPuzzleSnapshot(moves);
  if (
    !Array.isArray(moves) ||
    moves.length < 4 ||
    moves.length > 8 ||
    !moves.every(isTileIndex)
  )
    return null;
  return {
    request_id: `qi-slide:${day}:${moves.join('')}`,
    expected_day: day,
    moves,
  };
}

export const qiSlidePuzzle = {
  slug: 'qi-slide',
  submitPath: '/solve',
  result: 'qi_slide_result',
  request: qiSlideRequest,
  validate: validQiSlideView,
  validateSubmission: validQiSlideView,
};
