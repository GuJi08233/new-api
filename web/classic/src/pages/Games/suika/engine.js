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

// Mirrors pkg/suika/suika.go. Coordinates and velocities are millipixels.
// Truncate signed quotients towards zero, including negative sub-unit speeds.
export const WIDTH = 360;
export const HEIGHT = 500;
export const LINE = 78;
export const HZ = 60;
export const STEPS_PER_DROP = 48;
export const MAX_DROPS = 2000;
export const WATERMELON = 10;
export const WATERMELON_BONUS = 1000;
export const RADII = [12, 16, 20, 24, 28, 34, 41, 49, 59, 70, 84];
const UNIT = 1000;
const MAX_SPEED = 16000;
const radius = RADII.map((r) => r * UNIT);
const trunc = (n) => Math.trunc(n) || 0;

export function aimX(x, tier) {
  return Math.min(WIDTH - RADII[tier], Math.max(RADII[tier], x));
}

function constrain(f) {
  const r = radius[f.tier];
  f.vx = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, f.vx));
  f.vy = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, f.vy));
  if (f.x < r || f.x > WIDTH * UNIT - r) {
    f.x = Math.min(WIDTH * UNIT - r, Math.max(r, f.x));
    f.vx = trunc(-f.vx / 4);
  }
  if (f.y > HEIGHT * UNIT - r) {
    f.y = HEIGHT * UNIT - r;
    f.vy = trunc(-Math.max(0, f.vy) / 4);
    if (f.vy > -500) f.vy = 0;
  }
}

export class Suika {
  constructor(seed) {
    this.rng = seed >>> 0;
    this.current = this.draw();
    this.next = this.draw();
    this.fruits = [];
    this.score = 0;
    this.drops = 0;
    this.combo = 0;
    this.maxTier = 0;
    this.over = false;
    this.remaining = 0;
    this.merges = [];
  }

  draw() {
    this.rng = (Math.imul(1664525, this.rng) + 1013904223) >>> 0;
    return (this.rng >>> 16) % 5;
  }

  drop(x) {
    if (
      this.remaining ||
      this.over ||
      this.drops >= MAX_DROPS ||
      !Number.isInteger(x) ||
      x < 0 ||
      x > WIDTH
    )
      return false;
    this.fruits.push({
      tier: this.current,
      x: aimX(x, this.current) * UNIT,
      y: 36000,
      vx: 0,
      vy: 0,
    });
    this.maxTier = Math.max(this.maxTier, this.current);
    this.current = this.next;
    this.next = this.draw();
    this.combo = 0;
    this.drops++;
    this.remaining = STEPS_PER_DROP;
    return true;
  }

  step() {
    if (!this.remaining) return false;
    this.merges.length = 0;
    for (const f of this.fruits) {
      f.vx = trunc((f.vx * 986) / 1000);
      f.vy = Math.min(MAX_SPEED, f.vy + 640);
      f.x += f.vx;
      f.y += f.vy;
      constrain(f);
    }
    for (let pass = 0; pass < 3; pass++) {
      this.contacts();
      for (const f of this.fruits) constrain(f);
    }
    this.remaining--;
    if (!this.remaining)
      this.over = this.fruits.some((f) => f.y - radius[f.tier] < LINE * UNIT);
    return true;
  }

  contacts() {
    const fruits = this.fruits;
    for (let i = 0; i < fruits.length; i++) {
      const a = fruits[i];
      for (let j = i + 1; j < fruits.length; j++) {
        const b = fruits[j];
        const sum = radius[a.tier] + radius[b.tier];
        let dx = b.x - a.x;
        const dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 > sum * sum) continue;
        if (a.tier === b.tier && a.tier < WATERMELON) {
          a.tier++;
          a.x = trunc((a.x + b.x) / 2);
          a.y = trunc((a.y + b.y) / 2);
          a.vx = trunc((a.vx + b.vx) / 2);
          a.vy = trunc((a.vy + b.vy) / 2);
          constrain(a);
          fruits.splice(j, 1);
          this.maxTier = Math.max(this.maxTier, a.tier);
          this.combo++;
          const twiceMultiplier = Math.min(this.combo + 1, 4);
          const points =
            (a.tier * (a.tier + 1) * twiceMultiplier) / 2 +
            (a.tier === WATERMELON ? WATERMELON_BONUS : 0);
          this.score += points;
          this.merges.push({
            tier: a.tier,
            x: a.x / UNIT,
            y: a.y / UNIT,
            points,
            multiplier: twiceMultiplier / 2,
          });
          i = -1;
          break;
        }
        if (!d2) {
          dx = 1;
          d2 = 1;
        }
        let d = sum;
        for (
          let next = trunc((d + trunc(d2 / d)) / 2);
          next < d;
          next = trunc((d + trunc(d2 / d)) / 2)
        )
          d = next;
        const shift = trunc((sum - d + 1) / 2);
        const sx = trunc((dx * shift) / d);
        const sy = trunc((dy * shift) / d);
        a.x -= sx;
        a.y -= sy;
        b.x += sx;
        b.y += sy;
        const dot = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy;
        if (dot < 0) {
          const impulse = trunc((-dot * 3) / (5 * d));
          const ix = trunc((impulse * dx) / d);
          const iy = trunc((impulse * dy) / d);
          a.vx -= ix;
          a.vy -= iy;
          b.vx += ix;
          b.vy += iy;
        }
      }
    }
  }
}

export function replay(seed, drops) {
  if (!Array.isArray(drops) || !drops.length || drops.length > MAX_DROPS)
    throw new Error('invalid drop count');
  const game = new Suika(seed);
  for (const x of drops) {
    if (!game.drop(x)) throw new Error('invalid drop');
    while (game.remaining) game.step();
  }
  return game;
}
