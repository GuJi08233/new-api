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
export const WHITE = -2;
export const PLAIN_WALL = -1;
export const NW = 1;
export const NE = 2;
export const SE = 3;
export const SW = 4;

class Random {
  constructor(seed) {
    this.state = Number(seed) >>> 0;
  }

  pick(n) {
    this.state = (this.state * 1664525 + 1013904223) >>> 0;
    if (n <= 1) return 0;
    return Math.floor((this.state * n) / 0x100000000);
  }
}

export function sizeForLevel(level) {
  return Number.isInteger(level) ? SIZES[level - 1] || 0 : 0;
}

export function generate(level, seed) {
  const size = sizeForLevel(level);
  if (
    !size ||
    !Number.isInteger(level) ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    Object.is(seed, -0) ||
    seed > 0xffffffff
  )
    return null;
  const rng = new Random(seed);
  const walls = Array(size * size).fill(PLAIN_WALL);
  const solution = Array.from({ length: size }, () =>
    Array(size).fill(PLAIN_WALL),
  );
  const split = size / 2 - 1 + rng.pick(2);
  const upright = rng.pick(4);
  for (let band = 0; band < 2; band++) {
    const y = band ? split + 1 : 0;
    const h = band ? size - split - 1 : split;
    const minWidth = Math.max(2, size / 2 - 2);
    const cut = minWidth + rng.pick(size - 2 * minWidth);
    for (let side = 0; side < 2; side++) {
      const x = side ? cut + 1 : 0;
      const w = side ? size - cut - 1 : cut;
      const straight = 2 * band + side === upright;
      const width = straight ? 2 + rng.pick(w - 1) : Math.min(w, h);
      const height = straight ? 2 + rng.pick(h - 1) : width;
      const left = x + rng.pick(w - width + 1);
      const top = y + rng.pick(h - height + 1);
      const b = 1 + rng.pick(width - 1);
      for (let r = 0; r < height; r++) {
        for (let c = 0; c < width; c++) {
          let value = 0;
          if (!straight) {
            const u = c + r + 1;
            const v = c - r;
            if (u < b || u > 2 * width - b || v < -b || v > b) continue;
            if (u === b) value = NW;
            else if (v === b) value = NE;
            else if (u === 2 * width - b) value = SE;
            else if (v === -b) value = SW;
          }
          walls[(top + r) * size + left + c] = WHITE;
          solution[top + r][left + c] = value;
        }
      }
    }
  }
  for (let i = 0; i < walls.length; i++) {
    if (walls[i] !== PLAIN_WALL) continue;
    const adjacent = neighbors(size, i).filter((j) => walls[j] === WHITE);
    if (!adjacent.length) continue;
    const count = adjacent.filter(
      (j) => solution[Math.floor(j / size)][j % size] > 0,
    ).length;
    if (count || rng.pick(3) === 0) walls[i] = count;
  }
  return { puzzle: { level, size, walls }, solution };
}

function polygon(row, col, value) {
  const x = 2 * col;
  const y = 2 * row;
  if (value === 0)
    return [
      [x, y],
      [x + 2, y],
      [x + 2, y + 2],
      [x, y + 2],
    ];
  if (value === NW)
    return [
      [x + 2, y],
      [x, y + 2],
      [x + 2, y + 2],
    ];
  if (value === NE)
    return [
      [x, y],
      [x, y + 2],
      [x + 2, y + 2],
    ];
  if (value === SE)
    return [
      [x, y],
      [x + 2, y],
      [x, y + 2],
    ];
  if (value === SW)
    return [
      [x, y],
      [x + 2, y],
      [x + 2, y + 2],
    ];
  return null;
}

function pointKey(point) {
  return `${point[0]},${point[1]}`;
}

function edgeKey(a, b) {
  const ak = pointKey(a);
  const bk = pointKey(b);
  return ak < bk ? `${ak}|${bk}` : `${bk}|${ak}`;
}

function cross(a, b, c) {
  return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
}

function rectangleComponent(polygons) {
  const edges = new Map();
  polygons.forEach((poly) => {
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length];
      const key = edgeKey(a, b);
      if (edges.get(key)) edges.delete(key);
      else edges.set(key, [a, b]);
    });
  });
  if (edges.size < 4) return false;
  const adjacent = new Map();
  for (const [a, b] of edges.values()) {
    const ak = pointKey(a);
    const bk = pointKey(b);
    if (!adjacent.has(ak)) adjacent.set(ak, []);
    if (!adjacent.has(bk)) adjacent.set(bk, []);
    adjacent.get(ak).push(b);
    adjacent.get(bk).push(a);
  }
  let start = null;
  for (const [key, list] of adjacent) {
    if (list.length !== 2) return false;
    if (!start) start = JSON.parse(`[${key}]`);
  }
  const cycle = [];
  let previous = [1 << 30, 1 << 30];
  let current = start;
  while (true) {
    cycle.push(current);
    const list = adjacent.get(pointKey(current));
    const next = pointKey(list[0]) !== pointKey(previous) ? list[0] : list[1];
    previous = current;
    current = next;
    if (pointKey(current) === pointKey(start)) break;
    if (cycle.length > edges.size + 1) return false;
  }
  if (cycle.length !== edges.size) return false;
  const corners = cycle.slice();
  let changed = true;
  while (changed && corners.length > 2) {
    changed = false;
    for (let i = 0; i < corners.length && corners.length > 2;) {
      const prev = corners[(i + corners.length - 1) % corners.length];
      const cur = corners[i];
      const next = corners[(i + 1) % corners.length];
      if (cross(prev, cur, next) === 0) {
        corners.splice(i, 1);
        changed = true;
        if (i >= corners.length) i = 0;
      } else i += 1;
    }
  }
  if (corners.length !== 4) return false;
  const lengths = [];
  for (let i = 0; i < 4; i += 1) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    const c = corners[(i + 2) % 4];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const nx = c[0] - b[0];
    const ny = c[1] - b[1];
    if (
      !(dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy)) ||
      dx * nx + dy * ny !== 0
    )
      return false;
    lengths.push(dx * dx + dy * dy);
  }
  return lengths[0] === lengths[2] && lengths[1] === lengths[3];
}

function neighbors(n, i) {
  const cells = [];
  if (i >= n) cells.push(i - n);
  if (i + n < n * n) cells.push(i + n);
  if (i % n) cells.push(i - 1);
  if (i % n < n - 1) cells.push(i + 1);
  return cells;
}

export function validPuzzle(puzzle) {
  const size = sizeForLevel(puzzle?.level);
  if (
    !size ||
    puzzle.size !== size ||
    !Array.isArray(puzzle.walls) ||
    puzzle.walls.length !== size * size
  )
    return false;
  let floor = false,
    clue = false;
  for (const [i, value] of puzzle.walls.entries()) {
    if (
      !Number.isInteger(value) ||
      Object.is(value, -0) ||
      value < WHITE ||
      value > 4
    )
      return false;
    if (value === WHITE) floor = true;
    if (value >= 0) {
      if (
        value >
        neighbors(size, i).filter((j) => puzzle.walls[j] === WHITE).length
      )
        return false;
      clue = true;
    }
  }
  return floor && clue;
}

export function verify(puzzle, submitted) {
  if (!validPuzzle(puzzle)) return false;
  const n = puzzle.size;
  let answer;
  if (
    Array.isArray(submitted) &&
    submitted.length === n &&
    Array.from(submitted).every(Array.isArray)
  ) {
    if (submitted.some((row) => row.length !== n)) return false;
    answer = submitted;
  } else if (Array.isArray(submitted) && submitted.length === n * n) {
    answer = Array.from({ length: n }, (_, r) =>
      submitted.slice(r * n, (r + 1) * n),
    );
  } else return false;
  const polygons = [];
  const triangles = Array(n * n).fill(0);
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      const index = r * n + c;
      const value = answer[r][c];
      if (puzzle.walls[index] !== WHITE) {
        if (value !== PLAIN_WALL) return false;
      } else {
        if (
          !Number.isInteger(value) ||
          Object.is(value, -0) ||
          value < 0 ||
          value > SW
        )
          return false;
        if (value > 0) triangles[index] = 1;
        polygons.push({ row: r, col: c, poly: polygon(r, c, value) });
      }
    }
  }
  for (let i = 0; i < puzzle.walls.length; i += 1) {
    if (puzzle.walls[i] < 0) continue;
    const count = neighbors(n, i).filter((j) => triangles[j]).length;
    if (count !== puzzle.walls[i]) return false;
  }
  const components = new Map();
  const parent = polygons.map((_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a, b) => {
    a = find(a);
    b = find(b);
    if (a !== b) parent[b] = a;
  };
  const vertices = new Map();
  polygons.forEach(({ poly }, id) => {
    poly.forEach((point) => {
      const key = pointKey(point);
      if (vertices.has(key)) union(id, vertices.get(key));
      else vertices.set(key, id);
    });
  });
  polygons.forEach((entry, id) => {
    const root = find(id);
    if (!components.has(root)) components.set(root, []);
    components.get(root).push(entry.poly);
  });
  for (const polys of components.values())
    if (!rectangleComponent(polys)) return false;
  return polygons.length > 0;
}

export const Generate = generate;
export const Verify = verify;
