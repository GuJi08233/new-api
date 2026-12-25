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
  WIDTH,
  HEIGHT,
  LAUNCH_Y,
  RADIUS,
  LINE_Y,
  PITCH,
  grids,
  trace,
} from './engine';

const TAU = 2 * Math.PI;
const CX = WIDTH / 2;
// A canopy of all six symbols on the title screen, independent of the seed.
// prettier-ignore
const COVER = [
  3, 3, 4, 5, 5, 1, 2, 2,
  4, 4, 1, 1, 2, 6, 6, 0,
  5, 1, 2, 2, 6, 3, 3, 4,
  5, 2, 0, 0, 0, 3, 4, 0,
  1, 0, 0, 0, 0, 0, 0, 5,
];
const PALETTE = [
  null,
  ['#ffb5d1', '#ff5181', '#be124f', '#841442'],
  ['#fff9a6', '#ffca29', '#e87509', '#944112'],
  ['#a4fff0', '#17e8ce', '#0085a0', '#005866'],
  ['#b3efff', '#4aacff', '#2553da', '#16398c'],
  ['#f1caff', '#c17afa', '#762fc8', '#582091'],
  ['#edffaf', '#a8eb40', '#43a416', '#38600d'],
];

function circle(ctx, x, y, r, fill, stroke, width) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

// Bake the glass, rim lighting and six distinct symbols once at high DPI.
function sprite(doc, color) {
  const image = doc.createElement('canvas');
  image.width = image.height = 128;
  const ctx = image.getContext('2d');
  const [light, mid, dark, ink] = PALETTE[color];
  const glass = ctx.createRadialGradient(47, 32, 4, 64, 62, 60);
  glass.addColorStop(0, light);
  glass.addColorStop(0.53, mid);
  glass.addColorStop(0.9, dark);
  glass.addColorStop(1, mid);
  circle(ctx, 64, 65, 61, '#02083488');
  circle(ctx, 64, 62, 59, glass, light, 2.5);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(26, 41);
  ctx.quadraticCurveTo(32, 29, 46, 25);
  ctx.strokeStyle = '#ffffffeb';
  ctx.lineWidth = 10;
  ctx.stroke();
  circle(ctx, 59, 21, 4, 'white');
  ctx.beginPath();
  ctx.arc(64, 62, 49, 0.45, 1.55);
  ctx.lineWidth = 5;
  ctx.strokeStyle = light + 'a6';
  ctx.stroke();

  ctx.translate(64, 66);
  ctx.beginPath();
  switch (color) {
    case 1: // heart
      ctx.moveTo(0, 23);
      ctx.bezierCurveTo(-45, -6, -15, -35, 0, -14);
      ctx.bezierCurveTo(15, -35, 45, -6, 0, 23);
      break;
    case 2: // star
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5,
          r = i % 2 ? 12 : 26;
        ctx.lineTo(Math.sin(a) * r, -Math.cos(a) * r);
      }
      break;
    case 3: // diamond
      ctx.moveTo(0, -24);
      ctx.lineTo(20, 0);
      ctx.lineTo(0, 24);
      ctx.lineTo(-20, 0);
      break;
    case 4: // triangle
      ctx.moveTo(0, -23);
      ctx.lineTo(23, 17);
      ctx.lineTo(-23, 17);
      break;
    case 5: // ring
      ctx.arc(0, 0, 22, 0, TAU);
      ctx.moveTo(10, 0);
      ctx.arc(0, 0, 10, 0, TAU, true);
      break;
    case 6: // plus
      ctx.rect(-7, -22, 14, 44);
      ctx.rect(-22, -7, 44, 14);
      break;
  }
  ctx.closePath();
  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.8;
  ctx.fill();
  return image;
}

export function createRenderer(canvas) {
  const view = canvas.ownerDocument.defaultView;
  const ratio = Math.min(view.devicePixelRatio || 1, 2);
  canvas.width = 400 * ratio;
  canvas.height = 600 * ratio;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const sprites = PALETTE.map(
    (colors, i) => colors && sprite(canvas.ownerDocument, i),
  );
  const motion = view.matchMedia?.('(prefers-reduced-motion: reduce)');
  const particles = Array.from({ length: 144 }, () => ({ until: 0 }));
  let cursor = 0,
    pushUntil = 0,
    points,
    aim,
    previous,
    degrees;

  function orb(color, x, y, r = RADIUS) {
    ctx.drawImage(sprites[color], x - r, y - r, 2 * r, 2 * r);
  }

  function impact(before, flight, now) {
    if (motion?.matches) return;
    const { result, next } = flight;
    if (next.offset !== before.offset && next.round === before.round)
      pushUntil = now + 170;
    const grid = grids[before.offset];
    if (result.popped.length) {
      const { x, y } = grid[result.cell];
      points = {
        text: '+' + (next.score - before.score),
        x: Math.max(1220, Math.min(WIDTH - 1220, x)),
        y: Math.max(1400, y),
        until: now + 640,
      };
    }
    // Falling bubbles go in last so large pops can't crowd them out.
    const removed = result.popped.concat(result.dropped);
    for (const [index, i] of removed.entries()) {
      const drop = index >= result.popped.length;
      const { x, y } = grid[i];
      for (let j = 0; j < (drop ? 1 : 7); j++) {
        const p = particles[cursor];
        cursor = (cursor + 1) % particles.length;
        p.x = x;
        p.y = y;
        p.drop = drop;
        p.color = drop ? before.board[i] : result.color;
        p.life = drop ? 640 : 360;
        p.until = now + p.life;
        p.vx = drop ? ((i % 5) - 2) * 245 : Math.sin((j * TAU) / 7) * 830;
        p.vy = drop ? -320 : Math.cos((j * TAU) / 7) * 830 - 350;
      }
    }
  }

  function draw(g, control, flight, now, playing) {
    const grid = grids[g.offset];
    const current = control.swapped ? g.next : g.current;
    const next = control.swapped ? g.current : g.next;
    const reduced = motion?.matches;
    if (reduced) {
      pushUntil = 0;
      points = null;
    }
    const rise = Math.max(0, (pushUntil - now) / 170);
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.setLineDash([106, 110]);
    ctx.beginPath();
    ctx.moveTo(0, LINE_Y);
    ctx.lineTo(WIDTH, LINE_Y);
    ctx.strokeStyle = '#ff7196c7';
    ctx.lineWidth = 30;
    ctx.stroke();
    ctx.setLineDash([]);
    for (const x of [0, WIDTH]) {
      const side = x === 0 ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(x, LINE_Y - 112);
      ctx.lineTo(x + side * 180, LINE_Y);
      ctx.lineTo(x, LINE_Y + 112);
      ctx.fillStyle = '#ff779c';
      ctx.fill();
    }
    const board = !playing && !g.shots ? COVER : g.board;
    for (let i = 0; i < board.length; i++) {
      if (!board[i]) continue;
      const { x, y } = grid[i];
      orb(board[i], x, y - PITCH * rise * rise);
    }

    if (playing && !flight) {
      if (g !== previous || degrees !== control.angle) {
        previous = g;
        degrees = control.angle;
        aim = trace(g, degrees);
      }
      ctx.beginPath();
      ctx.moveTo(CX, LAUNCH_Y);
      for (const [x, y] of aim.guide) ctx.lineTo(x, y);
      ctx.lineWidth = 94;
      ctx.strokeStyle = PALETTE[current][1] + '43';
      ctx.stroke();
      ctx.setLineDash([50, 144]);
      ctx.lineWidth = 42;
      ctx.strokeStyle = '#e8ffff';
      ctx.stroke();
      ctx.setLineDash([]);
      if (aim.guide.length === 3) {
        const [x, y] = aim.guide[1];
        circle(ctx, x, y, 95, 'white', PALETTE[current][1], 44);
      }
      if (aim.visible) {
        const { x, y } = grid[aim.cell];
        ctx.globalAlpha = 0.47;
        orb(current, x, y);
        ctx.globalAlpha = 1;
        circle(ctx, x, y, RADIUS - 20, null, '#f2ffffc9', 30);
      }
    }
    // Launcher with a sight that rotates in the same direction as the ray.
    circle(ctx, CX, LAUNCH_Y, 750, '#55f8ff21', '#83fdff42', 22);
    circle(ctx, CX, LAUNCH_Y, 622, '#081941', '#4deaf0', 40);
    ctx.save();
    ctx.translate(CX, LAUNCH_Y);
    ctx.rotate((-control.angle * Math.PI) / 180);
    ctx.beginPath();
    ctx.moveTo(695, -185);
    ctx.lineTo(900, 0);
    ctx.lineTo(695, 185);
    ctx.strokeStyle = '#c8ffff';
    ctx.lineWidth = 72;
    ctx.stroke();
    ctx.restore();
    if (playing) orb(next, 815, LAUNCH_Y, 405);
    if (!flight || reduced) orb(current, CX, LAUNCH_Y);
    else {
      const path = flight.result.path;
      const t = Math.max(0, (now - flight.start) / flight.duration);
      const step = Math.min(
        path.length - 2,
        Math.floor(t * (path.length / 2 - 1)) * 2,
      );
      orb(current, path[step], path[step + 1]);
    }

    let active = rise > 0;
    for (const p of particles) {
      if (reduced) p.until = 0;
      if (p.until <= now) continue;
      active = true;
      const t = 1 - (p.until - now) / p.life;
      const x = p.x + p.vx * t;
      const y = p.y + p.vy * t + (p.drop ? HEIGHT : 960) * t * t;
      ctx.globalAlpha = 1 - t * t;
      if (p.drop) orb(p.color, x, y, RADIUS * (1 - 0.38 * t));
      else circle(ctx, x, y, 98 * (1 - t), PALETTE[p.color][0]);
    }
    if (points?.until > now) {
      active = true;
      const t = (points.until - now) / 640;
      const y = points.y - 840 * (1 - t);
      ctx.globalAlpha = Math.min(1, t * 3);
      ctx.textAlign = 'center';
      ctx.font = '900 490px system-ui';
      ctx.strokeStyle = '#111b51';
      ctx.lineWidth = 115;
      ctx.strokeText(points.text, points.x, y);
      ctx.fillStyle = '#fff18e';
      ctx.fillText(points.text, points.x, y);
    }
    ctx.globalAlpha = 1;
    return active;
  }
  return { motion, draw, impact };
}
