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

import { HEIGHT, WIDTH, LINE, RADII, WATERMELON, aimX } from './engine';

// Each tier gets its own highlight, skin and shaded rim.
const palette = [
  ['#ffb7ac', '#ed3550', '#a21442'],
  ['#ffcfb1', '#ff6467', '#c71e45'],
  ['#e7ccff', '#9c6beb', '#5631a0'],
  ['#fff29a', '#ffad32', '#ea6519'],
  ['#ffd386', '#ff6929', '#bf3716'],
  ['#ffb794', '#e93231', '#9b1831'],
  ['#fffdb3', '#c3de4d', '#77a320'],
  ['#ffe3dd', '#ff9db0', '#e76582'],
  ['#fffcac', '#ffd345', '#e9931e'],
  ['#ffffbf', '#bada81', '#5caa70'],
  ['#c1fb6a', '#51c676', '#08765c'],
];

function oval(ctx, color, x, y, rx, ry = rx, angle = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

// Render at high resolution once. During play even the striped watermelon
// takes a single drawImage per frame.
const sprites = [];
function fruitSprite(tier) {
  if (sprites[tier]) return sprites[tier];
  const image = document.createElement('canvas');
  image.width = 240;
  image.height = 264;
  const ctx = image.getContext('2d');
  ctx.translate(120, 148);
  const [light, skin, rim] = palette[tier];
  const glow = ctx.createRadialGradient(-36, -56, 2, 0, 0, 104);
  glow.addColorStop(0, light);
  glow.addColorStop(0.6, skin);
  glow.addColorStop(1, rim);
  oval(ctx, '#54275029', 0, 6, 101);
  oval(ctx, glow, 0, 0, 100);
  ctx.save();
  ctx.clip();
  if (tier === WATERMELON) {
    for (const x of [-86, -45, 0, 45, 86]) {
      ctx.beginPath();
      ctx.moveTo(x * 0.38, -105);
      ctx.bezierCurveTo(x * 1.36 - 15, -65, x * 1.36 - 15, 65, x * 0.38, 105);
      ctx.bezierCurveTo(x * 1.36 + 15, 65, x * 1.36 + 15, -65, x * 0.38, -105);
      ctx.fillStyle = '#00664b99';
      ctx.fill();
    }
  } else if (tier === 8 || tier === 9) {
    ctx.strokeStyle = tier === 8 ? '#c779185c' : '#fffdc180';
    ctx.lineWidth = tier === 8 ? 4 : 2;
    const gap = tier === 8 ? 52 : 29;
    for (let i = -200; i <= 200; i += gap) {
      ctx.beginPath();
      ctx.moveTo(i - 80, -100);
      ctx.lineTo(i + 80, 100);
      ctx.moveTo(i + 80, -100);
      ctx.lineTo(i - 80, 100);
      ctx.stroke();
    }
  } else if (tier === 1 || tier === 6) {
    for (let y = -60; y <= 75; y += 36) {
      for (let x = -80 + (y % 72 === -60 ? 16 : 0); x <= 80; x += 32) {
        if (tier === 1) oval(ctx, '#ffe78a', x, y, 4, 8, x * 0.006);
        else oval(ctx, '#82953199', x, y, 2.4);
      }
    }
  } else if (tier === 2) {
    for (const [x, y] of [
      [-55, -58],
      [5, -67],
      [60, -47],
      [-82, 0],
      [78, 12],
      [48, 70],
      [-28, 73],
    ]) {
      oval(ctx, '#48248e40', x, y, 33);
      oval(ctx, '#d1a4ff75', x - 4, y - 8, 29);
      oval(ctx, '#fff9', x - 13, y - 18, 7, 5, -0.55);
    }
  } else if (tier === 7) {
    ctx.strokeStyle = '#c6476a70';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-10, -110);
    ctx.quadraticCurveTo(23, -76, 9, -30);
    ctx.stroke();
  }
  ctx.restore();

  // Calyx, crown or leaf.
  if ([1, 4, 8].includes(tier)) {
    for (const i of [-2, -1, 0, 1, 2]) {
      const tall = tier === 8;
      oval(
        ctx,
        i % 2 ? '#187757' : '#52ad52',
        i * 20,
        tall ? -102 + Math.abs(i) * 6 : -89 + Math.abs(i) * 5,
        15,
        tall ? 42 : 31,
        i * (tall ? 0.53 : 0.85),
      );
    }
  } else {
    ctx.strokeStyle = '#6f502f';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -87);
    ctx.quadraticCurveTo(-7, -113, tier === 0 ? 24 : -16, -126);
    ctx.stroke();
    oval(ctx, '#237c50', 22, -109, 36, 15, -0.43);
    oval(ctx, '#81ce51', 20, -116, 29, 9, -0.43);
  }
  oval(ctx, '#ffffff99', -47, -51, 24, 12, -0.6);
  oval(ctx, '#ffffffad', -70, -29, 7);
  for (const sign of [-1, 1]) {
    oval(ctx, '#ff8697ce', sign * 54, 28, 17, 10);
    oval(ctx, '#432036', sign * 33, 5, 10, 15);
    oval(ctx, 'white', sign * 33 - 2, 0, 4);
  }
  ctx.beginPath();
  ctx.moveTo(-13, 21);
  ctx.quadraticCurveTo(0, 39, 13, 21);
  ctx.strokeStyle = '#432036';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.stroke();
  sprites[tier] = image;
  return image;
}

export function drawFruit(ctx, tier, x, y, r = RADII[tier]) {
  ctx.drawImage(
    fruitSprite(tier),
    x - 1.2 * r,
    y - 1.48 * r,
    2.4 * r,
    2.64 * r,
  );
}

// A static ink-wash landscape under the transparent playfield.
export function paintValley(ctx) {
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  sky.addColorStop(0, '#b2eadf');
  sky.addColorStop(0.53, '#fff5d7');
  sky.addColorStop(1, '#fdd3a0');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  for (const [r, color] of [
    [75, '#fff9db52'],
    [60, '#fff9db8a'],
    [48, '#fffce3'],
  ])
    oval(ctx, color, 265, 185, r);
  for (const [x, y, s] of [
    [15, 110, 1],
    [342, 128, 0.8],
    [75, 235, 0.64],
    [298, 248, 0.9],
  ]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    for (const [cx, cy, rx, ry] of [
      [0, 0, 76, 8],
      [-26, -9, 31, 15],
      [8, -17, 32, 23],
      [38, -8, 20, 12],
    ])
      oval(ctx, '#fffdf0', cx, cy, rx, ry);
    ctx.restore();
  }
  for (const [x, y, w, h, color] of [
    [80, 320, 120, 405, '#cee5cf'],
    [287, 307, 125, 388, '#badfce'],
    [5, 301, 118, 358, '#9ed2be'],
    [379, 332, 141, 365, '#8ccab2'],
    [100, 401, 165, 397, '#7ac4a6'],
    [285, 426, 195, 416, '#66ad99'],
  ]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - w, HEIGHT);
    ctx.bezierCurveTo(x - w * 0.6, h, x - w * 0.35, y, x, y);
    ctx.bezierCurveTo(x + w * 0.35, y, x + w * 0.4, h, x + w, HEIGHT);
    ctx.fill();
  }
  for (const [x, y] of [
    [44, 175],
    [122, 98],
    [305, 68],
    [160, 278],
    [235, 320],
    [76, 352],
    [313, 394],
  ]) {
    oval(ctx, '#fffef2', x, y, 1.4, 6);
    oval(ctx, '#fffef2', x, y, 5, 1.4);
  }
}

export function paintPoster(ctx) {
  for (const [tier, x, y, r] of [
    [2, 41, 367, 33],
    [6, 312, 360, 38],
    [7, 53, 445, 53],
    [10, 180, 407, 89],
    [8, 310, 448, 50],
    [3, 106, 477, 24],
    [1, 255, 474, 26],
    [0, 79, 396, 15],
  ]) {
    drawFruit(ctx, tier, x, y, r);
  }
}

const BURST_MS = 940;

// Return whether a visual effect still needs another frame.
export function paintBoard(ctx, run, now, reduced, t) {
  const { game, aim, bursts } = run;
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  ctx.save();
  ctx.setLineDash([7, 6]);
  ctx.strokeStyle = run.warning ? '#dc2849' : '#e77d77';
  ctx.lineWidth = run.warning ? 3 : 1.5;
  const flashing = !reduced && now < run.warningUntil;
  if (flashing)
    ctx.globalAlpha = 0.7 + 0.3 * Math.cos((run.warningUntil - now) / 150);
  ctx.beginPath();
  ctx.moveTo(0, LINE);
  ctx.lineTo(WIDTH, LINE);
  ctx.stroke();
  ctx.restore();
  for (const f of game.fruits) drawFruit(ctx, f.tier, f.x / 1000, f.y / 1000);

  if (!game.remaining && !game.over && !run.submitting) {
    const x = aimX(aim, game.current);
    const r = RADII[game.current];
    let landing = HEIGHT - r;
    for (const f of game.fruits) {
      const reach = (r + RADII[f.tier]) ** 2 - (f.x / 1000 - x) ** 2;
      if (reach >= 0)
        landing = Math.min(landing, f.y / 1000 - Math.sqrt(reach));
    }
    ctx.save();
    ctx.strokeStyle = '#176b64a8';
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 6]);
    ctx.beginPath();
    ctx.moveTo(x, 36);
    ctx.lineTo(x, landing);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x, landing, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    drawFruit(ctx, game.current, x, 36);
  }

  if (reduced) return false;
  while (bursts.length && now - bursts[0].time >= BURST_MS) bursts.shift();
  for (const burst of bursts) {
    const { x, y, points, tier, multiplier } = burst;
    const p = (now - burst.time) / BURST_MS;
    ctx.save();
    ctx.globalAlpha = Math.min(1, 3 * (1 - p));
    const count = tier === WATERMELON ? 52 : 10;
    const speed = tier === WATERMELON ? 175 : 55;
    for (let i = 0; i < count; i++) {
      const angle = i * 2.4;
      const distance = speed * (0.65 + (i % 5) * 0.11) * p;
      oval(
        ctx,
        ['#fff6ad', '#ff637a', '#f9bf26', '#42e6bf'][i % 4],
        x + Math.cos(angle) * distance,
        y + Math.sin(angle) * distance + 80 * p * p - 53 * p,
        3,
        5,
        angle,
      );
    }
    // Keep the particles at each contact, but show only one running
    // score for the chain so simultaneous merges don't obscure each other.
    if (burst !== bursts[bursts.length - 1]) {
      ctx.restore();
      continue;
    }
    const text =
      multiplier > 1
        ? t('games.suika.combo', { multiplier, points })
        : '+' + points;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.font = '900 18px system-ui, sans-serif';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#fffceb';
    ctx.fillStyle = multiplier > 1 ? '#cb3c48' : '#126054';
    const half = Math.min(155, ctx.measureText(text).width / 2 + 4);
    const tx = Math.max(half, Math.min(WIDTH - half, x));
    const ty = Math.max(28, y - RADII[tier] - 44 * p);
    ctx.strokeText(text, tx, ty, 300);
    ctx.fillText(text, tx, ty, 300);
    ctx.restore();
  }
  return flashing || bursts.length > 0;
}
