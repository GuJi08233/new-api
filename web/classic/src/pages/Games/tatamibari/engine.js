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
export const SHAPES = ['+', '-', '|'];

function natural(x) {
  return Number.isSafeInteger(x) && x >= 0 && !Object.is(x, -0);
}

export function validPuzzle(p) {
  const n = p?.size;
  if (
    !SIZES.includes(n) ||
    !Number.isInteger(p.level) ||
    SIZES[p.level - 1] !== n ||
    !Array.isArray(p.clues) ||
    p.clues.length !== n
  )
    return false;
  let count = 0;
  for (const row of p.clues) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const clue of row) {
      if (clue !== '' && !SHAPES.includes(clue)) return false;
      if (clue) count++;
    }
  }
  return count > 0;
}

export function layout(n, rects) {
  if (!SIZES.includes(n) || !Array.isArray(rects) || rects.length > n * n)
    return null;
  const owners = new Int16Array(n * n).fill(-1);
  for (const [index, box] of rects.entries()) {
    if (
      !box ||
      typeof box !== 'object' ||
      Array.isArray(box) ||
      Object.keys(box).length !== 4
    )
      return null;
    const { r, c, h, w } = box;
    if (
      !natural(r) ||
      !natural(c) ||
      !natural(h) ||
      !natural(w) ||
      h === 0 ||
      w === 0 ||
      r >= n ||
      c >= n ||
      r + h > n ||
      c + w > n
    )
      return null;
    for (let y = r; y < r + h; y++) {
      for (let x = c; x < c + w; x++) {
        const i = y * n + x;
        if (owners[i] !== -1) return null;
        owners[i] = index;
      }
    }
  }
  return owners;
}

export function inspect(clues, box) {
  const { r, c, h, w } = box;
  let clue = '';
  for (let y = r; y < r + h; y++) {
    for (let x = c; x < c + w; x++) {
      const value = clues[y][x];
      if (!value) continue;
      if (clue) return 'multiple';
      clue = value;
    }
  }
  if (!clue) return 'empty';
  if (clue === '+' && w === h) return 'match';
  if (clue === '-' && w > h) return 'match';
  if (clue === '|' && h > w) return 'match';
  return 'shape';
}

export function crossConflicts(n, owners) {
  const conflicts = [];
  if (!owners) return conflicts;
  for (let vr = 1; vr < n; vr++) {
    for (let vc = 1; vc < n; vc++) {
      const ids = [
        owners[(vr - 1) * n + vc - 1],
        owners[(vr - 1) * n + vc],
        owners[vr * n + vc - 1],
        owners[vr * n + vc],
      ];
      if (!ids.includes(-1) && new Set(ids).size === 4)
        conflicts.push({ r: vr, c: vc });
    }
  }
  return conflicts;
}

export function analyze(puzzle, rects) {
  if (!validPuzzle(puzzle)) return null;
  const owners = layout(puzzle.size, rects);
  if (!owners) return null;
  const states = rects.map((box) => inspect(puzzle.clues, box));
  const crosses = crossConflicts(puzzle.size, owners);
  const clueCount = puzzle.clues.flat().filter(Boolean).length;
  const covered = rects.reduce((sum, box) => sum + box.w * box.h, 0);
  const conflicts = states.filter((s) => s !== 'match').length;
  return {
    owners,
    states,
    crosses,
    crossCount: crosses.length,
    conflicts,
    covered,
    solved:
      !conflicts &&
      crosses.length === 0 &&
      covered === owners.length &&
      rects.length === clueCount,
  };
}

export function verify(puzzle, rects) {
  if (!validPuzzle(puzzle) || !Array.isArray(rects) || !rects.length)
    return false;
  return analyze(puzzle, rects)?.solved === true;
}

function random(seed) {
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return n <= 1 ? 0 : Math.floor((seed * n) / 2 ** 32);
  };
}

export function generate(level, seed) {
  if (!Number.isInteger(level) || !natural(seed) || seed >= 2 ** 32)
    return null;
  const size = SIZES[level - 1];
  if (!size) return null;
  const pick = random(seed);
  const thickness = 1;
  const inner = size - thickness;
  let k = 1 + pick(inner - 1);
  if (k >= inner - 1) k = inner - 2;
  const splitRow = pick(inner);
  const solution = [
    { r: 0, c: 0, h: thickness, w: size },
    { r: thickness, c: 0, h: inner, w: thickness },
  ];
  for (let row = 0; row < inner; row++) {
    const r = thickness + row;
    if (row !== splitRow) solution.push({ r, c: thickness, h: 1, w: inner });
    else {
      for (let col = 0; col < k; col++)
        solution.push({ r, c: thickness + col, h: 1, w: 1 });
      if (k < inner) solution.push({ r, c: thickness + k, h: 1, w: inner - k });
    }
  }
  const clues = Array.from({ length: size }, () => Array(size).fill(''));
  for (const box of solution) {
    const i = pick(box.h * box.w);
    const r = box.r + Math.floor(i / box.w);
    const c = box.c + (i % box.w);
    clues[r][c] = box.w > box.h ? '-' : box.h > box.w ? '|' : '+';
  }
  return { puzzle: { level, size, clues }, solution };
}
