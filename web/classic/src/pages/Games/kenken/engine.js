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

// Cell indices are zero-based, in row-major order. The live board only needs
// size and cages. The seeded generator is for previews and parity with Go.
function value(op, cells, grid) {
  const a = grid[cells[0]];
  const b = grid[cells[1]];
  switch (op) {
    case '':
      return cells.length === 1 ? a : 0;
    case '+':
    case '×':
      if (cells.length < 2) return 0;
      return cells
        .slice(1)
        .reduce(
          (total, cell) =>
            op === '+' ? total + grid[cell] : total * grid[cell],
          a,
        );
    case '−':
      return cells.length === 2 ? Math.abs(a - b) : 0;
    case '÷':
      if (cells.length !== 2 || Math.max(a, b) % Math.min(a, b)) return 0;
      return Math.max(a, b) / Math.min(a, b);
    default:
      return 0;
  }
}

// For each position in a cage, collect all digits that can still meet the
// target. Digits can repeat in bent cages if they share neither row nor column.
function candidates({ cells, op, target }, n, masks) {
  const supported = cells.map(() => 0);
  const grid = [];
  const rows = Array(n).fill(0);
  const cols = Array(n).fill(0);
  function visit(pos) {
    if (pos === cells.length) {
      if (value(op, cells, grid) === target) {
        cells.forEach((i, j) => {
          supported[j] |= 1 << (grid[i] - 1);
        });
      }
      return;
    }
    const i = cells[pos];
    const row = Math.floor(i / n);
    const col = i % n;
    const allowed = masks[i] & ~(rows[row] | cols[col]);
    for (let digit = 1; digit <= n; digit++) {
      const bit = 1 << (digit - 1);
      if (!(allowed & bit)) continue;
      grid[i] = digit;
      rows[row] |= bit;
      cols[col] |= bit;
      visit(pos + 1);
      rows[row] &= ~bit;
      cols[col] &= ~bit;
    }
  }
  visit(0);
  return supported;
}

function partition(n, grid, index) {
  const cages = [];
  const used = new Set();
  for (let first = 0; first < grid.length; first++) {
    if (used.has(first)) continue;
    const cells = [first];
    used.add(first);
    const limit = 2 + index(Math.min(3, n - 2));
    while (cells.length < limit) {
      const frontier = new Set();
      for (const cell of cells) {
        for (const next of [cell - n, cell - 1, cell + 1, cell + n]) {
          if (next < 0 || next >= grid.length || used.has(next)) continue;
          if (
            Math.abs(cell - next) === n ||
            Math.floor(cell / n) === Math.floor(next / n)
          ) {
            frontier.add(next);
          }
        }
      }
      if (frontier.size === 0) break;
      const next = [...frontier][index(frontier.size)];
      cells.push(next);
      used.add(next);
    }
    let op = '';
    if (cells.length > 1) {
      const ops = ['+', '×'];
      if (cells.length === 2) {
        ops.push('−');
        if (value('÷', cells, grid)) ops.push('÷');
      }
      op = ops[index(ops.length)];
    }
    cages.push({ cells, op, target: value(op, cells, grid) });
  }
  return cages;
}

// Mirror pkg/kenken/clues.go. If elimination stalls, turn the last cell
// added to a cage into a single, preserving the connectivity of the rest.
function refineClues(cages, n, grid) {
  const masks = grid.map(() => (1 << n) - 1);
  for (;;) {
    let changed = false;
    for (const [i, mask] of masks.entries()) {
      if (mask & (mask - 1)) continue;
      for (const [j, other] of masks.entries()) {
        if (
          i !== j &&
          (Math.floor(i / n) === Math.floor(j / n) || i % n === j % n) &&
          other & mask
        ) {
          masks[j] &= ~mask;
          changed = true;
        }
      }
    }
    let unresolved;
    let mostUnknown = 0;
    for (const cage of cages) {
      const options = candidates(cage, n, masks);
      let unknown = 0;
      cage.cells.forEach((cell, j) => {
        if (masks[cell] !== options[j]) {
          masks[cell] = options[j];
          changed = true;
        }
        if (options[j] & (options[j] - 1)) unknown++;
      });
      if (unknown > mostUnknown) {
        unresolved = cage;
        mostUnknown = unknown;
      }
    }
    if (!unresolved) return;
    if (changed) continue;
    const cell = unresolved.cells.pop();
    if (unresolved.cells.length === 1) unresolved.op = '';
    unresolved.target = value(unresolved.op, unresolved.cells, grid);
    cages.push({ cells: [cell], op: '', target: grid[cell] });
  }
}

export function generate(difficulty, seed) {
  if (![1, 2, 3].includes(difficulty))
    throw new RangeError('invalid kenken difficulty');
  const n = difficulty + 3;
  let state = seed >>> 0;
  function index(limit) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state * limit) / 0x100000000);
  }
  function permutation() {
    const p = [];
    for (let i = 0; i < n; i++) {
      const j = index(i + 1);
      p[i] = p[j];
      p[j] = i;
    }
    return p;
  }
  const rows = permutation();
  const cols = permutation();
  const digits = permutation();
  const solution = Array.from(
    { length: n * n },
    (_, i) => digits[(rows[Math.floor(i / n)] + cols[i % n]) % n] + 1,
  );
  let cages;
  for (let attempt = 0; attempt < 8; attempt++) {
    cages = partition(n, solution, index);
    refineClues(cages, n, solution);
    if (cages.filter((c) => c.cells.length === 1).length < n) break;
  }
  for (const cage of cages) cage.cells.sort((a, b) => a - b);
  cages.sort((a, b) => a.cells[0] - b.cells[0]);
  return { difficulty, size: n, cages, solution };
}

function duplicates(n, grid) {
  const repeated = new Set();
  const rows = new Map();
  const cols = new Map();
  grid.forEach((digit, i) => {
    if (!digit) return;
    const row = Math.floor(i / n) * n + digit;
    const col = (i % n) * n + digit;
    if (rows.has(row)) repeated.add(rows.get(row)).add(i);
    if (cols.has(col)) repeated.add(cols.get(col)).add(i);
    rows.set(row, i);
    cols.set(col, i);
  });
  return repeated;
}

export function verify(puzzle, grid) {
  const { size: n, cages } = puzzle || {};
  if (
    ![4, 5, 6].includes(n) ||
    !Array.isArray(grid) ||
    grid.length !== n * n ||
    !Array.isArray(cages)
  )
    return false;
  for (const digit of grid) {
    if (!Number.isInteger(digit) || digit < 1 || digit > n) return false;
  }
  if (duplicates(n, grid).size) return false;
  const seen = new Set();
  for (const cage of cages) {
    if (!cage) return false;
    const { cells, op, target } = cage;
    if (
      !Array.isArray(cells) ||
      !cells.length ||
      cells.length > 4 ||
      !Number.isInteger(target) ||
      target <= 0
    )
      return false;
    for (const i of cells) {
      if (!Number.isInteger(i) || i < 0 || i >= grid.length || seen.has(i))
        return false;
      seen.add(i);
    }
    const connected = new Set([cells[0]]);
    for (const cell of connected) {
      for (const other of cells) {
        const dx = Math.abs((cell % n) - (other % n));
        const dy = Math.abs(Math.floor(cell / n) - Math.floor(other / n));
        if (dx + dy === 1) connected.add(other);
      }
    }
    if (connected.size !== cells.length || value(op, cells, grid) !== target)
      return false;
  }
  return seen.size === grid.length;
}

// Even a partially filled cage may already be impossible (e.g. 3 in a 2÷
// cage on a 4×4 board). Check only that cage, without revealing the solution.
export function feedback({ size, cages }, grid) {
  const repeated = duplicates(size, grid);
  const masks = grid.map((d) => (d ? 1 << (d - 1) : (1 << size) - 1));
  const invalid = new Set();
  const complete = new Set();
  for (const cage of cages) {
    const { cells, op, target } = cage;
    if (!cells.some((i) => grid[i])) continue;
    if (cells.every((i) => grid[i])) {
      if (value(op, cells, grid) !== target) invalid.add(cage);
      else if (!cells.some((i) => repeated.has(i))) complete.add(cage);
    } else if (!candidates(cage, size, masks)[0]) {
      invalid.add(cage);
    }
  }
  return { repeated, invalid, complete };
}
