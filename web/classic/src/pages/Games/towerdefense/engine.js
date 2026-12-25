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

// Mirrors pkg/towerdefense. One cell is 1000 units, one tick is 50 ms.
// Wall time, render speed and visual effects never enter simulation state.
export const COLUMNS = 12;
export const ROWS = 8;
export const UNIT = 1000;
export const HZ = 20;
export const WAVES = 15;
export const MAX_ACTIONS = 512;
export const MAX_TICKS = WAVES * 2200;
export const PREP_TICKS = 8 * HZ;
const SLOW_TICKS = 32;
const SPLASH_RADIUS = 1350;
const CHAIN_RADIUS = 2250;

// prettier-ignore
const routes = [
  [[0,1],[9,1],[9,3],[2,3],[2,6],[11,6]],
  [[1,0],[1,6],[4,6],[4,1],[7,1],[7,6],[10,6],[10,0]],
  [[0,6],[3,6],[3,1],[8,1],[8,3],[5,3],[5,6],[10,6],[10,1],[11,1]],
];

export const TOWERS = {
  sword: {
    cost: [65, 80, 125],
    power: [16, 32, 62],
    cooldown: [6, 5, 4],
    reach: 2200,
  },
  frost: {
    cost: [80, 85, 130],
    power: [9, 20, 42],
    cooldown: [24, 22, 20],
    reach: 1850,
  },
  thunder: {
    cost: [100, 110, 160],
    power: [26, 54, 108],
    cooldown: [16, 14, 12],
    reach: 2450,
  },
  cannon: {
    cost: [115, 120, 175],
    power: [64, 134, 275],
    cooldown: [34, 31, 28],
    reach: 3050,
  },
};
export const range = (kind, level = 1) =>
  TOWERS[kind].reach + (level - 1) * 250;
export const refund = (tower) => Math.floor((tower.spent * 7) / 10);
export const bonus = (g) => Math.floor(g.wait / 2);
export const waveSize = (wave) => 7 + wave;
export const towerAt = (g, x, y) =>
  g.towers.find((t) => t.x === x * UNIT && t.y === y * UNIT);

export function createGame(seed) {
  const map = ((seed >>> 0) % 3) + 1;
  const corners = routes[map - 1];
  const path = [];
  const road = Array(COLUMNS * ROWS).fill(false);
  let [x, y] = corners[0];
  for (const [ex, ey] of corners) {
    while (x !== ex || y !== ey) {
      road[y * COLUMNS + x] = true;
      path.push({ x, y });
      x += Math.sign(ex - x);
      y += Math.sign(ey - y);
    }
  }
  road[y * COLUMNS + x] = true;
  path.push({ x, y });
  return {
    map,
    path,
    road,
    tick: 0,
    wave: 0,
    lives: 20,
    gold: 180,
    kills: 0,
    score: 0,
    over: false,
    won: false,
    wait: 0,
    spawned: 0,
    nextSpawn: 0,
    towers: [],
    enemies: [],
  };
}

function callWave(g) {
  g.score += bonus(g);
  g.wave++;
  g.wait = g.spawned = g.nextSpawn = 0;
}

export function applyAction(g, a) {
  if (!a || g.over || a.tick !== g.tick) return false;
  const { op, x, y, kind } = a;
  if (op !== 'build' && kind !== undefined) return false;
  if (op === 'call_wave') {
    if (x !== undefined || y !== undefined || (g.wave > 0 && !g.wait))
      return false;
    callWave(g);
    return true;
  }
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    x >= COLUMNS ||
    y < 0 ||
    y >= ROWS ||
    g.road[y * COLUMNS + x]
  )
    return false;
  const t = towerAt(g, x, y);
  if (op === 'build') {
    if (t || typeof kind !== 'string' || !Object.hasOwn(TOWERS, kind))
      return false;
    const spent = TOWERS[kind].cost[0];
    if (g.gold < spent) return false;
    g.gold -= spent;
    g.towers.push({
      x: x * UNIT,
      y: y * UNIT,
      kind,
      level: 1,
      cooldown: 0,
      spent,
    });
    return true;
  }
  if (!t) return false;
  if (op === 'upgrade' && t.level < 3) {
    const cost = TOWERS[t.kind].cost[t.level];
    if (g.gold < cost) return false;
    g.gold -= cost;
    t.spent += cost;
    t.level++;
    return true;
  }
  if (op === 'sell') {
    g.gold += refund(t);
    g.towers.splice(g.towers.indexOf(t), 1);
    return true;
  }
  return false;
}

function spawn(g) {
  const w = g.wave;
  const base = 55 + 14 * w + 5 * w * w + 45 * Math.max(0, w - 8);
  let kind = 'soldier',
    hp = base,
    speed = 70,
    bounty = 6,
    points = 10,
    leak = 1;
  if (w % 5 === 0 && g.spawned === waveSize(w) - 1) {
    kind = 'boss';
    hp *= 8;
    speed = 45;
    bounty = 70;
    points = 250;
    leak = 3;
  } else if (w >= 3 && g.spawned % 4 === 3) {
    kind = 'armor';
    hp *= 2;
    speed = 50;
    bounty = 10;
    points = 25;
  } else if (w >= 2 && g.spawned % 3 === 1) {
    kind = 'scout';
    hp = Math.floor((hp * 7) / 10);
    speed = 115;
    bounty = 7;
    points = 15;
  }
  g.enemies.push({
    kind,
    hp,
    maxHp: hp,
    speed,
    bounty,
    points,
    leak,
    x: 0,
    y: 0,
    distance: 0,
    slow: 0,
  });
  g.spawned++;
  g.nextSpawn = 17 - Math.floor(w / 2);
}

function near(p, q, radius) {
  const dx = p.x - q.x,
    dy = p.y - q.y;
  return dx * dx + dy * dy <= radius * radius;
}

function target(g, from, radius, skip1, skip2) {
  let first = null;
  for (const e of g.enemies) {
    if (
      e.hp > 0 &&
      e !== skip1 &&
      e !== skip2 &&
      (!first || e.distance > first.distance) &&
      near(from, e, radius)
    )
      first = e;
  }
  return first;
}

function attack(g, t, impact) {
  if (t.cooldown > 0) t.cooldown--;
  if (t.cooldown > 0) return;
  const spec = TOWERS[t.kind];
  let radius = range(t.kind, t.level);
  const first = target(g, t, radius);
  if (!first) return;
  t.cooldown = spec.cooldown[t.level - 1];
  const damage = spec.power[t.level - 1];
  if (t.kind === 'sword' || t.kind === 'thunder') {
    first.hp -= damage;
    impact?.(t.kind, t, first, 0);
    if (t.kind === 'sword') return;
    const second = target(g, first, CHAIN_RADIUS, first);
    if (!second) return;
    second.hp -= damage;
    impact?.(t.kind, first, second, 0);
    const third = target(g, second, CHAIN_RADIUS, first, second);
    if (third) {
      third.hp -= damage;
      impact?.(t.kind, second, third, 0);
    }
    return;
  }
  const center = t.kind === 'frost' ? t : first;
  if (t.kind === 'cannon') radius = SPLASH_RADIUS;
  impact?.(t.kind, t, center, radius);
  for (const e of g.enemies) {
    if (e.hp > 0 && near(center, e, radius)) {
      e.hp -= damage;
      if (t.kind === 'frost') e.slow = SLOW_TICKS;
    }
  }
}

export function step(g, impact) {
  if (g.over || !g.wave) return false;
  g.tick++;
  if (g.wait > 0) {
    if (--g.wait === 0) callWave(g);
    return true;
  }
  if (g.spawned < waveSize(g.wave)) {
    if (!g.nextSpawn) spawn(g);
    g.nextSpawn--;
  }
  for (const e of g.enemies) {
    let speed = e.speed;
    if (e.slow > 0) {
      speed = Math.floor((speed * 3) / 5);
      e.slow--;
    }
    e.distance += speed;
    const k = Math.floor(e.distance / UNIT),
      offset = e.distance % UNIT;
    if (k >= g.path.length - 1) {
      g.lives = Math.max(0, g.lives - e.leak);
      e.hp = e.points = e.bounty = 0;
      if (!g.lives) {
        g.over = true;
        return true;
      }
      continue;
    }
    const a = g.path[k],
      b = g.path[k + 1];
    e.x = a.x * UNIT + (b.x - a.x) * offset;
    e.y = a.y * UNIT + (b.y - a.y) * offset;
  }
  for (const t of g.towers) attack(g, t, impact);
  let alive = 0;
  for (const e of g.enemies) {
    if (e.hp > 0) g.enemies[alive++] = e;
    else if (e.bounty > 0) {
      g.gold += e.bounty;
      g.score += e.points;
      g.kills++;
    }
  }
  g.enemies.length = alive;
  if (!alive && g.spawned === waveSize(g.wave)) {
    g.gold += 40 + g.wave;
    g.score += 50 * g.wave;
    if (g.wave === WAVES) {
      g.over = g.won = true;
      g.score += 100 * g.lives;
    } else {
      g.wait = PREP_TICKS;
      for (const t of g.towers) t.cooldown = 0;
    }
  }
  return true;
}

export function replay(seed, actions, ticks) {
  if (
    !Number.isInteger(ticks) ||
    ticks < 1 ||
    ticks > MAX_TICKS ||
    !Array.isArray(actions) ||
    !actions.length ||
    actions.length > MAX_ACTIONS
  )
    return null;
  const g = createGame(seed);
  for (const a of actions) {
    if (!Number.isInteger(a?.tick) || a.tick < g.tick || a.tick > ticks)
      return null;
    while (g.tick < a.tick) if (!step(g)) return null;
    if (!applyAction(g, a)) return null;
  }
  while (g.tick < ticks) if (!step(g)) return null;
  return g;
}
