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

export const LEVELS = [5, 7, 9].map((size, i) => ({
  level: i + 1,
  size,
  max_digit: size,
}));

function inRange(value, limit) {
  return (
    Number.isInteger(value) &&
    value >= 0 &&
    value < limit &&
    !Object.is(value, -0)
  );
}

function pick(rng, limit) {
  rng.value = (Math.imul(rng.value, 1664525) + 1013904223) >>> 0;
  return Math.floor((rng.value * limit) / 0x100000000);
}

function neighbors(cell, size) {
  return [
    cell < size ? -1 : cell - size,
    cell + size >= size * size ? -1 : cell + size,
    cell % size === 0 ? -1 : cell - 1,
    cell % size === size - 1 ? -1 : cell + 1,
  ];
}

// Same path reversals, cut order and fallback as pkg/fillomino.
function partition(size, count, rng) {
  const path = Array.from({ length: size * size }, (_, i) =>
    Math.floor(i / size) % 2 ? i + size - 1 - 2 * (i % size) : i,
  );
  for (let i = 0; i < path.length * 2; i++) {
    const next = neighbors(path[0], size)[pick(rng, 4)];
    if (next < 0 || next === path[1]) continue;
    for (let a = 0, b = path.indexOf(next) - 1; a < b; a++, b--)
      [path[a], path[b]] = [path[b], path[a]];
  }
  const values = Array(path.length);
  for (let attempt = 0; attempt < 32; attempt++) {
    values.fill(0);
    const regions = [];
    let start = 0;
    while (start < path.length && regions.length < count) {
      const limit = Math.min(path.length - start, size);
      const offset = pick(rng, limit);
      let cut = 0;
      candidates: for (let i = 0; i < limit; i++) {
        const n = 1 + ((offset + i) % limit);
        for (let j = start; j < start + n; j++) {
          for (const next of neighbors(path[j], size)) {
            if (next >= 0 && values[next] === n) continue candidates;
          }
        }
        cut = n;
        break;
      }
      if (!cut) break;
      const region = path.slice(start, start + cut);
      for (const cell of region) values[cell] = cut;
      regions.push(region);
      start += cut;
    }
    if (start === path.length) return regions;
  }
  const regions = [];
  for (let r = 0; r < size; r++) {
    const row = Array.from({ length: size }, (_, c) => r * size + c);
    if (r % 2) regions.push(row.splice(0, 1 + pick(rng, size - 1)));
    regions.push(row);
  }
  return regions;
}

export function blank(size) {
  return Array.from({ length: size }, () => Array(size).fill(0));
}

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !LEVELS[level - 1] ||
    !inRange(seed, 0x100000000)
  )
    throw new RangeError('Invalid Fillomino level or seed');
  const spec = LEVELS[level - 1];
  const { size } = spec;
  const rng = { value: seed };
  const count = [12, 19, 26][level - 1];
  const regions = partition(size, count, rng);
  const clues = blank(size),
    solution = blank(size);
  const hidden = [];
  for (const region of regions) {
    const hint = pick(rng, region.length);
    region.forEach((cell, i) => {
      const r = Math.floor(cell / size),
        c = cell % size;
      solution[r][c] = region.length;
      if (i === hint) clues[r][c] = region.length;
      else hidden.push(cell);
    });
  }
  for (let j = regions.length; j < count; j++) {
    const i = pick(rng, hidden.length);
    const r = Math.floor(hidden[i] / size),
      c = hidden[i] % size;
    clues[r][c] = solution[r][c];
    hidden[i] = hidden[hidden.length - 1];
    hidden.pop();
  }
  return { puzzle: { ...spec, clues }, solution };
}

export function validMarks(grid, puzzle) {
  if (
    !Array.isArray(grid) ||
    !LEVELS.some(({ size }) => size === grid.length) ||
    (puzzle && grid.length !== puzzle.size)
  )
    return false;
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    if (!Array.isArray(row) || row.length !== grid.length) return false;
    for (let c = 0; c < row.length; c++) {
      if (!inRange(row[c], grid.length + 1)) return false;
      const clue = puzzle?.clues[r][c];
      if (clue && row[c] !== clue) return false;
    }
  }
  return true;
}

export function validPuzzle(puzzle) {
  if (!Number.isInteger(puzzle?.level)) return false;
  const spec = LEVELS[puzzle.level - 1];
  return (
    !!spec &&
    puzzle.size === spec.size &&
    puzzle.max_digit === spec.max_digit &&
    validMarks(puzzle.clues) &&
    puzzle.clues.length === spec.size
  );
}

export function validSession(session) {
  return (
    Number.isSafeInteger(session?.session_id) &&
    session.session_id > 0 &&
    Object.keys(session).length === 5 &&
    validPuzzle(session)
  );
}

// The board includes its immutable clues. Use the same components for
// feedback while editing and for deciding whether to enable submission.
export function analyze(grid) {
  const size = grid.length;
  const states = blank(size);
  const seen = new Set();
  let solved = true,
    conflict = false;
  for (let start = 0; start < size * size; start++) {
    if (seen.has(start)) continue;
    const r = Math.floor(start / size),
      c = start % size,
      value = grid[r][c];
    if (!value) {
      states[r][c] = 'empty';
      solved = false;
      continue;
    }
    seen.add(start);
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      for (const next of neighbors(queue[i], size)) {
        if (
          next < 0 ||
          seen.has(next) ||
          grid[Math.floor(next / size)][next % size] !== value
        )
          continue;
        seen.add(next);
        queue.push(next);
      }
    }
    const state =
      queue.length === value
        ? 'complete'
        : queue.length > value
          ? 'over'
          : 'open';
    if (state !== 'complete') solved = false;
    if (state === 'over') conflict = true;
    for (const cell of queue)
      states[Math.floor(cell / size)][cell % size] = state;
  }
  return { states, solved, conflict };
}

export function verify(puzzle, grid) {
  return (
    validPuzzle(puzzle) && validMarks(grid, puzzle) && analyze(grid).solved
  );
}

export function validGrid(grid, puzzle) {
  return verify(puzzle, grid);
}

export function validRule(rule) {
  return (
    Array.isArray(rule?.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.every(
      (tier) =>
        Number.isInteger(tier?.score) &&
        tier.score >= 1 &&
        tier.score <= LEVELS.length &&
        Number.isFinite(tier.coins) &&
        tier.coins >= 0,
    )
  );
}

export function matchesReceipt(payload, data) {
  return (
    validReplay(payload) &&
    data?.session_id === payload.session_id &&
    Number.isInteger(data.score) &&
    LEVELS[data.score - 1]?.size === payload.grid.length &&
    Number.isFinite(data.reward) &&
    data.reward >= 0 &&
    Number.isFinite(data.balance) &&
    Number.isSafeInteger(data.progress?.plays_today) &&
    data.progress.plays_today >= 0 &&
    validRule(data.rule)
  );
}

export function parseDraft(value) {
  if (
    !Number.isSafeInteger(value?.session_id) ||
    value.session_id <= 0 ||
    Object.keys(value).length !== 2
  )
    return null;
  // Older drafts stored only editable cells under "grid".
  const marks = value.marks ?? value.grid;
  return validMarks(marks) ? { session_id: value.session_id, marks } : null;
}

export function validReplay(payload) {
  return (
    Number.isSafeInteger(payload?.session_id) &&
    payload.session_id > 0 &&
    Object.keys(payload).length === 2 &&
    validMarks(payload.grid) &&
    analyze(payload.grid).solved
  );
}
