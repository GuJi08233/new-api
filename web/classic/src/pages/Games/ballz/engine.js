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

// Millipixels, signed degree indices and uint32 RNG match pkg/ballz.
// One display frame at 60 Hz normally advances three simulation ticks.
export const COLUMNS = 7;
export const ROWS = 9;
export const CELL = 60000;
export const WIDTH = COLUMNS * CELL;
export const HEIGHT = ROWS * CELL;
export const RADIUS = 5000;
export const FLOOR = HEIGHT - RADIUS;
export const ORB = -1;
export const MAX_ANGLE = 78;
export const MAX_TURNS = 200;
export const TICKS_PER_SECOND = 180;
const LAUNCH_GAP = 7;
const MAX_TURN_TICKS = 2400;
const PICKUP_RADIUS = 19000;

// round(6000 * sin(degrees)), mirrored for cosine.
const SINE = [
  0, 105, 209, 314, 419, 523, 627, 731, 835, 939, 1042, 1145, 1247, 1350, 1452,
  1553, 1654, 1754, 1854, 1953, 2052, 2150, 2248, 2344, 2440, 2536, 2630, 2724,
  2817, 2909, 3000, 3090, 3180, 3268, 3355, 3441, 3527, 3611, 3694, 3776, 3857,
  3936, 4015, 4092, 4168, 4243, 4316, 4388, 4459, 4528, 4596, 4663, 4728, 4792,
  4854, 4915, 4974, 5032, 5088, 5143, 5196, 5248, 5298, 5346, 5393, 5438, 5481,
  5523, 5563, 5601, 5638, 5673, 5706, 5738, 5768, 5796, 5822, 5846, 5869, 5890,
  5909, 5926, 5942, 5955, 5967, 5977, 5985, 5992, 5996, 5999, 6000,
];

function random(game, n) {
  game.seed = (Math.imul(game.seed, 1664525) + 1013904223) >>> 0;
  return (game.seed >>> 8) % n;
}

function spawn(game) {
  const { board, turn } = game;
  board.fill(0, 0, COLUMNS);
  board[0] = ORB;
  const count = 2 + Math.min(2, Math.floor(turn / 30)) + random(game, 2);
  for (let i = 1; i <= count; i++) {
    board[i] = 1 + Math.ceil(turn / 2);
    if (random(game, 8) === 0) board[i] *= 2;
  }
  for (let i = COLUMNS - 1; i > 0; i--) {
    const j = random(game, i + 1);
    [board[i], board[j]] = [board[j], board[i]];
  }
}

export function createGame(seed) {
  const game = {
    seed: seed >>> 0,
    board: new Int16Array(ROWS * COLUMNS),
    turn: 1,
    balls: 5,
    launchX: WIDTH / 2,
    broken: 0,
    score: 0,
    ticks: 0,
    over: false,
    flying: false,
    flight: [],
    active: 0,
    remaining: 0,
    bonus: 0,
    turnTicks: 0,
    nextX: null,
  };
  spawn(game);
  return game;
}

function grid(pos, velocity) {
  return Math.floor((pos - (velocity < 0 ? 1 : 0)) / CELL);
}

function hit(g, index, preview, onHit) {
  const hp = g.board[index];
  if (hp <= 0) return false;
  if (preview) return true;
  if (--g.board[index] === 0) {
    g.broken++;
    g.score += 2;
  }
  onHit?.(index, hp);
  return true;
}

// The brick inset is exactly one radius. Sweep the center across at most
// two grid faces in entry order (X first on ties), preserving overshoot.
function move(g, b, preview, onHit) {
  let x = b.x + b.vx;
  let y = b.y + b.vy;
  if (y >= FLOOR) x = b.x + Math.trunc((b.vx * (FLOOR - b.y)) / b.vy);
  if (x < RADIUS) {
    x = 2 * RADIUS - x;
    b.vx = -b.vx;
  } else if (x > WIDTH - RADIUS) {
    x = 2 * (WIDTH - RADIUS) - x;
    b.vx = -b.vx;
  }
  if (y >= FLOOR) {
    b.x = x;
    b.y = FLOOR;
    return true;
  }
  if (y < RADIUS) {
    y = 2 * RADIUS - y;
    b.vy = -b.vy;
  }
  const col = grid(b.x, b.vx),
    row = grid(b.y, b.vy);
  const nx = grid(x, b.vx),
    ny = grid(y, b.vy);
  let dx = nx - col,
    dy = (ny - row) * COLUMNS;
  let index = row * COLUMNS + col;
  const edgeX = Math.max(col, nx) * CELL,
    edgeY = Math.max(row, ny) * CELL;
  while (dx || dy) {
    if (
      dx &&
      (!dy || Math.abs((edgeX - b.x) * b.vy) <= Math.abs((edgeY - b.y) * b.vx))
    ) {
      if (hit(g, index + dx, preview, onHit)) {
        x = 2 * edgeX - x;
        b.vx = -b.vx;
      } else index += dx;
      dx = 0;
    } else {
      if (hit(g, index + dy, preview, onHit)) {
        y = 2 * edgeY - y;
        b.vy = -b.vy;
      } else index += dy;
      dy = 0;
    }
  }
  b.x = x;
  b.y = y;
  if (!preview && g.board[index] === ORB) {
    const ox = (x % CELL) - CELL / 2,
      oy = (y % CELL) - CELL / 2;
    // Project back along this tick for grazing hits. The bounds before
    // multiplication keep both products exact in the JS integer range.
    const excess = ox * ox + oy * oy - PICKUP_RADIUS * PICKUP_RADIUS;
    const speedSq = b.vx * b.vx + b.vy * b.vy;
    const projection = ox * b.vx + oy * b.vy;
    if (
      excess <= 0 ||
      (projection > 0 &&
        projection <= speedSq &&
        excess <= speedSq &&
        excess * speedSq <= projection * projection)
    ) {
      g.board[index] = 0;
      g.bonus++;
      onHit?.(index, ORB);
    }
  }
  return false;
}

function velocity(angleIdx) {
  const a = Math.abs(angleIdx);
  return { vx: angleIdx < 0 ? -SINE[a] : SINE[a], vy: -SINE[90 - a] };
}

export function launch(g, angleIdx) {
  if (
    g.flying ||
    g.over ||
    !Number.isInteger(angleIdx) ||
    Math.abs(angleIdx) > MAX_ANGLE
  )
    return false;
  g.velocity = velocity(angleIdx);
  g.flying = true;
  g.turnTicks = 0;
  g.remaining = g.balls;
  g.nextX = null;
  return true;
}

export function step(g, onHit) {
  if (!g.flying) return;
  const { flight } = g;
  if (g.remaining && g.turnTicks % LAUNCH_GAP === 0) {
    const b = (flight[g.active] ??= {});
    b.x = g.launchX;
    b.y = FLOOR;
    b.vx = g.velocity.vx;
    b.vy = g.velocity.vy;
    g.active++;
    g.remaining--;
  }
  g.ticks++;
  g.turnTicks++;
  const first = g.nextX === null;
  let kept = 0,
    lowest = 0;
  for (let i = 0; i < g.active; i++) {
    const b = flight[i];
    const oldY = b.y;
    if (move(g, b, false, onHit)) {
      if (first && oldY > lowest) {
        g.nextX = b.x;
        lowest = oldY;
      }
      continue;
    }
    flight[i] = flight[kept];
    flight[kept++] = b;
  }
  g.active = kept;
  if (g.turnTicks < MAX_TURN_TICKS && (kept || g.remaining)) return;
  g.flying = false;
  g.active = g.remaining = 0;
  g.launchX = g.nextX ?? g.launchX;
  g.balls += g.bonus;
  g.bonus = 0;
  g.score++;
  g.board.copyWithin(COLUMNS, 0);
  g.board.fill(0, 0, COLUMNS);
  g.over = g.turn === MAX_TURNS;
  for (let i = (ROWS - 1) * COLUMNS; i < g.board.length; i++) {
    if (g.board[i] > 0) g.over = true;
  }
  if (!g.over) {
    g.turn++;
    spawn(g);
  }
}

// Fast-forward the very same ticks. No timing or recall event goes on the wire.
export function recall(game) {
  while (game.flying) step(game);
}

export function replay(seed, angles) {
  if (!Array.isArray(angles) || !angles.length || angles.length > MAX_TURNS)
    return null;
  const game = createGame(seed);
  for (const angle of angles) {
    if (!launch(game, angle)) return null;
    recall(game);
  }
  return game;
}

// The guide uses the actual collision solver without touching the board.
// Stop after the first rebound or at the next obstacle, whichever is shorter.
export function aimPath(game, angleIdx) {
  const ball = { x: game.launchX, y: FLOOR, ...velocity(angleIdx) };
  const path = [[ball.x, ball.y]];
  let stop = MAX_TURN_TICKS;
  for (let tick = 0; tick < stop; tick++) {
    const { x, y, vx, vy } = ball;
    if (move(game, ball, true)) break;
    if (ball.vx === vx && ball.vy === vy) continue;
    const fraction =
      ball.vx !== vx
        ? (ball.x + vx - x) / (2 * vx)
        : (ball.y + vy - y) / (2 * vy);
    path.push([x + vx * fraction, y + vy * fraction]);
    if (path.length === 3) return path;
    stop = tick + 17;
  }
  path.push([ball.x, ball.y]);
  return path;
}
