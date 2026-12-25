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

export const SIZES = [4, 5, 6];

// The point faces the smaller digit. In row-major order ^ compares the
// upper cell to the one below it in exactly the same way as < does.
function endpoints({ cell, op }, n) {
  const other = cell + (op === '^' || op === 'v' ? n : 1);
  return op === '<' || op === '^' ? [cell, other] : [other, cell];
}

function permutation(next, n) {
  const order = [];
  for (let i = 0; i < n; i++) {
    const j = next(i + 1);
    order[i] = order[j];
    order[j] = i;
  }
  return order;
}

// Mirror the Go generator's single-candidate elimination and inequality
// bounds. This is only used to reproduce fixtures, never to judge a player.
function deducible({ size: n, givens, inequalities }) {
  const masks = givens.map((d) => (d ? 1 << (d - 1) : (1 << n) - 1));
  for (;;) {
    const before = masks.slice();
    for (const edge of inequalities) {
      const [lo, hi] = endpoints(edge, n);
      const largest = 31 - Math.clz32(masks[hi]);
      masks[lo] &= (1 << largest) - 1;
      const smallest = masks[lo] & -masks[lo];
      masks[hi] &= ~((smallest << 1) - 1);
    }
    let complete = true;
    for (let i = 0; i < masks.length; i++) {
      const mask = masks[i];
      if (mask & (mask - 1)) {
        complete = false;
        continue;
      }
      const row = Math.floor(i / n);
      const col = i % n;
      for (let k = 0; k < n; k++) {
        if (k !== col) masks[row * n + k] &= ~mask;
        if (k !== row) masks[k * n + col] &= ~mask;
      }
    }
    if (complete || masks.every((m, i) => m === before[i])) return complete;
  }
}

// Golden parity with pkg/futoshiki. Live rounds never receive the seed.
export function generate(difficulty, seed) {
  if (
    !Number.isInteger(difficulty) ||
    difficulty < 1 ||
    difficulty > SIZES.length
  )
    return null;
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) return null;
  const n = SIZES[difficulty - 1];
  const next = (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * limit) / 0x100000000);
  };
  for (let attempt = 0; attempt < 32; attempt++) {
    const board = candidate(difficulty, n, next);
    if (balanced(board)) return board;
  }
  seed = 0;
  return candidate(difficulty, n, next);
}

function candidate(difficulty, n, next) {
  const rows = permutation(next, n);
  const cols = permutation(next, n);
  const digits = permutation(next, n);
  const solution = Array.from(
    { length: n * n },
    (_, i) => 1 + digits[(rows[Math.floor(i / n)] + cols[i % n]) % n],
  );
  const givens = solution.slice();
  const perAxis = 2 * n - 5;
  const candidates = [1, n].map((step) =>
    permutation(next, n * (n - 1)).map((edge) => {
      const row = Math.floor(edge / (n - 1));
      const col = edge % (n - 1);
      const cell = step === 1 ? row * n + col : col * n + row;
      const less = solution[cell] < solution[cell + step];
      const op = step === 1 ? (less ? '<' : '>') : less ? '^' : 'v';
      return { cell, op };
    }),
  );
  const inequalities = candidates.flatMap((axis) => axis.slice(0, perAxis));
  const puzzle = { difficulty, size: n, givens, inequalities };
  let remaining = n * n;
  for (const i of permutation(next, n * n)) {
    givens[i] = 0;
    if (!deducible(puzzle)) {
      givens[i] = solution[i];
      continue;
    }
    if (--remaining === n) break;
  }
  puzzle.inequalities = candidates.flatMap((axis) =>
    axis
      .filter((edge) => {
        const [a, b] = endpoints(edge, n);
        return !givens[a] || !givens[b];
      })
      .slice(0, perAxis),
  );
  return { puzzle, solution };
}

// Match the Go quality gate. A different Latin square must be possible
// without the signs, by swapping empty lines or flipping a blank rectangle.
function balanced({ puzzle, solution }) {
  const { size: n, givens, inequalities } = puzzle;
  const rows = Array(n).fill(0);
  const cols = Array(n).fill(0);
  let fixed = 0;
  for (let i = 0; i < givens.length; i++) {
    if (!givens[i]) continue;
    rows[Math.floor(i / n)]++;
    cols[i % n]++;
    fixed++;
  }
  const perAxis = 2 * n - 5;
  if (
    fixed > (n * n) / 3 ||
    inequalities.length !== 2 * perAxis ||
    rows.includes(n) ||
    cols.includes(n)
  )
    return false;
  if (
    n > 4 &&
    (deducible({ ...puzzle, inequalities: inequalities.slice(0, perAxis) }) ||
      deducible({ ...puzzle, inequalities: inequalities.slice(perAxis) }))
  )
    return false;
  if (rows.filter((r) => !r).length >= 2 || cols.filter((c) => !c).length >= 2)
    return true;
  for (let i = 0; i < solution.length; i++) {
    if (givens[i]) continue;
    for (let j = 0; j < i; j++) {
      if (solution[i] !== solution[j] || givens[j]) continue;
      const x = Math.floor(i / n) * n + (j % n);
      const y = Math.floor(j / n) * n + (i % n);
      if (!givens[x] && !givens[y] && solution[x] === solution[y]) return true;
    }
  }
  return false;
}

export function validDraftGrid({ size: n, givens }, grid) {
  if (!Array.isArray(grid) || grid.length !== n * n) return false;
  for (let i = 0; i < grid.length; i++) {
    const digit = grid[i];
    if (!Number.isInteger(digit) || digit < 0 || digit > n) return false;
    if (givens[i] !== 0 && digit !== givens[i]) return false;
  }
  return true;
}

export function validPuzzle(puzzle) {
  const { difficulty, size: n, givens, inequalities } = puzzle ?? {};
  if (!Number.isInteger(difficulty) || !n || SIZES[difficulty - 1] !== n)
    return false;
  if (!validDraftGrid(puzzle, givens) || !givens.includes(0)) return false;
  if (
    !Array.isArray(inequalities) ||
    !inequalities.length ||
    inequalities.length > 2 * n * (n - 1)
  )
    return false;
  const rows = Array(n).fill(0);
  const cols = Array(n).fill(0);
  for (let i = 0; i < givens.length; i++) {
    if (!givens[i]) continue;
    const row = Math.floor(i / n);
    const col = i % n;
    const bit = 1 << givens[i];
    if ((rows[row] | cols[col]) & bit) return false;
    rows[row] |= bit;
    cols[col] |= bit;
  }
  const seen = new Set();
  for (const edge of inequalities) {
    const { cell, op } = edge ?? {};
    if (!Number.isInteger(cell) || cell < 0 || cell >= n * n) return false;
    if (!['<', '>', '^', 'v'].includes(op)) return false;
    const vertical = op === '^' || op === 'v';
    if (vertical ? cell + n >= n * n : cell % n === n - 1) return false;
    const key = cell * 2 + Number(vertical);
    if (seen.has(key)) return false;
    const [lo, hi] = endpoints(edge, n);
    if (
      givens[lo] === n ||
      givens[hi] === 1 ||
      (givens[hi] && givens[lo] >= givens[hi])
    )
      return false;
    seen.add(key);
  }
  return true;
}

// Counts exclude the givens. Flag both ends of broken comparisons and
// every instance of a duplicate, even when one of them is locked.
export function analyze(puzzle, grid) {
  const conflicts = new Set();
  const duplicates = new Set();
  if (!validPuzzle(puzzle) || !validDraftGrid(puzzle, grid))
    return {
      solved: false,
      filled: 0,
      total: 0,
      conflicts,
      duplicates,
      edges: [],
    };
  const { size: n, givens, inequalities } = puzzle;
  const rows = new Map();
  const cols = new Map();
  let filled = 0;
  let total = 0;
  for (let i = 0; i < grid.length; i++) {
    if (!givens[i]) total++;
    const digit = grid[i];
    if (!digit) continue;
    if (!givens[i]) filled++;
    const r = Math.floor(i / n) * n + digit;
    const c = (i % n) * n + digit;
    if (rows.has(r)) duplicates.add(rows.get(r)).add(i);
    if (cols.has(c)) duplicates.add(cols.get(c)).add(i);
    rows.set(r, i);
    cols.set(c, i);
  }
  for (const i of duplicates) conflicts.add(i);
  const edges = inequalities.map((edge) => {
    const [lo, hi] = endpoints(edge, n);
    let status = 'pending';
    if (grid[lo] && grid[hi]) {
      status = grid[lo] < grid[hi] ? 'satisfied' : 'violated';
      if (status === 'violated') conflicts.add(lo).add(hi);
    }
    return { ...edge, lo, hi, status };
  });
  return {
    solved: filled === total && !conflicts.size,
    filled,
    total,
    conflicts,
    duplicates,
    edges,
  };
}

export function verify(puzzle, grid) {
  return analyze(puzzle, grid).solved;
}
