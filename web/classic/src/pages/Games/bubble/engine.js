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

// Mirror pkg/bubble. A negative shot swaps before firing at |shot| degrees.
export const COLUMNS = 8;
export const ROWS = 11;
const CELLS = (ROWS + 1) * COLUMNS;
const DIAMETER = 1000;
export const RADIUS = DIAMETER / 2;
export const PITCH = 866;
export const WIDTH = COLUMNS * DIAMETER;
export const HEIGHT = 12000;
export const LAUNCH_Y = 11200;
export const LINE_Y = (ROWS - 1) * PITCH + DIAMETER + 100;
export const MIN_ANGLE = 15;
export const MAX_ANGLE = 165;
export const MAX_SHOTS = 1000;
export const TICKS_PER_SECOND = 240;
const MIN_SHOT_TICKS = 48;
export const MISS_LIMIT = 6;
export const CLEAR_BONUS = 500;

// round(100 * sin(degrees)), mirrored for the second quadrant.
const sine = [
  0, 2, 3, 5, 7, 9, 10, 12, 14, 16, 17, 19, 21, 22, 24, 26, 28, 29, 31, 33, 34,
  36, 37, 39, 41, 42, 44, 45, 47, 48, 50, 52, 53, 54, 56, 57, 59, 60, 62, 63,
  64, 66, 67, 68, 69, 71, 72, 73, 74, 75, 77, 78, 79, 80, 81, 82, 83, 84, 85,
  86, 87, 87, 88, 89, 90, 91, 91, 92, 93, 93, 94, 95, 95, 96, 96, 97, 97, 97,
  98, 98, 98, 99, 99, 99, 99, 100, 100, 100, 100, 100, 100,
];

export const grids = [0, 1].map((offset) =>
  Array.from({ length: CELLS }, (_, i) => {
    const row = Math.floor(i / COLUMNS);
    const col = i % COLUMNS;
    const shift = (row + offset) & 1;
    if (col >= COLUMNS - shift) return null;
    const neighbors = [];
    for (let r = Math.max(0, row - 1); r <= Math.min(ROWS, row + 1); r++) {
      const last = COLUMNS - 1 - ((r + offset) & 1);
      for (let c = Math.max(0, col - 1); c <= Math.min(last, col + 1); c++) {
        if (r === row ? c !== col : c === col || c === col + 2 * shift - 1) {
          neighbors.push(r * COLUMNS + c);
        }
      }
    }
    return {
      x: RADIUS + col * DIAMETER + shift * RADIUS,
      y: RADIUS + row * PITCH,
      neighbors,
    };
  }),
);

function random(g, n) {
  g.seed = (Math.imul(g.seed, 1664525) + 1013904223) >>> 0;
  return (g.seed >>> 8) % n;
}

function fillRow(g, row) {
  const start = row * COLUMNS;
  const end = start + COLUMNS - ((row + g.offset) & 1);
  for (let i = start; i < end; i++) {
    g.board[i] =
      i > start && random(g, 4) === 0 ? g.board[i - 1] : 1 + random(g, 6);
  }
}

function reload(g) {
  const colors = [1, 2, 3, 4, 5, 6].filter((c) => g.board.includes(c));
  g.current = colors.includes(g.next)
    ? g.next
    : colors[random(g, colors.length)];
  g.next = colors[random(g, colors.length)];
}

function newRound(g) {
  g.round++;
  g.offset = 0;
  g.misses = 0;
  const rows = Math.min(6, 4 + Math.floor((g.round - 1) / 2));
  for (let row = 0; row < rows; row++) fillRow(g, row);
  reload(g);
}

export function createGame(seed) {
  const g = {
    seed: seed >>> 0,
    board: Array(CELLS).fill(0),
    offset: 0,
    current: 0,
    next: 0,
    round: 0,
    combo: 0,
    misses: 0,
    shots: 0,
    score: 0,
    popped: 0,
    dropped: 0,
    ticks: 0,
    over: false,
  };
  newRound(g);
  return g;
}

// The guide and the animated shot use the same integer path as replay.
// Retain only the first reflection for the guide, even on shallow shots.
export function trace(g, angle) {
  if (!Number.isInteger(angle) || angle < MIN_ANGLE || angle > MAX_ANGLE)
    return null;
  const grid = grids[g.offset];
  const a = Math.min(angle, 180 - angle);
  let dx = angle > 90 ? -sine[90 - a] : sine[90 - a];
  const dy = sine[a];
  let x = WIDTH / 2,
    y = LAUNCH_Y;
  const path = [x, y];
  const guide = [[x, y]];
  let ticks = 0;
  flight: while (y > RADIUS) {
    ticks++;
    x += dx;
    y -= dy;
    if (x < RADIUS || x > WIDTH - RADIUS) {
      const wall = x < RADIUS ? RADIUS : WIDTH - RADIUS;
      if (guide.length < 3)
        guide.push([wall, y + Math.trunc(((x - wall) * dy) / dx)]);
      x = 2 * wall - x;
      dx = -dx;
    }
    path.push(x, y);
    const first =
      Math.max(0, Math.floor((y - RADIUS - DIAMETER) / PITCH)) * COLUMNS;
    const end =
      Math.min(ROWS, Math.floor((y - RADIUS + DIAMETER) / PITCH) + 1) * COLUMNS;
    for (let i = first; i < end; i++) {
      if (!g.board[i]) continue;
      const ox = x - grid[i].x,
        oy = y - grid[i].y;
      if (ox * ox + oy * oy <= 900 * 900) break flight;
    }
  }
  const visible = guide.length < 3;
  if (visible) guide.push([x, y]);
  let best = Infinity,
    cell;
  for (let i = 0; i < CELLS; i++) {
    const h = grid[i];
    if (!h || g.board[i]) continue;
    const ox = x - h.x,
      oy = y - h.y;
    const d = ox * ox + oy * oy;
    if (d >= best) continue;
    if (i < COLUMNS || h.neighbors.some((n) => g.board[n])) {
      best = d;
      cell = i;
    }
  }
  return { cell, ticks: Math.max(ticks, MIN_SHOT_TICKS), path, guide, visible };
}

function flood(g, start) {
  const color = g.board[start];
  const seen = new Set();
  if (start !== undefined) seen.add(start);
  else {
    for (let i = 0; i < COLUMNS; i++) if (g.board[i]) seen.add(i);
  }
  // Set iteration visits newly added neighbors in insertion order.
  for (const i of seen) {
    for (const n of grids[g.offset][i].neighbors) {
      if (g.board[n] && (!color || g.board[n] === color)) seen.add(n);
    }
  }
  return seen;
}

export function shoot(g, shot) {
  if (g.over || !Number.isInteger(shot)) return null;
  const result = trace(g, Math.abs(shot));
  if (!result) return null;
  if (shot < 0) [g.current, g.next] = [g.next, g.current];
  const { cell, ticks } = result;
  result.color = g.current;
  result.popped = [];
  result.dropped = [];
  g.shots++;
  g.ticks += ticks;
  g.board[cell] = g.current;
  g.over = g.shots === MAX_SHOTS || cell >= ROWS * COLUMNS;
  if (cell >= ROWS * COLUMNS) return result;

  const group = flood(g, cell);
  if (group.size >= 3) {
    for (const i of group) {
      result.popped.push(i);
      g.board[i] = 0;
    }
    const anchored = flood(g);
    for (let i = 0; i < CELLS; i++) {
      if (g.board[i] && !anchored.has(i)) {
        result.dropped.push(i);
        g.board[i] = 0;
      }
    }
    g.combo = Math.min(g.combo + 1, 5);
    g.popped += group.size;
    g.dropped += result.dropped.length;
    g.score += (10 * group.size + 20 * result.dropped.length) * g.combo;
    if (!anchored.size) {
      g.score += CLEAR_BONUS;
      newRound(g);
      return result;
    }
  } else {
    g.combo = 0;
    g.misses++;
    if (g.misses === MISS_LIMIT) {
      g.misses = 0;
      g.offset ^= 1;
      g.board.copyWithin(COLUMNS, 0);
      g.board.fill(0, 0, COLUMNS);
      fillRow(g, 0);
      if (g.board.slice(ROWS * COLUMNS).some(Boolean)) {
        g.over = true;
        return result;
      }
    }
  }
  reload(g);
  return result;
}

export function replay(seed, shots) {
  if (!Array.isArray(shots) || !shots.length || shots.length > MAX_SHOTS)
    return null;
  const g = createGame(seed);
  for (const shot of shots) if (!shoot(g, shot)) return null;
  return g;
}
