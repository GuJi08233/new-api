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

export const SIZES = [5, 6, 7];

// Same mask order and high-word LCG as pkg/galaxies. Only parity tests
// generate boards locally. The game always uses fresh public server clues.
const shapes = [
  ['##'],
  ['#', '#'],
  ['##', '##'],
  ['###'],
  ['#', '#', '#'],
  ['####'],
  ['#', '#', '#', '#'],
  ['###', '###'],
  ['##', '##', '##'],
  ['##.', '.##'],
  ['.##', '##.'],
  ['#.', '##', '.#'],
  ['.#', '##', '#.'],
  ['.#.', '###', '.#.'],
  ['##.', '.#.', '.##'],
  ['.##', '.#.', '##.'],
  ['#..', '###', '..#'],
  ['..#', '###', '#..'],
  ['###.', '.###'],
  ['.###', '###.'],
  ['#.', '##', '##', '.#'],
  ['.#', '##', '##', '#.'],
  ['##.', '###', '.##'],
  ['.##', '###', '##.'],
  ['#.#', '###', '#.#'],
  ['###', '.#.', '###'],
];

export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !SIZES[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const n = SIZES[level - 1];
  for (let attempt = 0; attempt <= 32; attempt++) {
    if (attempt === 32) seed = 1;
    const solution = Array.from({ length: n }, () => Array(n).fill(-1));
    const centers = [];
    let free = n * n,
      singles = 0,
      bent = false;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (solution[r][c] >= 0) continue;
        const options = shapes.filter((shape) => {
          const left = c - shape[0].indexOf('#');
          if (left < 0 || left + shape[0].length > n || r + shape.length > n)
            return false;
          return shape.every((line, y) =>
            [...line].every(
              (ch, x) => ch !== '#' || solution[r + y][left + x] === -1,
            ),
          );
        });
        let shape = ['#'];
        if (options.length) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          shape = options[Math.floor((seed * options.length) / 0x100000000)];
        } else singles++;
        const left = c - shape[0].indexOf('#');
        const dr = 2 * r + shape.length - 1,
          dc = 2 * left + shape[0].length - 1;
        shape.forEach((line, y) =>
          [...line].forEach((ch, x) => {
            if (ch === '#') solution[r + y][left + x] = centers.length;
            else bent = true;
          }),
        );
        free -= (1 + (dr % 2)) * (1 + (dc % 2));
        centers.push([dr, dc]);
      }
    }
    if (bent && singles <= n - 2 && centers.length > n && free >= 2 * n)
      return { puzzle: { level, size: n, centers }, solution };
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

function anchors(puzzle) {
  const { size: n, centers, level } = puzzle ?? {};
  if (
    !Number.isInteger(level) ||
    !SIZES.includes(n) ||
    n !== SIZES[level - 1] ||
    !Array.isArray(centers) ||
    !centers.length ||
    centers.length > n * n
  )
    return null;
  const owners = Array(n * n).fill(-1);
  for (const [k, center] of centers.entries()) {
    if (
      !Array.isArray(center) ||
      center.length !== 2 ||
      !inRange(center[0], 2 * n - 2) ||
      !inRange(center[1], 2 * n - 2)
    )
      return null;
    const [y, x] = center;
    for (let r = Math.floor(y / 2); r <= Math.ceil(y / 2); r++) {
      for (let c = Math.floor(x / 2); c <= Math.ceil(x / 2); c++) {
        if (owners[r * n + c] !== -1) return null;
        owners[r * n + c] = k;
      }
    }
  }
  return owners;
}

export function validPuzzle(puzzle) {
  return !!anchors(puzzle);
}

function record(value, count) {
  return (
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    Object.keys(value).length === count
  );
}

export function validSession(value) {
  return (
    record(value, 4) &&
    validPuzzle(value) &&
    value.centers.length > value.size &&
    value.centers.length < value.size ** 2
  );
}

// Vertical boundaries first, then horizontal ones. An index always refers
// to a full-board edge, even while the viewport shows a subset of columns.
export function edgesFor(puzzle) {
  const n = puzzle.size,
    owners = anchors(puzzle);
  return Array.from({ length: 2 * n * (n - 1) }, (_, i) => {
    const vertical = i < n * (n - 1);
    const offset = i % (n * (n - 1)),
      stride = vertical ? n - 1 : n;
    const r = Math.floor(offset / stride),
      c = offset % stride;
    const a = r * n + c,
      b = a + (vertical ? 1 : n);
    return {
      i,
      r,
      c,
      a,
      b,
      vertical,
      fixed: owners[a] >= 0 && owners[a] === owners[b],
    };
  });
}

export function initialMarks({ size: n }) {
  return Array(2 * n * (n - 1)).fill(0);
}

function validMarks(marks, n) {
  return (
    Array.isArray(marks) &&
    marks.length === 2 * n * (n - 1) &&
    Array.from(marks).every((v) => v === -1 || inRange(v, 1))
  );
}

export function parseDraft(value) {
  if (!record(value, 2) || !SIZES.some((n) => validMarks(value.marks, n)))
    return null;
  return { session_id: value.session_id, marks: value.marks };
}

export function restoreMarks(puzzle, saved) {
  if (
    !validMarks(saved, puzzle.size) ||
    edgesFor(puzzle).some(({ fixed, i }) => fixed && saved[i] !== 0)
  )
    return initialMarks(puzzle);
  return saved;
}

// A dot keeps an edge open. Edges internal to a star's anchor are
// permanently open. Every other open edge joins its neighboring cells.
export function analyze(puzzle, marks) {
  const owners = anchors(puzzle);
  if (!owners || !validMarks(marks, puzzle.size)) return { solved: false };
  const n = puzzle.size,
    links = Array.from({ length: n * n }, () => []);
  for (const { a, b, i, fixed } of edgesFor(puzzle)) {
    if (fixed && marks[i] !== 0) return { solved: false };
    if (marks[i] === 1) continue;
    links[a].push(b);
    links[b].push(a);
  }
  const cells = Array(n * n);
  const violations = new Set();
  let lit = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i]) continue;
    const group = { status: 'lit', owner: -1 },
      queue = [i];
    cells[i] = group;
    const stars = new Set();
    for (const a of queue) {
      if (owners[a] >= 0) stars.add(owners[a]);
      for (const b of links[a]) {
        if (cells[b]) continue;
        cells[b] = group;
        queue.push(b);
      }
    }
    if (!stars.size) group.status = 'missing';
    else if (stars.size > 1) group.status = 'multiple';
    else {
      [group.owner] = stars;
      const [y, x] = puzzle.centers[group.owner];
      const symmetric = queue.every((a) => {
        const r = y - Math.floor(a / n),
          c = x - (a % n);
        return r >= 0 && c >= 0 && r < n && c < n && cells[r * n + c] === group;
      });
      if (symmetric) lit++;
      else group.status = 'asymmetric';
    }
    if (group.status !== 'lit') violations.add(group.status);
  }
  const solved = violations.size === 0;
  const regions = solved
    ? Array.from({ length: n }, (_, r) =>
        cells.slice(r * n, (r + 1) * n).map((v) => v.owner),
      )
    : null;
  return { cells, violations, lit, solved, regions };
}

function matrix(grid, n, count) {
  return (
    Array.isArray(grid) &&
    grid.length === n &&
    Array.from(grid).every(
      (row) =>
        Array.isArray(row) &&
        row.length === n &&
        Array.from(row).every((k) => inRange(k, count - 1)),
    )
  );
}

export function verify(puzzle, regions) {
  if (
    !validPuzzle(puzzle) ||
    !matrix(regions, puzzle.size, puzzle.centers.length)
  )
    return false;
  const flat = regions.flat();
  const marks = edgesFor(puzzle).map(({ a, b }) => Number(flat[a] !== flat[b]));
  const result = analyze(puzzle, marks);
  return (
    result.solved && result.cells.every(({ owner }, i) => owner === flat[i])
  );
}

// Only a solved partition may enter the retry queue. A half turn reverses
// reading order, so each region's first and last cells recover its center.
// The server independently checks the actual session's public clues.
export function validReplay(payload) {
  const grid = payload?.regions,
    n = grid?.length;
  if (!record(payload, 2) || !SIZES.includes(n) || !matrix(grid, n, n * n))
    return false;
  const flat = grid.flat(),
    count = new Set(flat).size;
  if (count <= n || count === n * n || Math.max(...flat) !== count - 1)
    return false;
  const centers = Array.from({ length: count }, (_, k) => {
    const first = flat.indexOf(k),
      last = flat.lastIndexOf(k);
    return [
      Math.floor(first / n) + Math.floor(last / n),
      (first % n) + (last % n),
    ];
  });
  return verify({ size: n, level: SIZES.indexOf(n) + 1, centers }, grid);
}
