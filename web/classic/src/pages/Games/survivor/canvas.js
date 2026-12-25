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
import { ARENA_W, ARENA_H } from './engine';

const WIDTH = 720;
const HEIGHT = 480;
const PARTICLES = 160;
const COLORS = ['#67e8f9', '#a78bfa', '#f472b6', '#fbbf24'];

function dot(ctx, x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function scale(value, max, size) {
  return (value / max) * size;
}

export function createRenderer(canvas) {
  const view = canvas.ownerDocument?.defaultView ?? globalThis;
  const ratio = Math.min(view.devicePixelRatio || 1, 2);
  canvas.width = WIDTH * ratio;
  canvas.height = HEIGHT * ratio;
  const ctx = canvas.getContext('2d');
  ctx.setTransform?.(ratio, 0, 0, ratio, 0, 0);
  ctx.lineCap = 'round';
  const motion = view.matchMedia?.('(prefers-reduced-motion: reduce)');
  const particles = Array.from({ length: PARTICLES }, () => ({ until: 0 }));
  let cursor = 0;
  let now = 0;

  const clear = () => {
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = '#090d25';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  };

  function impact(kind, x, y, count = 8) {
    if (motion?.matches) {
      for (const p of particles) p.until = 0;
      return;
    }
    const px = scale(x, ARENA_W, WIDTH);
    const py = scale(y, ARENA_H, HEIGHT);
    for (let i = 0; i < Math.min(count, 24); i++) {
      const p = particles[cursor];
      cursor = (cursor + 1) % particles.length;
      const angle = (i * 37 + kind * 19) % 360;
      p.x = px;
      p.y = py;
      p.vx = Math.cos((angle * Math.PI) / 180) * (14 + (i % 5) * 5);
      p.vy = Math.sin((angle * Math.PI) / 180) * (14 + (i % 5) * 5);
      p.color = COLORS[(kind + i) % COLORS.length];
      p.until = now + 420;
    }
  }

  function age(time = performance.now()) {
    now = time;
    if (motion?.matches) {
      for (const p of particles) p.until = 0;
      return;
    }
    for (const p of particles) {
      if (p.until > now) {
        p.x += p.vx * 0.016;
        p.y += p.vy * 0.016;
        p.vy += 0.4;
      }
    }
  }

  function draw(game, cover = false) {
    clear();
    ctx.strokeStyle = '#6d7fe833';
    ctx.lineWidth = 1;
    for (let x = 36; x < WIDTH; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, HEIGHT);
      ctx.stroke();
    }
    for (let y = 24; y < HEIGHT; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WIDTH, y);
      ctx.stroke();
    }
    if (cover) {
      dot(ctx, WIDTH / 2, HEIGHT / 2, 24, '#f8fafc');
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 3;
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(
          WIDTH / 2 + Math.cos(angle) * 28,
          HEIGHT / 2 + Math.sin(angle) * 28,
        );
        ctx.lineTo(
          WIDTH / 2 + Math.cos(angle) * 55,
          HEIGHT / 2 + Math.sin(angle) * 55,
        );
        ctx.stroke();
      }
      return;
    }
    const px = scale(game.x, ARENA_W, WIDTH);
    const py = scale(game.y, ARENA_H, HEIGHT);
    for (const orb of game.orbs)
      dot(
        ctx,
        scale(orb.x, ARENA_W, WIDTH),
        scale(orb.y, ARENA_H, HEIGHT),
        3,
        '#67e8f9',
      );
    for (const enemy of game.enemies) {
      const x = scale(enemy.x, ARENA_W, WIDTH);
      const y = scale(enemy.y, ARENA_H, HEIGHT);
      const r = Math.max(4, scale(enemy.radius, ARENA_W, WIDTH));
      ctx.fillStyle =
        enemy.kind === 4
          ? '#fb7185'
          : enemy.kind === 3
            ? '#fbbf24'
            : enemy.kind === 2
              ? '#a78bfa'
              : '#64748b';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      if (enemy.maxHp > 30) {
        ctx.fillStyle = '#111827';
        ctx.fillRect(x - 12, y - r - 5, 24, 2);
        ctx.fillStyle = '#fb7185';
        ctx.fillRect(
          x - 12,
          y - r - 5,
          (24 * Math.max(0, enemy.hp)) / enemy.maxHp,
          2,
        );
      }
    }
    const glow = motion?.matches ? 0 : 4 + Math.sin(now / 180) * 2;
    dot(ctx, px, py, 10 + glow, '#312e81');
    dot(ctx, px, py, 8, '#f8fafc');
    ctx.strokeStyle = '#c4b5fd';
    ctx.lineWidth = 2;
    for (let i = 0; i < game.weaponLevels.length; i++) {
      if (!game.weaponLevels[i]) continue;
      const angle = (motion?.matches ? 0 : now / 500) + (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(angle) * 13, py + Math.sin(angle) * 13);
      ctx.lineTo(
        px + Math.cos(angle) * (25 + game.weaponLevels[i] * 2),
        py + Math.sin(angle) * (25 + game.weaponLevels[i] * 2),
      );
      ctx.stroke();
    }
    if (!motion?.matches) {
      for (const p of particles) {
        if (p.until > now) dot(ctx, p.x, p.y, 2, p.color);
      }
    }
  }

  return { clear, draw, impact, age, motion };
}

export { WIDTH, HEIGHT };
