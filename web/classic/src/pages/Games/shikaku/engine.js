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
  let sum = 0;
  for (const row of p.clues) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const x of row) {
      if (!natural(x) || x === 1 || x > n * n) return false;
      sum += x;
    }
  }
  return sum === n * n;
}

// A partial layout can have gaps and incorrect clues, but never overlaps.
export function layout(n, rects) {
  if (!SIZES.includes(n) || !Array.isArray(rects) || rects.length > (n * n) / 2)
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
      h * w < 2 ||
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

export function inspect(clues, { r, c, h, w }) {
  let clue = 0;
  for (let y = r; y < r + h; y++) {
    for (let x = c; x < c + w; x++) {
      if (!clues[y][x]) continue;
      if (clue) return 'multiple';
      clue = clues[y][x];
    }
  }
  if (!clue) return 'empty';
  return clue === h * w ? 'match' : 'mismatch';
}

export function analyze(puzzle, rects) {
  if (!validPuzzle(puzzle)) return null;
  const owners = layout(puzzle.size, rects);
  if (!owners) return null;
  const states = rects.map((box) => inspect(puzzle.clues, box));
  const conflicts = states.filter((s) => s !== 'match').length;
  const covered = rects.reduce((sum, box) => sum + box.w * box.h, 0);
  return {
    owners,
    states,
    conflicts,
    covered,
    solved: !conflicts && covered === owners.length,
  };
}

export function verify(puzzle, rects) {
  return analyze(puzzle, rects)?.solved === true;
}

function random(seed) {
  return (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * n) / 2 ** 32);
  };
}

// Traverse both halves in exactly the same order as pkg/shikaku.
function split(pick, out, r, c, h, w) {
  const area = h * w;
  const short = Math.min(h, w);
  if (area <= 4 || (area <= 12 && short > 1 && pick(10) >= area - 4)) {
    out.push({ r, c, h, w });
    return;
  }
  const long = Math.max(h, w);
  const margin = Math.max(short === 1 ? 2 : 1, Math.floor(long / 3));
  const cut = margin + pick(long - 2 * margin + 1);
  if (h > w || (h === w && pick(2) === 0)) {
    split(pick, out, r, c, cut, w);
    split(pick, out, r + cut, c, h - cut, w);
  } else {
    split(pick, out, r, c, h, cut);
    split(pick, out, r, c + cut, h, w - cut);
  }
}

// For golden tests only. A live round always comes from the server.
export function generate(level, seed) {
  if (!Number.isInteger(level) || !natural(seed) || seed >= 2 ** 32)
    return null;
  const size = SIZES[level - 1];
  if (!size) return null;
  const pick = random(seed);
  const solution = [];
  const total = size * size;
  for (let attempt = 0; ; attempt++) {
    solution.length = 0;
    split(attempt === 32 ? random(17) : pick, solution, 0, 0, size, size);
    if (attempt === 32) break;
    const areas = new Set();
    let solid = 0;
    for (const { h, w } of solution) {
      areas.add(h * w);
      if (Math.min(h, w) > 1) solid += h * w;
    }
    if (
      solution.length * 7 >= total &&
      areas.size >= 3 &&
      solid * 2 >= total &&
      solid < total
    )
      break;
  }
  const clues = Array.from({ length: size }, () => Array(size).fill(0));
  for (const { r, c, h, w } of solution) {
    const i = pick(h * w);
    clues[r + Math.floor(i / w)][c + (i % w)] = h * w;
  }
  return { puzzle: { level, size, clues }, solution };
}
