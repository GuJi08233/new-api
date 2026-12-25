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

function inRange(value, max) {
  return (
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= max
  );
}

// Walk one orthogonally connected white component. A pencil dot is white.
function flood(cells, n, start, seen, queue) {
  let tail = 1;
  seen[start] = 1;
  queue[0] = start;
  for (let head = 0; head < tail; head++) {
    const i = queue[head];
    for (let d = 0; d < 4; d++) {
      if ((d === 0 && i % n === 0) || (d === 1 && i % n === n - 1)) continue;
      const j = i + (d === 0 ? -1 : d === 1 ? 1 : d === 2 ? -n : n);
      if (j < 0 || j >= cells.length || seen[j] || cells[j] === 1) continue;
      seen[j] = 1;
      queue[tail++] = j;
    }
  }
  return tail;
}

// Assign each interior white edge its run ID. A wall can use an ID
// only once. Edges touching a black cell have no such restriction.
function partition(cells, n, pick) {
  const area = n * n;
  const runs = new Uint8Array(2 * area);
  const used = new Uint8Array(2 * area + 1);
  let id = 0;
  for (const step of [1, n]) {
    for (let line = 0; line < n; line++) {
      let previousWhite = false;
      for (let k = 0; k < n; k++) {
        const i = line * (n / step) + k * step;
        if (!cells[i]) {
          if (!previousWhite) id++;
          else runs[(step === 1 ? 0 : area) + i] = id;
        }
        previousWhite = !cells[i];
      }
    }
  }
  const rooms = [{ row: 0, col: 0, height: n, width: n, clue: 0 }];
  const options = [];
  for (let i = 0; i < rooms.length;) {
    const room = rooms[i];
    const top = room.row * n + room.col;
    options.length = 0;
    if (room.width * room.height > 4) {
      for (const vertical of [true, false]) {
        const extent = vertical ? room.width : room.height;
        const length = vertical ? room.height : room.width;
        const stride = vertical ? n : 1;
        nextCut: for (let offset = 1; offset < extent; offset++) {
          if (Math.min(offset, extent - offset) * length < 2) continue;
          const first = vertical ? top + offset : area + top + offset * n;
          for (let k = 0; k < length; k++) {
            if (used[runs[first + k * stride]]) continue nextCut;
          }
          options.push({ vertical, offset, first, stride, length });
        }
      }
    }
    if (!options.length) {
      i++;
      continue;
    }
    const wall = options[pick(options.length)];
    for (let k = 0; k < wall.length; k++) {
      const run = runs[wall.first + k * wall.stride];
      if (run) used[run] = 1;
    }
    const other = { ...room };
    if (wall.vertical) {
      room.width = wall.offset;
      other.col += wall.offset;
      other.width -= wall.offset;
    } else {
      room.height = wall.offset;
      other.row += wall.offset;
      other.height -= wall.offset;
    }
    rooms.push(other);
  }
  return rooms;
}

// Parity with pkg/heyawake. Live rounds receive only server clues.
export function generate(level, seed) {
  if (
    !Number.isInteger(level) ||
    !SIZES[level - 1] ||
    !inRange(seed, 0xffffffff)
  )
    return null;
  const pick = (bound) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * bound) / 0x100000000);
  };
  const n = SIZES[level - 1];
  const area = n * n;
  const cells = new Uint8Array(area);
  const order = Array.from({ length: area }, (_, i) => i);
  const seen = new Uint8Array(area);
  const queue = new Uint8Array(area);
  let blacks = 0;
  for (
    let left = area;
    left > 0 && blacks < Math.floor((area * 28) / 100);
    left--
  ) {
    const k = pick(left);
    const i = order[k],
      c = i % n;
    order[k] = order[left - 1];
    if (
      (c && cells[i - 1]) ||
      (c < n - 1 && cells[i + 1]) ||
      cells[i - n] ||
      cells[i + n]
    )
      continue;
    cells[i] = 1;
    if (
      flood(cells, n, cells.indexOf(0), seen.fill(0), queue) !==
      area - blacks - 1
    ) {
      cells[i] = 0;
      continue;
    }
    blacks++;
  }
  let rooms,
    best = Infinity;
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = partition(cells, n, pick);
    const largest = Math.max(...candidate.map((r) => r.width * r.height));
    const cost =
      Math.max(0, largest - 2 * n) + n * Math.max(0, n + 1 - candidate.length);
    if (cost < best) {
      rooms = candidate;
      best = cost;
    }
    if (!best) break;
  }
  const choices = [];
  let reserved = false;
  for (const [i, room] of rooms.entries()) {
    for (let r = room.row; r < room.row + room.height; r++) {
      for (let c = room.col; c < room.col + room.width; c++)
        room.clue += cells[r * n + c];
    }
    if (room.clue && !reserved) reserved = true;
    else choices.push(i);
  }
  const hide = Math.max(1, Math.floor((rooms.length * (level + 1)) / 12));
  for (let i = 0; i < hide; i++) {
    const k = pick(choices.length);
    rooms[choices[k]].clue = -1;
    choices[k] = choices[choices.length - 1];
    choices.pop();
  }
  const solution = Array.from({ length: n }, (_, r) =>
    Array.from(cells.subarray(r * n, r * n + n)),
  );
  return { puzzle: { level, size: n, rooms }, solution };
}

function roomMap(puzzle) {
  const { level, size: n, rooms } = puzzle ?? {};
  if (
    !Number.isInteger(level) ||
    !SIZES.includes(n) ||
    n !== SIZES[level - 1] ||
    !Array.isArray(rooms) ||
    rooms.length < 2 ||
    rooms.length > n * n
  )
    return null;
  const owner = Array(n * n).fill(-1);
  for (const [k, room] of rooms.entries()) {
    const { row, col, height, width, clue } = room ?? {};
    if (
      !room ||
      Object.keys(room).length !== 5 ||
      !inRange(height, n) ||
      !height ||
      !inRange(width, n) ||
      !width ||
      !inRange(row, n - height) ||
      !inRange(col, n - width) ||
      !(clue === -1 || inRange(clue, Math.ceil((width * height) / 2)))
    )
      return null;
    for (let r = row; r < row + height; r++) {
      for (let c = col; c < col + width; c++) {
        if (owner[r * n + c] !== -1) return null;
        owner[r * n + c] = k;
      }
    }
  }
  return owner.includes(-1) ? null : owner;
}

export function validPuzzle(puzzle) {
  return !!roomMap(puzzle);
}

function record(value, count) {
  return (
    Number.isSafeInteger(value?.session_id) &&
    value.session_id > 0 &&
    !Array.isArray(value) &&
    Object.keys(value).length === count
  );
}

export function validSession(value) {
  return (
    record(value, 4) &&
    validPuzzle(value) &&
    value.rooms.some((room) => room.clue > 0)
  );
}

export function initialMarks(puzzle) {
  return Array(puzzle.size ** 2).fill(0);
}

function validMarks(marks, n) {
  if (!Array.isArray(marks) || marks.length !== n * n) return false;
  for (const mark of marks) if (!inRange(mark, 2)) return false;
  return true;
}

export function parseDraft(value) {
  if (!record(value, 2) || !SIZES.some((n) => validMarks(value.marks, n)))
    return null;
  return { session_id: value.session_id, marks: value.marks };
}

export function restoreMarks(puzzle, saved) {
  return validMarks(saved, puzzle.size) ? saved : initialMarks(puzzle);
}

function binaryGrid(grid, n) {
  if (!Array.isArray(grid) || grid.length !== n) return false;
  for (const row of grid) {
    if (!Array.isArray(row) || row.length !== n) return false;
    for (const cell of row) if (!inRange(cell, 1)) return false;
  }
  return true;
}

function adjacentBlacks(cells, n) {
  const adjacent = new Set();
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== 1) continue;
    if (i % n && cells[i - 1] === 1) adjacent.add(i - 1).add(i);
    if (cells[i - n] === 1) adjacent.add(i - n).add(i);
  }
  return adjacent;
}

// A recovered payload contains no room metadata. Check every invariant
// available locally and let the server validate the session's exact clues.
export function validReplay(payload) {
  const grid = payload?.grid,
    n = grid?.length;
  if (!record(payload, 2) || !SIZES.includes(n) || !binaryGrid(grid, n))
    return false;
  const cells = grid.flat();
  const start = cells.indexOf(0);
  return (
    start >= 0 &&
    cells.includes(1) &&
    !adjacentBlacks(cells, n).size &&
    flood(cells, n, start, [], []) === cells.filter((v) => !v).length
  );
}

export function analyze(puzzle, marks) {
  const owner = roomMap(puzzle);
  if (!owner || !validMarks(marks, puzzle.size)) return { solved: false };
  const { rooms, size: n } = puzzle;
  const counts = Array(rooms.length).fill(0);
  const adjacent = adjacentBlacks(marks, n);
  const over = new Set(),
    islands = new Set(),
    horizontal = new Set(),
    vertical = new Set();
  const seen = [],
    components = [];
  let largest = [];
  for (let i = 0; i < marks.length; i++) {
    if (marks[i] === 1) {
      counts[owner[i]]++;
    } else if (!seen[i]) {
      const part = [];
      flood(marks, n, i, seen, part);
      components.push(part);
      if (part.length > largest.length) largest = part;
    }
  }
  for (const part of components) {
    if (part !== largest) for (const i of part) islands.add(i);
  }
  let matched = 0,
    total = 0;
  for (const [k, room] of rooms.entries()) {
    if (room.clue < 0) continue;
    total++;
    if (counts[k] === room.clue) matched++;
    if (counts[k] > room.clue) over.add(k);
  }
  for (const step of [1, n]) {
    const violations = step === 1 ? horizontal : vertical;
    for (let line = 0; line < n; line++) {
      const base = line * (n / step);
      let start = 0,
        borders = 0;
      for (let k = 0; k <= n; k++) {
        const i = base + k * step;
        if (k === n || marks[i] === 1) {
          if (borders >= 2) {
            for (let j = start; j < k; j++) violations.add(base + j * step);
          }
          start = k + 1;
          borders = 0;
        } else if (k > start && owner[i] !== owner[i - step]) borders++;
      }
    }
  }
  const solved =
    matched === total &&
    !adjacent.size &&
    components.length === 1 &&
    !horizontal.size &&
    !vertical.size;
  const grid = solved
    ? Array.from({ length: n }, (_, r) =>
        marks.slice(r * n, r * n + n).map((m) => Number(m === 1)),
      )
    : null;
  return {
    solved,
    grid,
    owner,
    counts,
    matched,
    total,
    over,
    adjacent,
    islands,
    horizontal,
    vertical,
  };
}

export function verify(puzzle, grid) {
  return (
    SIZES.includes(puzzle?.size) &&
    binaryGrid(grid, puzzle.size) &&
    analyze(puzzle, grid.flat()).solved
  );
}
