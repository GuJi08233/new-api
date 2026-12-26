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

export const SIZES = [5, 7, 9];
const PAIRS = [
  [4, 5],
  [6, 7],
  [7, 9],
];

function inRange(x, max) {
  return Number.isInteger(x) && !Object.is(x, -0) && x >= 0 && x <= max;
}

function spiral(n) {
  const order = [];
  for (let lo = 0, hi = n - 1; lo < hi; lo++, hi--) {
    for (let c = lo; c < hi; c++) order.push(lo * n + c);
    for (let r = lo; r < hi; r++) order.push(r * n + hi);
    for (let c = hi; c > lo; c--) order.push(hi * n + c);
    for (let r = hi; r > lo; r--) order.push(r * n + lo);
  }
  order.push(Math.floor((n * n) / 2));
  return order;
}

function adjacent(a, b, n) {
  return (
    Math.abs(Math.floor(a / n) - Math.floor(b / n)) +
      Math.abs((a % n) - (b % n)) ===
    1
  );
}

// Bit m of reachable[i] means the suffix can form m bent paths. Only
// sample cuts whose suffix can still provide all the remaining pairs.
function split(order, n, k, pick) {
  const area = order.length;
  const reachable = new Uint16Array(area + 1);
  const cuts = new Uint32Array(area);
  reachable[area] = 1;
  for (let i = area - 3; i >= 0; i--) {
    let bent = false;
    for (let j = i + 2; j < Math.min(area, i + 2 * n + 3); j++) {
      bent ||= order[j] - order[j - 1] !== order[j - 1] - order[j - 2];
      if (!bent || !reachable[j + 1] || adjacent(order[i], order[j], n))
        continue;
      cuts[i] |= 1 << (j + 1 - i);
      reachable[i] |= reachable[j + 1] << 1;
    }
  }
  if (!(reachable[0] & (1 << k))) return null;
  const paths = [],
    options = [];
  let start = 0;
  for (let left = k; left > 0; left--) {
    options.length = 0;
    for (let length = 3; cuts[start] >> length; length++) {
      if (
        cuts[start] & (1 << length) &&
        reachable[start + length] & (1 << (left - 1))
      )
        options.push(length);
    }
    const length = options[pick(options.length)];
    const path = [];
    for (let i = start; i < start + length; i++)
      path.push([Math.floor(order[i] / n), order[i] % n]);
    paths.push(path);
    start += length;
  }
  return paths;
}

// Mirrors pkg/numberlink. Live games receive public clues from the server.
export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !SIZES[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const pick = (bound) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * bound) / 0x100000000);
  };
  pick(1);
  const n = SIZES[level - 1],
    [min, max] = PAIRS[level - 1];
  const k = min + pick(max - min + 1);
  const order = spiral(n),
    area = order.length;
  const offsets = [-1, 1, -n, n];
  for (let m = 0; m < 2 * area; m++) {
    const end = pick(2) * (area - 1);
    const i = order[end],
      d = pick(4);
    if ((d === 0 && i % n === 0) || (d === 1 && i % n === n - 1)) continue;
    const j = i + offsets[d];
    if (j < 0 || j >= area) continue;
    const at = order.indexOf(j);
    for (
      let a = end === 0 ? 0 : at + 1, b = end === 0 ? at - 1 : area - 1;
      a < b;
      a++, b--
    ) {
      const v = order[a];
      order[a] = order[b];
      order[b] = v;
    }
  }
  const solution = split(order, n, k, pick) ?? split(spiral(n), n, k, pick);
  for (let i = k - 1; i > 0; i--) {
    const j = pick(i + 1);
    [solution[i], solution[j]] = [solution[j], solution[i]];
  }
  const clues = Array.from({ length: n }, () => Array(n).fill(0));
  for (const [i, path] of solution.entries()) {
    for (const [r, c] of [path[0], path.at(-1)]) clues[r][c] = i + 1;
  }
  return { puzzle: { level, size: n, clues }, solution };
}

function pairCount(puzzle) {
  const { level, size: n, clues } = puzzle ?? {};
  if (
    !Number.isInteger(level) ||
    !SIZES.includes(n) ||
    SIZES[level - 1] !== n ||
    !Array.isArray(clues) ||
    clues.length !== n
  )
    return 0;
  const [min, max] = PAIRS[level - 1];
  const first = [],
    counts = new Uint8Array(max + 1);
  let k = 0;
  for (const [r, row] of clues.entries()) {
    if (!Array.isArray(row) || row.length !== n) return 0;
    for (const [c, id] of row.entries()) {
      if (!inRange(id, max)) return 0;
      if (!id) continue;
      if (
        ++counts[id] > 2 ||
        (counts[id] === 2 && adjacent(first[id], r * n + c, n))
      )
        return 0;
      first[id] = r * n + c;
      k = Math.max(k, id);
    }
  }
  if (k < min) return 0;
  for (let id = 1; id <= k; id++) if (counts[id] !== 2) return 0;
  return k;
}

export function validPuzzle(puzzle) {
  return !!pairCount(puzzle);
}

function record(value, count) {
  return (
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    !Array.isArray(value) &&
    Object.keys(value).length === count
  );
}

export function validSession(value) {
  return record(value, 4) && validPuzzle(value);
}

function validCell(cell, n) {
  return (
    Array.isArray(cell) &&
    cell.length === 2 &&
    inRange(cell[0], n - 1) &&
    inRange(cell[1], n - 1)
  );
}

// A live board has one slot per label. A submitted cover may permute
// those slots and reverse any path. Only successive vertices share edges.
function inspect(puzzle, paths, partial) {
  const k = pairCount(puzzle);
  if (!k || !Array.isArray(paths) || paths.length !== k) return null;
  const { size: n, clues } = puzzle;
  const owner = clues.flat();
  const seen = new Uint8Array(n * n);
  const complete = Array(k).fill(false);
  let covered = 2 * k,
    connected = 0;
  for (const [slot, path] of paths.entries()) {
    if (!Array.isArray(path) || path.length > n * n) return null;
    if (!partial && path.length < 3) return null;
    let id = slot + 1,
      previous;
    for (const [i, cell] of path.entries()) {
      if (!validCell(cell, n)) return null;
      const [r, c] = cell,
        index = r * n + c,
        clue = clues[r][c];
      if (seen[index] || (i && !adjacent(previous, index, n))) return null;
      seen[index] = 1;
      previous = index;
      if (!i) {
        if (!clue || (partial && clue !== id)) return null;
        id = clue;
      } else if (clue) {
        if (clue !== id || i !== path.length - 1) return null;
        complete[id - 1] = true;
        connected++;
      } else {
        owner[index] = id;
        covered++;
      }
    }
  }
  return {
    owner,
    complete,
    connected,
    covered,
    solved: connected === k && covered === n * n,
  };
}

export function verify(puzzle, paths) {
  return inspect(puzzle, paths, false)?.solved === true;
}

export function analyze(puzzle, paths) {
  return inspect(puzzle, paths, true);
}

export function initialPaths(puzzle) {
  return Array.from({ length: pairCount(puzzle) }, () => []);
}

// Bind each draft to the exact public clues as well as the session ID.
export function parseDraft(value) {
  if (!record(value, 2)) return null;
  const marks = value.marks;
  const n = marks?.clues?.length;
  if (
    !marks ||
    Object.keys(marks).length !== 2 ||
    !analyze(
      { size: n, level: SIZES.indexOf(n) + 1, clues: marks.clues },
      marks.paths,
    )
  )
    return null;
  return { session_id: value.session_id, marks };
}

export function restorePaths(puzzle, marks) {
  return analyze(puzzle, marks?.paths) &&
    JSON.stringify(marks.clues) === JSON.stringify(puzzle.clues)
    ? marks.paths
    : initialPaths(puzzle);
}

// Pending answers carry no hints. Validate the full geometry against
// their endpoints. Only the server can check the original labels.
export function replayLevel(payload) {
  const paths = payload?.paths;
  if (
    !record(payload, 2) ||
    !Array.isArray(paths) ||
    paths.length < 4 ||
    paths.length > 9
  )
    return 0;
  let area = 0;
  for (const line of paths) {
    if (!Array.isArray(line) || line.length < 3 || line.length > 81) return 0;
    area += line.length;
  }
  const n = Math.sqrt(area),
    level = SIZES.indexOf(n) + 1;
  if (!level) return 0;
  const clues = Array.from({ length: n }, () => Array(n).fill(0));
  for (const [i, path] of paths.entries()) {
    for (const cell of [path[0], path.at(-1)]) {
      if (!validCell(cell, n)) return 0;
      clues[cell[0]][cell[1]] = i + 1;
    }
  }
  return verify({ size: n, level, clues }, paths) ? level : 0;
}

export function validReplay(payload) {
  return !!replayLevel(payload);
}

// Extend from an endpoint or any point on an existing line. Keep the
// prefix on each affected line so no edit can leave an orphaned segment.
export function draw(puzzle, paths, from, to) {
  const { size: n, clues } = puzzle;
  if (
    !inRange(from, n * n - 1) ||
    !inRange(to, n * n - 1) ||
    !adjacent(from, to, n)
  )
    return paths;
  const at = ([r, c]) => r * n + c;
  const start = clues[Math.floor(from / n)][from % n];
  const slot = start
    ? start - 1
    : paths.findIndex((path) => path.some((cell) => at(cell) === from));
  const target = clues[Math.floor(to / n)][to % n];
  if (slot < 0 || (target && target !== slot + 1)) return paths;
  const line = paths[slot];
  const index = line.findIndex((cell) => at(cell) === from);
  const next = paths.slice();
  const point = [Math.floor(to / n), to % n];
  if (index > 0 && at(line[index - 1]) === to) {
    next[slot] = line.slice(0, index);
  } else {
    const prefix = start
      ? [[Math.floor(from / n), from % n]]
      : line.slice(0, index + 1);
    const back = prefix.findIndex((cell) => at(cell) === to);
    next[slot] = back < 0 ? [...prefix, point] : prefix.slice(0, back + 1);
  }
  if (!target) {
    for (const [i, other] of paths.entries()) {
      if (i === slot) continue;
      const hit = other.findIndex((cell) => at(cell) === to);
      if (hit >= 0) next[i] = other.slice(0, hit);
    }
  }
  return next;
}
