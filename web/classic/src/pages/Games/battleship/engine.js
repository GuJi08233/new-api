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
const standard = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];
export const FLEETS = [[3, 2, 2, 1, 1, 1], standard, standard];
const kinds = ['water', 'sub', 'mid', 'north', 'south', 'west', 'east'];

// Iterate candidates in exactly the same order as pkg/battleship.
function place(n, fleet, pick) {
  const blocked = new Uint8Array(n * n);
  const ships = [];
  for (const length of fleet) {
    const options = [];
    for (let i = 0; i < n * n; i++) {
      if (blocked[i]) continue;
      for (const step of [1, n]) {
        if (
          step === 1
            ? (i % n) + length > n
            : length === 1 || Math.floor(i / n) + length > n
        )
          continue;
        let k = 1;
        while (k < length && !blocked[i + k * step]) k++;
        if (k === length) options.push({ start: i, step, length });
      }
    }
    if (!options.length) return null;
    const ship = options[pick(options.length)];
    ships.push(ship);
    const { start, step } = ship;
    const end = start + (length - 1) * step;
    for (
      let r = Math.max(0, Math.floor(start / n) - 1);
      r <= Math.min(n - 1, Math.floor(end / n) + 1);
      r++
    )
      for (
        let c = Math.max(0, (start % n) - 1);
        c <= Math.min(n - 1, (end % n) + 1);
        c++
      )
        blocked[r * n + c] = 1;
  }
  return ships;
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > 3 ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    return null;
  const n = SIZES[level - 1],
    fleet = FLEETS[level - 1];
  const pick = (max) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * max) / 0x100000000);
  };
  for (let attempt = 0; attempt <= 64; attempt++) {
    if (attempt === 64) seed = 1;
    const ships = place(n, fleet, pick);
    if (!ships) continue;
    const solution = Array.from({ length: n }, () => Array(n).fill(0));
    const row_clues = Array(n).fill(0),
      col_clues = Array(n).fill(0),
      hints = [];
    for (const { start, step, length } of ships) {
      for (let k = 0; k < length; k++) {
        const i = start + k * step,
          r = Math.floor(i / n),
          c = i % n;
        solution[r][c] = 1;
        row_clues[r]++;
        col_clues[c]++;
      }
    }
    for (let i = 0; i < (level === 3 ? 2 : 3); i++) {
      const j = i + pick((i === 0 ? fleet.indexOf(1) : ships.length) - i);
      [ships[i], ships[j]] = [ships[j], ships[i]];
      const { start, step, length } = ships[i];
      const cell = start + pick(length) * step;
      const row = Math.floor(cell / n),
        col = cell % n;
      hints.push({ row, col, type: shape(solution, row, col) });
    }
    const water = [];
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        if (solution[row][col] || !row_clues[row] || !col_clues[col]) continue;
        if (
          !hints.some(
            (h) => Math.abs(h.row - row) <= 1 && Math.abs(h.col - col) <= 1,
          )
        )
          water.push({ row, col, type: 'water' });
      }
    }
    // Even a discarded board consumes these draws in the Go generator.
    const count = Math.min(water.length, 4 - level);
    for (let i = 0; i < count; i++) {
      const j = i + pick(water.length - i);
      [water[i], water[j]] = [water[j], water[i]];
      hints.push(water[i]);
    }
    if (count < 4 - level) continue;
    const puzzle = {
      level,
      size: n,
      fleet: [...fleet],
      row_clues,
      col_clues,
      hints,
    };
    const rows = Array(n).fill(0),
      cols = Array(n).fill(0);
    for (const { row, col, type } of hints) {
      if (type !== 'water') {
        rows[row]++;
        cols[col]++;
      }
    }
    const filled = fillWater(puzzle, initialMarks(puzzle), { rows, cols });
    const hiddenWater = filled.filter(
      (v, i) => !v && !solution[Math.floor(i / n)][i % n],
    );
    if (hiddenWater.length >= 2) return { puzzle, solution };
  }
  return null;
}

function inRange(value, max) {
  return (
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= max
  );
}

function validGrid(grid, n) {
  return (
    Array.isArray(grid) &&
    grid.length === n &&
    Array.from(grid).every(
      (row) =>
        Array.isArray(row) &&
        row.length === n &&
        Array.from(row).every((v) => inRange(v, 1)),
    )
  );
}

export function validPuzzle(puzzle) {
  const { level, size: n, fleet, hints, row_clues, col_clues } = puzzle ?? {};
  if (!Number.isInteger(level) || !SIZES.includes(n) || n !== SIZES[level - 1])
    return false;
  const target = FLEETS[level - 1];
  if (
    !Array.isArray(fleet) ||
    target.length !== fleet.length ||
    target.some((v, i) => v !== fleet[i])
  )
    return false;
  const total = target.reduce((a, b) => a + b, 0);
  for (const line of [row_clues, col_clues]) {
    if (
      !Array.isArray(line) ||
      line.length !== n ||
      !Array.from(line).every((v) => inRange(v, n)) ||
      line.reduce((a, b) => a + b, 0) !== total
    )
      return false;
  }
  if (!Array.isArray(hints) || hints.length > n * n) return false;
  const seen = new Set();
  for (const hint of hints) {
    const { row, col, type } = hint ?? {};
    if (
      !inRange(row, n - 1) ||
      !inRange(col, n - 1) ||
      !kinds.includes(type) ||
      Object.keys(hint).length !== 3 ||
      seen.has(row * n + col)
    )
      return false;
    seen.add(row * n + col);
  }
  return true;
}

function validRecord(value, keys) {
  return (
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === keys
  );
}

export function validSession(value) {
  return validRecord(value, 7) && validPuzzle(value) && value.hints.length > 0;
}

export function initialMarks(puzzle) {
  const marks = Array(puzzle.size ** 2).fill(0);
  for (const { row, col, type } of puzzle.hints)
    marks[row * puzzle.size + col] = type === 'water' ? -1 : 1;
  return marks;
}

function validMarks(marks, n) {
  return (
    Array.isArray(marks) &&
    marks.length === n * n &&
    Array.from(marks).every((v) => v === -1 || inRange(v, 1))
  );
}

export function parseDraft(value) {
  if (!validRecord(value, 2) || !SIZES.some((n) => validMarks(value.marks, n)))
    return null;
  return { session_id: value.session_id, marks: value.marks };
}

// Discard the entire draft if even one locked cell was edited.
export function restoreMarks(puzzle, saved) {
  const base = initialMarks(puzzle);
  if (
    !validMarks(saved, puzzle.size) ||
    base.some((m, i) => m && m !== saved[i])
  )
    return base;
  return saved;
}

function shape(grid, r, c) {
  if (!grid[r][c]) return 'water';
  const up = grid[r - 1]?.[c],
    down = grid[r + 1]?.[c],
    left = grid[r][c - 1],
    right = grid[r][c + 1];
  if ((up && down) || (left && right)) return 'mid';
  if (up) return 'south';
  if (down) return 'north';
  if (left) return 'east';
  if (right) return 'west';
  return 'sub';
}

// For partial play, an unfinished tip can still grow. Do not mark it
// as a collision or count it as a deployed submarine.
function placement(grid, fleet, puzzle, marks) {
  const n = grid.length;
  const rows = Array(n).fill(0),
    cols = Array(n).fill(0);
  const targets = Array(5).fill(0),
    deployed = Array(5).fill(0);
  const conflicts = new Set(),
    violations = new Set(),
    seen = new Set();
  const shapes = Array(n * n),
    fixed = Array(n * n);
  let count = 0;
  for (const length of fleet) targets[length]++;
  for (const h of puzzle?.hints ?? []) fixed[h.row * n + h.col] = h.type;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      shapes[i] = shape(grid, r, c);
      if (!grid[r][c]) continue;
      rows[r]++;
      cols[c]++;
      count++;
      for (const x of [c - 1, c + 1]) {
        if (grid[r - 1]?.[x]) {
          violations.add('touch');
          conflicts.add(i);
          conflicts.add((r - 1) * n + x);
        }
      }
    }
  }
  const total = fleet.reduce((sum, len) => sum + len, 0);
  let matches = true;
  for (const { row: r, col: c, type } of puzzle?.hints ?? []) {
    const i = r * n + c;
    if (shapes[i] === type) continue;
    matches = false;
    const open = (y, x) => grid[y]?.[x] === 0 && marks?.[y * n + x] !== -1;
    if (count < total && grid[r][c]) {
      if (
        type === 'mid' &&
        (((grid[r - 1]?.[c] || open(r - 1, c)) &&
          (grid[r + 1]?.[c] || open(r + 1, c))) ||
          ((grid[r][c - 1] || open(r, c - 1)) &&
            (grid[r][c + 1] || open(r, c + 1))))
      )
        continue;
      if (
        shapes[i] === 'sub' &&
        ((type === 'north' && open(r + 1, c)) ||
          (type === 'south' && open(r - 1, c)) ||
          (type === 'west' && open(r, c + 1)) ||
          (type === 'east' && open(r, c - 1)))
      )
        continue;
    }
    conflicts.add(i);
    violations.add('hint');
  }
  for (let i = 0; i < n * n; i++) {
    if (seen.has(i) || shapes[i] === 'water') continue;
    const group = [i];
    seen.add(i);
    for (const pos of group) {
      const r = Math.floor(pos / n),
        c = pos % n;
      for (const [y, x] of [
        [r - 1, c],
        [r + 1, c],
        [r, c - 1],
        [r, c + 1],
      ]) {
        const next = y * n + x;
        if (grid[y]?.[x] && !seen.has(next)) {
          seen.add(next);
          group.push(next);
        }
      }
    }
    if (group.length > fleet[0]) {
      violations.add('long');
      for (const pos of group) conflicts.add(pos);
    }
    if (
      !group.some(
        (pos) =>
          conflicts.has(pos) || (fixed[pos] && shapes[pos] !== fixed[pos]),
      )
    )
      deployed[group.length]++;
  }
  const fleetMatches = deployed.every((v, i) => v === targets[i]);
  if (count >= total && !fleetMatches) violations.add('fleet');
  let lines = true;
  if (puzzle) {
    for (const [counts, clues] of [
      [rows, puzzle.row_clues],
      [cols, puzzle.col_clues],
    ]) {
      if (counts.some((v, i) => v !== clues[i])) lines = false;
      if (counts.some((v, i) => v > clues[i])) violations.add('over');
    }
  }
  return {
    rows,
    cols,
    conflicts,
    violations,
    targets,
    deployed,
    shapes,
    fixed,
    count,
    total,
    solved: matches && lines && fleetMatches && !conflicts.size,
  };
}

export function analyze(puzzle, grid, marks) {
  if (!validPuzzle(puzzle) || !validGrid(grid, puzzle.size))
    return { solved: false, conflicts: new Set(), violations: new Set() };
  return placement(grid, puzzle.fleet, puzzle, marks);
}

export function verify(puzzle, grid) {
  return analyze(puzzle, grid).solved;
}

// Pending receipts never supply their own clues or score. Only the
// server can check them against the original session after settlement.
export function validReplay(payload) {
  const n = payload?.grid?.length;
  return (
    validRecord(payload, 2) &&
    SIZES.includes(n) &&
    validGrid(payload.grid, n) &&
    placement(payload.grid, FLEETS[SIZES.indexOf(n)]).solved
  );
}

export function fillWater(puzzle, marks, stats) {
  const n = puzzle.size;
  return marks.map((v, i) => {
    const r = Math.floor(i / n),
      c = i % n;
    return v === 0 &&
      (stats.rows[r] === puzzle.row_clues[r] ||
        stats.cols[c] === puzzle.col_clues[c])
      ? -1
      : v;
  });
}
