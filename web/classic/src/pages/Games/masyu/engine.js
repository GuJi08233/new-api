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

export const SIZES = [6, 8, 10];

function matrix(rows, cols) {
  return Array.from({ length: rows }, () => Array(cols).fill(0));
}

export function emptyEdges(n) {
  return { h_edges: matrix(n, n - 1), v_edges: matrix(n - 1, n) };
}

function validMatrix(values, rows, cols, max) {
  if (!Array.isArray(values) || values.length !== rows) return false;
  for (const row of values) {
    if (!Array.isArray(row) || row.length !== cols) return false;
    for (const value of row) {
      if (
        !Number.isInteger(value) ||
        value < 0 ||
        Object.is(value, -0) ||
        value > max
      )
        return false;
    }
  }
  return true;
}

export function validPuzzle(p) {
  return (
    Number.isInteger(p?.level) &&
    SIZES.includes(p.size) &&
    SIZES[p.level - 1] === p.size &&
    validMatrix(p.pearls, p.size, p.size, 2) &&
    p.pearls.some((row) => row.some(Boolean))
  );
}

export function validEdges(n, edges, max = 1) {
  return (
    SIZES.includes(n) &&
    validMatrix(edges?.h_edges, n, n - 1, max) &&
    validMatrix(edges?.v_edges, n - 1, n, max)
  );
}

// Use the same sequence of signed side choices and arc replacements as Go.
function growLoop(n, pick) {
  const w = 3 + pick(n - 2),
    h = 3 + pick(n - 2);
  const x = pick(n - w + 1),
    y = pick(n - h + 1);
  const path = [];
  for (let c = x; c < x + w - 1; c++) path.push(y * n + c);
  for (let r = y; r < y + h - 1; r++) path.push(r * n + x + w - 1);
  for (let c = x + w - 1; c > x; c--) path.push((y + h - 1) * n + c);
  for (let r = y + h - 1; r > y; r--) path.push(r * n + x);
  const used = new Set(path);
  const target = Math.floor((n * n * (76 + pick(13))) / 100);
  while (path.length < target) {
    const m = path.length;
    const offset = pick(m),
      side = 1 - 2 * pick(2),
      wide = pick(2) === 1;
    for (let k = 0; k < 2 * m; k++) {
      const i = (offset + Math.floor(k / 2)) % m;
      const a = path[i],
        b = path[(i + 1) % m];
      let delta = k % 2 ? -side : side;
      if (Math.floor(a / n) === Math.floor(b / n)) delta *= n;
      else if (Math.floor((a + delta) / n) !== Math.floor(a / n)) continue;
      const u = a + delta,
        v = b + delta;
      if (
        u < 0 ||
        u >= n * n ||
        v < 0 ||
        v >= n * n ||
        used.has(u) ||
        used.has(v)
      )
        continue;
      const c = path[i + 2];
      if (wide && i + 2 < m && c - b === b - a && !used.has(c + delta)) {
        used.delete(b);
        used.add(c + delta);
        path.splice(i + 1, 1, u, v, c + delta);
      } else path.splice(i + 1, 0, u, v);
      used.add(u).add(v);
      break;
    }
    if (path.length === m) break;
  }
  return path;
}

function random(seed) {
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * n) / 2 ** 32);
  };
}

// Fixture generator only. Live rounds always use the server's public board.
export function generate(level, seed) {
  const n = SIZES[level - 1];
  if (
    !Number.isInteger(level) ||
    !n ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    Object.is(seed, -0) ||
    seed >= 2 ** 32
  )
    return null;
  let pick = random(seed);
  const counts = [2 * n - 6, n - 3];
  for (let attempt = 0; attempt <= 32; attempt++) {
    if (attempt === 32) pick = random(17);
    const path = growLoop(n, pick);
    const m = path.length;
    if (m * 10 < 7 * n * n) continue;
    const turn = path.map(
      (v, i) => path[(i + m - 1) % m] + path[(i + 1) % m] !== 2 * v,
    );
    if (turn.filter(Boolean).length < 2 * n) continue;
    const pools = [[], []];
    path.forEach((v, i) => {
      const before = turn[(i + m - 1) % m],
        after = turn[(i + 1) % m];
      if (turn[i] && !before && !after) pools[1].push(v);
      if (!turn[i] && (before || after)) pools[0].push(v);
    });
    if (pools.some((pool, i) => pool.length < counts[i])) continue;
    const pearls = matrix(n, n);
    let interior = false;
    pools.forEach((pool, color) => {
      for (let j = 0; j < counts[color]; j++) {
        const k = j + pick(pool.length - j);
        [pool[j], pool[k]] = [pool[k], pool[j]];
        const v = pool[j];
        const r = Math.floor(v / n),
          c = v % n;
        pearls[r][c] = color + 1;
        if (r > 0 && r < n - 1 && c > 0 && c < n - 1) interior = true;
      }
    });
    if (!interior) continue;
    const solution = emptyEdges(n);
    path.forEach((v, i) => {
      const next = path[(i + 1) % m],
        a = Math.min(v, next);
      const axis = Math.abs(next - v) === 1 ? 'h_edges' : 'v_edges';
      solution[axis][Math.floor(a / n)][a % n] = 1;
    });
    return { puzzle: { level, size: n, pearls }, solution };
  }
  return null;
}

export function analyze(puzzle, edges) {
  if (!validPuzzle(puzzle) || !validEdges(puzzle.size, edges))
    return { solved: false };
  const { size: n, pearls } = puzzle;
  const neighbors = Array.from({ length: n * n }, () => []);
  for (const [axis, step] of [
    ['h_edges', 1],
    ['v_edges', n],
  ]) {
    edges[axis].forEach((row, r) =>
      row.forEach((edge, c) => {
        if (!edge) return;
        const i = r * n + c;
        neighbors[i].push(i + step);
        neighbors[i + step].push(i);
      }),
    );
  }
  const conflicts = new Set();
  const seen = new Set();
  const cycles = [];
  let branch = false;
  // Open paths are fine while drawing. An isolated cycle cannot be joined
  // to another component without removing an edge first.
  for (let i = 0; i < n * n; i++) {
    if (neighbors[i].length > 2) {
      branch = true;
      conflicts.add(i);
    }
    if (!neighbors[i].length || seen.has(i)) continue;
    const component = [i];
    seen.add(i);
    for (const at of component) {
      for (const next of neighbors[at]) {
        if (seen.has(next)) continue;
        seen.add(next);
        component.push(next);
      }
    }
    if (component.every((v) => neighbors[v].length === 2))
      cycles.push(component);
  }
  const closed = cycles.length === 1 && cycles[0].length === seen.size;
  const split = cycles.length > 0 && !closed;
  if (split)
    for (const cycle of cycles) for (const v of cycle) conflicts.add(v);

  const straight = neighbors.map(([a, b], i) => a + b === 2 * i);
  let total = 0,
    satisfied = 0;
  const status = pearls.flat().map((pearl, i) => {
    if (!pearl) return '';
    total++;
    const adj = neighbors[i];
    if (adj.length < 2) return closed ? 'violated' : 'pending';
    if (
      adj.length > 2 ||
      adj.some((v) => neighbors[v].length > 2) ||
      straight[i] !== (pearl === 1)
    )
      return 'violated';
    const bend = adj.some((v) => neighbors[v].length === 2 && !straight[v]);
    const bothStraight = adj.every((v) => straight[v]);
    if ((pearl === 1 && bothStraight) || (pearl === 2 && bend))
      return 'violated';
    if (!bend && !bothStraight) return 'pending';
    satisfied++;
    return 'satisfied';
  });
  status.forEach((state, i) => {
    if (state === 'violated') conflicts.add(i);
  });
  return {
    status,
    total,
    satisfied,
    conflicts,
    branch,
    split,
    closed,
    solved: closed && total === satisfied,
  };
}

export function verify(puzzle, edges) {
  return analyze(puzzle, edges).solved;
}
