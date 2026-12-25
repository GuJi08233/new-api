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
export const HZ = 20;
export const DURATION = 120;
export const MAX_TICKS = DURATION * HZ;
export const MAX_MOVES = MAX_TICKS;
export const MAX_PICKS = 64;
const MAX_CARD_LEVEL = 5;
export const ARENA_W = 12000;
export const ARENA_H = 8000;
export const PLAYER_RADIUS = 180;
export const UNIT = 1000;

export const CARD_BLADES = 0;
export const CARD_BOLTS = 1;
export const CARD_BOOMERANG = 2;
export const CARD_NOVA = 3;
export const CARD_HASTE = 4;
export const CARD_MAGNET = 5;
export const CARD_FURY = 6;
export const CARD_VITAL = 7;

const DIRECTIONS = [
  [0, 0],
  [0, -1000],
  [707, -707],
  [1000, 0],
  [707, 707],
  [0, 1000],
  [-707, 707],
  [-1000, 0],
  [-707, -707],
];

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const distanceSq = (ax, ay, bx, by) => {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
};

export function createGame(seed) {
  return {
    tick: 0,
    x: ARENA_W / 2,
    y: ARENA_H / 2,
    hp: 100,
    maxHp: 100,
    xp: 0,
    xpNext: 8,
    level: 1,
    score: 0,
    kills: 0,
    weaponLevels: [1, 0, 0, 0],
    passiveLevels: [0, 0, 0, 0],
    over: false,
    won: false,
    elite: false,
    boss: false,
    enemies: [],
    orbs: [],
    seed: seed >>> 0,
    attackTick: [0, 0, 0, 0],
    damageTick: 0,
    pending: false,
    offer: [0, 0, 0],
    pickCount: 0,
  };
}

function random(g, n) {
  g.seed = (Math.imul(g.seed, 1664525) + 1013904223) >>> 0;
  return n ? (g.seed >>> 8) % n : 0;
}

function spawn(g, kind) {
  const side = random(g, 4);
  let x, y;
  if (side === 0) {
    x = random(g, ARENA_W);
    y = -300;
  } else if (side === 1) {
    x = ARENA_W + 300;
    y = random(g, ARENA_H);
  } else if (side === 2) {
    x = random(g, ARENA_W);
    y = ARENA_H + 300;
  } else {
    x = -300;
    y = random(g, ARENA_H);
  }
  const e = { kind, x, y, hp: 0, maxHp: 0, speed: 0, radius: 180, value: 0 };
  if (kind === 0)
    Object.assign(e, {
      hp: 16 + Math.floor(g.tick / 160),
      speed: 36,
      value: 10,
    });
  if (kind === 1)
    Object.assign(e, {
      hp: 10 + Math.floor(g.tick / 200),
      speed: 58,
      value: 12,
    });
  if (kind === 2)
    Object.assign(e, {
      hp: 42 + Math.floor(g.tick / 100),
      speed: 23,
      value: 24,
    });
  if (kind === 3) {
    Object.assign(e, {
      hp: 900 + Math.floor(g.tick / 3),
      speed: 17,
      value: 220,
      radius: 320,
    });
    g.elite = true;
  }
  if (kind === 4) {
    Object.assign(e, { hp: 2400, speed: 13, value: 900, radius: 450 });
    g.boss = true;
  }
  e.maxHp = e.hp;
  g.enemies.push(e);
}

function spawnSchedule(g) {
  if (g.tick === 1200) spawn(g, 3);
  if (g.tick === 2380) spawn(g, 4);
  const period = Math.max(8, 22 - Math.floor(g.tick / 500));
  if (g.tick % period) return;
  let count = 1;
  if (g.tick >= 700) count++;
  if (g.tick >= 1500) count++;
  for (let i = 0; i < count; i++) {
    let kind = 0;
    if (g.tick >= 400 && random(g, 5) === 0) kind = 1;
    if (g.tick >= 900 && random(g, 9) === 0) kind = 2;
    spawn(g, kind);
  }
}

function movePlayer(g, dir) {
  const [dx, dy] = DIRECTIONS[dir];
  const speed = 145 + g.passiveLevels[0] * 14;
  g.x = clamp(
    g.x + Math.trunc((dx * speed) / UNIT),
    PLAYER_RADIUS,
    ARENA_W - PLAYER_RADIUS,
  );
  g.y = clamp(
    g.y + Math.trunc((dy * speed) / UNIT),
    PLAYER_RADIUS,
    ARENA_H - PLAYER_RADIUS,
  );
}

function hitEnemy(g, index, damage) {
  if (index >= 0 && index < g.enemies.length && g.enemies[index].hp > 0)
    g.enemies[index].hp -= damage;
}

function nearest(g, radius) {
  let best = -1;
  let bestDistance = radius * radius;
  for (let i = 0; i < g.enemies.length; i++) {
    const e = g.enemies[i];
    if (e.hp <= 0) continue;
    const d = distanceSq(g.x, g.y, e.x, e.y);
    if (d <= bestDistance) {
      best = i;
      bestDistance = d;
    }
  }
  return best;
}

function attack(g) {
  const cooldowns = [12, 10, 20, 40];
  const damages = [25, 14, 20, 42];
  const radii = [1800, 5200, 4300, ARENA_W + ARENA_H];
  const fury = g.passiveLevels[2];
  for (let weapon = 0; weapon < 4; weapon++) {
    const level = g.weaponLevels[weapon];
    if (!level) continue;
    const cooldown = Math.max(4, cooldowns[weapon] - fury * 2);
    g.attackTick[weapon]++;
    if (g.attackTick[weapon] < cooldown) continue;
    g.attackTick[weapon] = 0;
    const damage = damages[weapon] + level * 6;
    const radius = radii[weapon];
    if (weapon === CARD_NOVA) {
      for (let i = 0; i < g.enemies.length; i++)
        if (g.enemies[i].hp > 0) hitEnemy(g, i, damage);
      continue;
    }
    if (weapon === CARD_BLADES) {
      for (let i = 0; i < g.enemies.length; i++) {
        const e = g.enemies[i];
        if (e.hp > 0 && distanceSq(g.x, g.y, e.x, e.y) <= radius * radius)
          hitEnemy(g, i, damage);
      }
      continue;
    }
    const first = nearest(g, radius);
    if (first < 0) continue;
    hitEnemy(g, first, damage);
    if (weapon === CARD_BOOMERANG) {
      const second = nearest(g, Math.floor(radius / 2));
      if (second >= 0 && second !== first)
        hitEnemy(g, second, Math.floor(damage / 2));
    }
  }
}

function moveEnemies(g) {
  if (g.damageTick > 0) g.damageTick--;
  for (const e of g.enemies) {
    if (e.hp <= 0) continue;
    const dx = g.x - e.x;
    const dy = g.y - e.y;
    if (dx) e.x += clamp(dx, -e.speed, e.speed);
    if (dy) e.y += clamp(dy, -e.speed, e.speed);
    if (
      distanceSq(g.x, g.y, e.x, e.y) <= (PLAYER_RADIUS + e.radius) ** 2 &&
      !g.damageTick
    ) {
      g.hp = Math.max(0, g.hp - (e.kind === 4 ? 8 : 2 + e.kind));
      g.damageTick = 50;
    }
  }
}

function collectAndScore(g) {
  const enemies = [];
  for (const e of g.enemies) {
    if (e.hp > 0) enemies.push(e);
    else {
      g.kills++;
      g.score += e.value;
      g.orbs.push({
        x: e.x,
        y: e.y,
        value: Math.max(1, Math.floor(e.value / 10)),
      });
    }
  }
  g.enemies = enemies;
  const magnet = 500 + g.passiveLevels[1] * 260;
  const orbs = [];
  for (const orb of g.orbs) {
    if (distanceSq(g.x, g.y, orb.x, orb.y) <= magnet * magnet)
      g.xp += orb.value;
    else orbs.push(orb);
  }
  g.orbs = orbs;
}

function offerCards(g) {
  const unavailable = [...g.weaponLevels, ...g.passiveLevels].map(
    (level) => level >= MAX_CARD_LEVEL,
  );
  if (unavailable.filter((used) => !used).length < g.offer.length) return;
  for (let i = 0; i < g.offer.length; i++) {
    let card = random(g, unavailable.length);
    while (unavailable[card]) card = (card + 1) % unavailable.length;
    g.offer[i] = card;
    unavailable[card] = true;
  }
  g.pending = true;
}

export function choose(g, index) {
  if (!g?.pending || !Number.isInteger(index) || index < 0 || index > 2)
    return false;
  const card = g.offer[index];
  if (card < CARD_HASTE) {
    g.weaponLevels[card]++;
  } else {
    g.passiveLevels[card - CARD_HASTE]++;
    if (card === CARD_VITAL) {
      g.maxHp += 18;
      g.hp = Math.min(g.maxHp, g.hp + 18);
    }
  }
  g.level++;
  g.xp -= g.xpNext;
  g.xpNext = 8 + g.level * 5;
  g.pending = false;
  g.pickCount++;
  return true;
}

export const pending = (g) => Boolean(g?.pending);
export const offer = (g) => [...g.offer];

export function step(g, dir) {
  if (!g || g.over || g.pending || !Number.isInteger(dir) || dir < 0 || dir > 8)
    return false;
  g.tick++;
  movePlayer(g, dir);
  spawnSchedule(g);
  moveEnemies(g);
  attack(g);
  collectAndScore(g);
  if (g.hp <= 0) {
    g.hp = 0;
    g.over = true;
  } else if (g.tick >= MAX_TICKS) {
    g.over = true;
    g.won = true;
    g.score += g.hp * 2;
  } else if (g.xp >= g.xpNext) {
    offerCards(g);
  }
  return true;
}

export function replay(seed, moves, picks, ticks) {
  if (!Array.isArray(picks) || picks.length > MAX_PICKS) return null;
  const dirs = expandMoves(moves, ticks);
  if (!dirs) return null;
  const g = createGame(seed);
  let pick = 0;
  for (const dir of dirs) {
    if (!step(g, dir)) return null;
    if (g.pending && !choose(g, picks[pick++])) return null;
  }
  return pick === picks.length ? g : null;
}

export function expandMoves(moves, ticks) {
  if (
    !Number.isInteger(ticks) ||
    ticks < 1 ||
    ticks > MAX_TICKS ||
    !Array.isArray(moves) ||
    !moves.length ||
    moves.length > MAX_MOVES
  )
    return null;
  const dirs = [];
  for (const move of moves) {
    if (
      !Number.isInteger(move?.dir) ||
      !Number.isInteger(move?.ticks) ||
      move.dir < 0 ||
      move.dir > 8 ||
      move.ticks < 1 ||
      dirs.length > ticks - move.ticks
    )
      return null;
    for (let i = 0; i < move.ticks; i++) dirs.push(move.dir);
  }
  return dirs.length === ticks ? dirs : null;
}

export { DIRECTIONS };
