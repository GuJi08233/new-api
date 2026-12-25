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

import {
  aimPath,
  BALL_RADIUS,
  CUP_HALF,
  cupX,
  FLOOR,
  HEIGHT,
  LAUNCH_Y,
  ORANGE,
  PURPLE,
  GREEN,
  PEG_RADIUS,
  WIDTH,
} from './engine';

const W = WIDTH / 100,
  H = HEIGHT / 100;
const TAU = 2 * Math.PI;
const colors = [
  ['#ffffff', '#c8fbff', '#51d9ff'],
  ['#cdfbff', '#56cbff', '#2364ce'],
  ['#fff3be', '#ffab44', '#f4521e'],
  ['#fff2ff', '#e697ff', '#8726d8'],
  ['#daffcf', '#58ffbb', '#009e81'],
];

function disk(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

function star(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    const d = i % 2 ? r * 0.31 : r;
    ctx.lineTo(x + d * Math.cos(a), y + d * Math.sin(a));
  }
  ctx.closePath();
  ctx.fill();
}

// Paint the sky and jewel surfaces once at display resolution. Each flight
// frame then needs only blits for the backdrop and surviving pegs.
function sky(ctx) {
  const space = ctx.createLinearGradient(0, 0, W, H);
  space.addColorStop(0, '#121d49');
  space.addColorStop(0.57, '#0b102d');
  space.addColorStop(1, '#152656');
  ctx.fillStyle = space;
  ctx.fillRect(0, 0, W, H);
  for (const [x, y, r, tint] of [
    [40, 330, 225, '#4630a862'],
    [385, 90, 180, '#276ccc55'],
    [200, 600, 170, '#097d9855'],
  ]) {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, tint);
    glow.addColorStop(1, '#22167300');
    disk(ctx, x, y, r, glow);
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#9ab5ff22';
  for (const r of [115, 178, 235]) {
    ctx.beginPath();
    ctx.ellipse(210, 275, r * 1.3, r * 0.76, -0.62, 0, TAU);
    ctx.stroke();
  }
  for (let i = 1; i <= 200; i++) {
    const x = (i * 107) % W,
      y = (i * i * 71 + i * 11) % H;
    if (i % 23 === 0) star(ctx, x, y, 3.5, '#a9dfffad');
    else
      disk(ctx, x, y, 0.45 + (i % 4) * 0.2, i % 3 ? '#adbeff66' : '#cfeaffbf');
  }
  // A small ringed planet in the upper-right corner.
  const moon = ctx.createLinearGradient(340, 16, 369, 53);
  moon.addColorStop(0, '#8acfff');
  moon.addColorStop(0.45, '#5966bd');
  moon.addColorStop(1, '#21245a');
  disk(ctx, 355, 34, 17, moon);
  ctx.beginPath();
  ctx.ellipse(355, 34, 30, 6, -0.36, -0.7, Math.PI + 0.7);
  ctx.strokeStyle = '#b5b9ffe0';
  ctx.lineWidth = 2;
  ctx.stroke();
  for (const x of [3, W - 3]) {
    ctx.fillStyle = '#809fff3b';
    ctx.fillRect(x - 1, 0, 2, H);
    for (let y = 24; y < 490; y += 36) disk(ctx, x, y, 1.4, '#84d8ff');
  }
  ctx.fillStyle = '#050a2380';
  ctx.fillRect(0, FLOOR / 100, W, 32);
  ctx.fillStyle = '#70dfff55';
  ctx.fillRect(0, FLOOR / 100, W, 1);
}

function jewel(ctx, kind) {
  const [light, bright, dark] = colors[kind];
  const r = (kind ? PEG_RADIUS : BALL_RADIUS) / 100;
  const glow = ctx.createRadialGradient(0, 0, r, 0, 0, 22);
  glow.addColorStop(0, bright + (kind === 1 ? '55' : 'aa'));
  glow.addColorStop(1, bright + '00');
  disk(ctx, 0, 0, 22, glow);
  const gem = ctx.createRadialGradient(-3, -5, 1, 0, 0, r);
  gem.addColorStop(0, light);
  gem.addColorStop(0.4, bright);
  gem.addColorStop(1, dark);
  disk(ctx, 0, 1, r + 1.5, '#040929ac');
  disk(ctx, 0, 0, r + 0.6, light);
  disk(ctx, 0, 0, r - 0.6, gem);
  if (kind === ORANGE) {
    star(ctx, 0, 0, 7, '#fffbd5');
    ctx.strokeStyle = '#ffc05b';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(0, 0, r + 3, 0, TAU);
    ctx.stroke();
  } else if (kind === PURPLE) {
    ctx.fillStyle = '#57107b';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('×2', 0, 4);
  } else if (kind === GREEN) {
    disk(ctx, -3.4, 1, 3, '#056752');
    disk(ctx, 3.4, -1, 3, '#056752');
  } else disk(ctx, -3, -4, 2, '#ffffffea');
}

function launcher(ctx, angle, loaded, atlas) {
  ctx.save();
  ctx.translate(W / 2, LAUNCH_Y / 100);
  ctx.rotate((-angle * Math.PI) / 180);
  ctx.fillStyle = '#436299';
  ctx.strokeStyle = '#91dfff';
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.roundRect(-9, 0, 18, 30, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#132856';
  ctx.fillRect(-6, 4, 12, 24);
  ctx.fillStyle = '#ffdb87';
  ctx.fillRect(-11, 23, 22, 5);
  disk(ctx, 0, 0, 18, '#7dbff3');
  disk(ctx, 0, 0, 16, '#304582');
  disk(ctx, 0, 0, 12, '#091736');
  if (loaded) ctx.drawImage(atlas, 0, 0, 88, 88, -22, -22, 44, 44);
  else star(ctx, 0, 0, 8, '#6687be');
  ctx.restore();
}

function catcher(ctx, g) {
  const x = cupX(g.ticks) / 100,
    y = FLOOR / 100,
    half = CUP_HALF / 100;
  const bonus = g.last?.caught || 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(-half, 0);
  ctx.lineTo(half, 0);
  ctx.lineTo(half - 12, 21);
  ctx.lineTo(12, 21);
  ctx.lineTo(0, 26);
  ctx.lineTo(-12, 21);
  ctx.lineTo(-half + 12, 21);
  ctx.closePath();
  ctx.fillStyle = bonus ? '#157768' : '#24559a';
  ctx.strokeStyle = bonus ? '#72ffbd' : '#76dfff';
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = bonus ? '#8affbd' : '#b6f5ff';
  ctx.fillRect(-half, -2, 2 * half, 5);
  if (bonus) {
    ctx.fillStyle = '#edfff9';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('+' + bonus, 0, 17);
  } else {
    star(ctx, 0, 12, 7, '#ffe4a6');
    for (const offset of [-15, 15]) star(ctx, offset, 12, 4, '#8adeff');
  }
  ctx.restore();
}

export function createRenderer(canvas) {
  const doc = canvas.ownerDocument;
  const motion = doc.defaultView?.matchMedia?.(
    '(prefers-reduced-motion: reduce)',
  );
  const ctx = canvas.getContext('2d');
  canvas.width = W * 2;
  canvas.height = H * 2;
  ctx.scale(2, 2);
  const backdrop = doc.createElement('canvas');
  backdrop.width = canvas.width;
  backdrop.height = canvas.height;
  const bg = backdrop.getContext('2d');
  bg.scale(2, 2);
  sky(bg);
  const atlas = doc.createElement('canvas');
  atlas.width = 88 * colors.length;
  atlas.height = 88;
  const art = atlas.getContext('2d');
  colors.forEach((_, i) => {
    art.setTransform(2, 0, 0, 2, i * 88 + 44, 44);
    jewel(art, i);
  });

  // Bursts expire in simulation time. Nothing animates past the landing.
  const bursts = [];
  const trails = new Map();
  function impact(x, y, kind, points, tick) {
    if (motion?.matches) return;
    bursts.push({
      x: x / 100,
      y: y / 100,
      color: colors[kind][1],
      points,
      tick,
    });
  }

  function draw(g, angle, aiming) {
    const effects = g.flying && !motion?.matches;
    if (!effects) {
      bursts.length = 0;
      trails.clear();
    }
    ctx.drawImage(backdrop, 0, 0, W, H);
    for (const p of g.pegs) {
      if (p.kind)
        ctx.drawImage(
          atlas,
          p.kind * 88,
          0,
          88,
          88,
          p.x / 100 - 22,
          p.y / 100 - 22,
          44,
          44,
        );
    }
    if (aiming && !g.flying) {
      const path = aimPath(g, angle);
      ctx.beginPath();
      for (const [x, y] of path) ctx.lineTo(x / 100, y / 100);
      ctx.strokeStyle = '#e2faffed';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.setLineDash([3, 7]);
      ctx.stroke();
      ctx.setLineDash([]);
      const [x, y] = path.at(-1);
      disk(ctx, x / 100, y / 100, 3.5, '#ecffff');
    }
    launcher(ctx, angle, aiming && !g.flying, atlas);
    if (aiming) {
      ctx.fillStyle = '#c2e6ff';
      ctx.textAlign = 'center';
      ctx.font = 'bold 15px monospace';
      ctx.fillText((angle > 0 ? '+' : '') + angle + '°', 50, 39);
    }
    catcher(ctx, g);
    for (const b of g.flight) {
      const x = b.x / 100,
        y = b.y / 100;
      if (effects) {
        const tail = trails.get(b) || [];
        if (tail.length === 9) tail.shift();
        tail.push([x, y]);
        trails.set(b, tail);
        for (let j = 0; j < tail.length; j++) {
          disk(ctx, tail[j][0], tail[j][1], 1 + j * 0.6, '#85efff54');
        }
      }
      ctx.drawImage(atlas, 0, 0, 88, 88, x - 22, y - 22, 44, 44);
    }
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    for (let i = bursts.length - 1; i >= 0; i--) {
      const { x, y, color, points, tick } = bursts[i];
      const u = (g.ticks - tick) / 96;
      if (u >= 1) {
        bursts.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = 1 - u;
      const d = 10 + 28 * u;
      for (let j = 0; j < 8; j++) {
        const a = (j * TAU) / 8 + tick;
        star(
          ctx,
          x + Math.cos(a) * d,
          y + Math.sin(a) * d + u * u * 10,
          4 - 3 * u,
          color,
        );
      }
      ctx.fillStyle = '#fff';
      ctx.fillText('+' + points, x, y - 10 - 26 * u);
    }
    ctx.globalAlpha = 1;
  }
  return { draw, impact };
}
