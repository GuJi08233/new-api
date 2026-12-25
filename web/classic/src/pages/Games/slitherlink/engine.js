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

function cellCount(n, cell, h, v) {
  const left = cell + Math.floor(cell / n);
  return (
    Number(h[cell]) +
    Number(h[cell + n]) +
    Number(v[left]) +
    Number(v[left + 1])
  );
}

// Mirror pkg/slitherlink for shared fixtures. Live games receive only clues.
export function generate(difficulty, seed) {
  if (
    !Number.isInteger(difficulty) ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const n = SIZES[difficulty - 1];
  if (!n) return null;
  const pick = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  const h = Array(n * (n + 1)).fill(false);
  const v = h.slice();
  const inside = Array(n * n).fill(false);
  const used = Array((n + 1) ** 2).fill(false);
  const candidates = [Math.floor((n * n) / 2)];
  const target = Math.floor((n * n * 3) / 5);
  for (let area = 0; area < target && candidates.length; area++) {
    const cell = candidates[pick(candidates.length)];
    inside[cell] = true;
    const left = cell + Math.floor(cell / n);
    h[cell] = !h[cell];
    h[cell + n] = !h[cell + n];
    v[left] = !v[left];
    v[left + 1] = !v[left + 1];
    for (const vertex of [left, left + 1, left + n + 1, left + n + 2]) {
      used[vertex] = true;
    }

    candidates.length = 0;
    for (let i = 0; i < inside.length; i++) {
      if (inside[i]) continue;
      const shared = cellCount(n, i, h, v);
      if (shared !== 1 && shared !== 2) continue;
      const a = i + Math.floor(i / n);
      const corners = [a, a + 1, a + n + 1, a + n + 2].filter((j) => used[j]);
      if (corners.length === shared + 1) candidates.push(i);
    }
  }

  const clues = inside.map((_, i) => cellCount(n, i, h, v));
  const order = inside.map((_, i) => i);
  const blanks = Math.floor((n * n * (difficulty + 1)) / 10);
  for (let i = 0; i < blanks; i++) {
    const j = i + pick(order.length - i);
    [order[i], order[j]] = [order[j], order[i]];
    clues[order[i]] = -1;
  }
  return {
    puzzle: { difficulty, size: n, clues },
    solution: { h_edges: h, v_edges: v },
  };
}

// Use the same edge counts and vertex degrees for rendering and submission.
export function analyze({ size: n, clues }, h, v) {
  const counts = clues.map((_, i) => cellCount(n, i, h, v));
  const vertices = Array.from({ length: (n + 1) ** 2 }, () => []);
  let edges = 0;
  const connect = (a, b) => {
    vertices[a].push(b);
    vertices[b].push(a);
    edges++;
  };
  for (let i = 0; i < h.length; i++) {
    if (h[i]) {
      const a = i + Math.floor(i / n);
      connect(a, a + 1);
    }
    if (v[i]) connect(i, i + n + 1);
  }

  const degrees = vertices.map((adjacent) => adjacent.length);
  const branch = degrees.some((degree) => degree > 2);
  const closed = edges > 0 && !branch && !degrees.includes(1);
  let multiple = false;
  if (closed) {
    const start = degrees.indexOf(2);
    let previous = -1;
    let current = start;
    let length = 0;
    do {
      const [a, b] = vertices[current];
      [previous, current] = [current, previous === a ? b : a];
      length++;
    } while (current !== start);
    multiple = length !== edges;
  }
  const total = clues.filter((clue) => clue !== -1).length;
  const matched = clues.filter((clue, i) => clue === counts[i]).length;
  const excess = clues.some((clue, i) => clue !== -1 && counts[i] > clue);
  return {
    counts,
    degrees,
    edges,
    total,
    matched,
    excess,
    branch,
    multiple,
    solved: closed && !multiple && matched === total,
  };
}

export function validPuzzle(puzzle) {
  const { size: n, difficulty, clues } = puzzle ?? {};
  if (
    !Number.isInteger(n) ||
    !Number.isInteger(difficulty) ||
    n !== SIZES[difficulty - 1] ||
    !Array.isArray(clues) ||
    clues.length !== n * n
  )
    return false;
  for (const clue of clues) {
    if (!Number.isInteger(clue) || clue < -1 || clue > 3) return false;
  }
  return true;
}

export function verify(puzzle, h, v) {
  if (!validPuzzle(puzzle)) return false;
  const n = puzzle.size;
  for (const grid of [h, v]) {
    if (!Array.isArray(grid) || grid.length !== n * (n + 1)) return false;
    for (const edge of grid) {
      if (typeof edge !== 'boolean') return false;
    }
  }
  return analyze(puzzle, h, v).solved;
}
