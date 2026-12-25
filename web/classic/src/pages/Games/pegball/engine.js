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

// Hundredths of a pixel. Keep these tables and truncating operations in
// lockstep with pkg/pegball. Frame timing only decides how many ticks to run.
export const MAX_ANGLE = 75;
export const MAX_SHOTS = 60;
export const TICKS_PER_SECOND = 240;
export const MAX_SHOT_TICKS = 8 * TICKS_PER_SECOND;
export const CLEAR_BONUS = 5;
export const WIDTH = 42000;
export const HEIGHT = 54000;
export const LAUNCH_Y = 3200;
export const FLOOR = 50800;
export const BALL_RADIUS = 700;
export const PEG_RADIUS = 1050;
export const CUP_HALF = 4700;
const CONTACT = BALL_RADIUS + PEG_RADIUS;
export const BLUE = 1,
  ORANGE = 2,
  PURPLE = 3,
  GREEN = 4;
const SINE = [
  0, 3, 5, 8, 10, 13, 16, 18, 21, 23, 26, 29, 31, 34, 36, 39, 41, 44, 46, 49,
  51, 54, 56, 59, 61, 63, 66, 68, 70, 73, 75, 77, 79, 82, 84, 86, 88, 90, 92,
  94, 96, 98, 100, 102, 104, 106, 108, 110, 111, 113, 115, 117, 118, 120, 121,
  123, 124, 126, 127, 129, 130, 131, 132, 134, 135, 136, 137, 138, 139, 140,
  141, 142, 143, 143, 144, 145, 146, 146, 147, 147, 148, 148, 149, 149, 149,
  149, 150, 150, 150, 150, 150,
];
const CHARTS = [
  [
    '..#.....#..',
    '....#.#....',
    '.#...#...#.',
    '...#.#.#...',
    '..#..#..#..',
    '#..##.##..#',
    '..#..#..#..',
    '...#.#.#...',
    '.#...#...#.',
    '....#.#....',
    '..#.....#..',
  ],
  [
    '...##.##...',
    '..#.....#..',
    '.#.#...#.#.',
    '#.#..#..#.#',
    '#..##.##..#',
    '#.#..#..#.#',
    '#..##.##..#',
    '#.#..#..#.#',
    '.#.#...#.#.',
    '..#.....#..',
    '...##.##...',
  ],
  [
    '..##..###..',
    '.#..##...#.',
    '#..#...#..#',
    '#.#.###.#.#',
    '..##...#..#',
    '.#.#.#.#.#.',
    '#..#...##..',
    '#.#.###.#.#',
    '#..#...#..#',
    '.#...##..#.',
    '..###..##..',
  ],
];
export const LEVELS = CHARTS.length;

function loadChart(g) {
  g.pegs = [];
  g.oranges = 5 + 2 * g.cleared;
  const chart = CHARTS[g.cleared];
  for (let row = 0; row < chart.length; row++) {
    for (let col = 0; col < chart[row].length; col++) {
      if (chart[row][col] === '#')
        g.pegs.push({ x: 3000 + col * 3600, y: 9400 + row * 3600, kind: BLUE });
    }
  }
  const pegs = g.pegs;
  for (let i = 0; i < g.oranges; i++) pegs[i].kind = ORANGE;
  pegs[g.oranges].kind = GREEN;
  pegs[g.oranges + 1].kind = PURPLE;
  pegs[g.oranges + 2].kind = PURPLE;
  for (let i = pegs.length - 1; i > 0; i--) {
    g.seed = (Math.imul(g.seed, 1664525) + 1013904223) >>> 0;
    const j = (g.seed >>> 8) % (i + 1);
    [pegs[i].kind, pegs[j].kind] = [pegs[j].kind, pegs[i].kind];
  }
}

export function createGame(seed) {
  const g = {
    seed: seed >>> 0,
    balls: 10,
    cleared: 0,
    score: 0,
    ticks: 0,
    shots: 0,
    caught: 0,
    over: false,
    flying: false,
    flight: [],
    last: null,
    boost: 1,
  };
  loadChart(g);
  return g;
}

export function cupX(ticks) {
  const phase = (ticks * 60) % 64000;
  return 5000 + Math.min(phase, 64000 - phase);
}

const HEAT = [10, 10, 5, 3, 2];
export function multiplier(g) {
  const combo = g.flying
    ? (1 + Math.trunc(g.last.hits.length / 4)) * g.boost
    : 1;
  return (HEAT[g.oranges] ?? 1) * combo;
}

function projectile(angle) {
  const a = Math.abs(angle);
  return {
    x: WIDTH / 2,
    y: LAUNCH_Y,
    vx: angle < 0 ? -SINE[a] : SINE[a],
    vy: SINE[90 - a],
  };
}

// Mirror ball.graze in Go. Solve for the incoming contact on this tick,
// including tangency. All products fit in JS's exact integer range.
function graze(b, dx, dy, dot, excess) {
  const speed2 = b.vx * b.vx + b.vy * b.vy;
  if (dot >= speed2) return false;
  const disc = dot * dot - speed2 * excess;
  if (disc < 0) return false;
  let root = 0,
    hi = speed2 - dot;
  while (root < hi) {
    const mid = Math.trunc((root + hi + 1) / 2);
    if (mid * mid <= disc) root = mid;
    else hi = mid - 1;
  }
  const back = dot + root;
  const nx = dx - Math.trunc((b.vx * back) / speed2);
  const ny = dy - Math.trunc((b.vy * back) / speed2);
  const dvx = Math.trunc((2 * root * nx) / (CONTACT * CONTACT));
  const dvy = Math.trunc((2 * root * ny) / (CONTACT * CONTACT));
  b.x += Math.trunc((dvx * back) / speed2);
  b.y += Math.trunc((dvy * back) / speed2);
  b.vx += dvx;
  b.vy += dvy;
  return true;
}

// The guide and the live shot use the same gravity, reflections and rounding.
function move(b, pegs, ignore = -1) {
  b.vy++;
  if (b.y + b.vy >= FLOOR) {
    b.x += Math.trunc((b.vx * (FLOOR - b.y)) / b.vy);
    b.y = FLOOR;
  } else {
    b.x += b.vx;
    b.y += b.vy;
  }
  if (b.x < BALL_RADIUS) {
    b.x = 2 * BALL_RADIUS - b.x;
    b.vx = -b.vx;
  } else if (b.x > WIDTH - BALL_RADIUS) {
    b.x = 2 * (WIDTH - BALL_RADIUS) - b.x;
    b.vx = -b.vx;
  }
  if (b.y < BALL_RADIUS) {
    b.y = 2 * BALL_RADIUS - b.y;
    b.vy = -b.vy;
  }
  const reachX = CONTACT + Math.abs(b.vx);
  const reachY = CONTACT + Math.abs(b.vy);
  for (let i = 0; i < pegs.length; i++) {
    const p = pegs[i];
    if (!p.kind || i === ignore) continue;
    const dx = b.x - p.x,
      dy = b.y - p.y;
    if (Math.abs(dx) > reachX || Math.abs(dy) > reachY) continue;
    const dist = dx * dx + dy * dy;
    const dot = b.vx * dx + b.vy * dy;
    if (dot > 0) {
      if (graze(b, dx, dy, dot, dist - CONTACT * CONTACT)) return i;
      continue;
    }
    if (dist > CONTACT * CONTACT) continue;
    if (dot < 0) {
      b.vx -= Math.trunc((2 * dot * dx) / dist);
      b.vy -= Math.trunc((2 * dot * dy) / dist);
    }
    return i;
  }
  return -1;
}

export function aimPath(g, angle) {
  const b = projectile(angle);
  const points = [[b.x, b.y]];
  let first = -1;
  let limit = TICKS_PER_SECOND;
  for (let tick = 1; tick <= limit; tick++) {
    const hit = move(b, g.pegs, first);
    if (tick % 4 === 0 || hit >= 0 || b.y === FLOOR || tick === limit)
      points.push([b.x, b.y]);
    if (b.y === FLOOR) break;
    if (hit >= 0) {
      if (first >= 0) break;
      first = hit;
      limit = tick + 32;
    }
  }
  return points;
}

export function launch(g, angle) {
  if (
    g.over ||
    g.flying ||
    !Number.isInteger(angle) ||
    Math.abs(angle) > MAX_ANGLE
  )
    return false;
  g.shots++;
  g.balls--;
  g.boost = 1;
  g.flying = true;
  g.flight.push(projectile(angle));
  g.last = { hits: [], landings: [], caught: 0, ticks: 0 };
  return true;
}

export function step(g, onHit) {
  if (!g.flying) return;
  const shot = g.last;
  shot.ticks++;
  g.ticks++;
  // Process only balls that were active at the start of this tick.
  const flight = g.flight;
  const count = flight.length;
  for (let n = 0; n < count; n++) {
    const b = flight[n];
    const i = move(b, g.pegs);
    if (b.y === FLOOR) {
      shot.landings.push(b.x);
      if (Math.abs(b.x - cupX(g.ticks)) <= CUP_HALF) {
        shot.caught++;
        g.caught++;
        g.balls++;
      }
      continue;
    }
    if (i < 0) continue;
    const p = g.pegs[i];
    const kind = p.kind;
    p.kind = 0;
    if (kind === PURPLE) g.boost = 2;
    const points =
      (kind === ORANGE ? 100 : kind === GREEN ? 250 : 10) * multiplier(g);
    shot.hits.push(i);
    if (kind === ORANGE) g.oranges--;
    if (kind === GREEN) flight.push({ x: b.x, y: b.y, vx: -b.vy, vy: b.vx });
    g.score += points;
    onHit?.(p.x, p.y, kind, points);
  }
  for (let i = flight.length - 1; i >= 0; i--) {
    if (flight[i].y === FLOOR) flight.splice(i, 1);
  }
  if (flight.length && shot.ticks < MAX_SHOT_TICKS) return;
  for (let i = 0; i < flight.length; i++) shot.landings.push(-1);
  flight.length = 0;
  g.flying = false;
  if (!g.oranges) {
    g.cleared++;
    if (g.cleared < LEVELS && g.shots < MAX_SHOTS) {
      g.balls += CLEAR_BONUS;
      loadChart(g);
    }
  }
  g.over = g.balls === 0 || g.cleared === LEVELS || g.shots === MAX_SHOTS;
}

export function replay(seed, angles) {
  if (!Array.isArray(angles) || !angles.length || angles.length > MAX_SHOTS)
    return null;
  const g = createGame(seed);
  for (const angle of angles) {
    if (!launch(g, angle)) return null;
    while (g.flying) step(g);
  }
  return g;
}
