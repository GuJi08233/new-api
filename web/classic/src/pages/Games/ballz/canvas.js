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
  CELL,
  COLUMNS,
  ROWS,
  HEIGHT,
  WIDTH,
  RADIUS,
  FLOOR,
  ORB,
  aimPath,
} from './engine';
import { playSound } from '../common/sound';

const SIZE = CELL / 1000;
const INSET = RADIUS / 1000;
const W = WIDTH / 1000;
const H = HEIGHT / 1000;
const BASE = FLOOR / 1000;
const MINT = '#63ffb2';
const WHITE = '#f1fcff';
const DASH = [3, 9];
const SOLID = [];
const HEAT = [
  '#58ecf5',
  '#58d5fc',
  '#8cafff',
  '#ffce66',
  '#ffa24c',
  '#ff7954',
  '#ff576e',
  '#ff385c',
];
const heat = (hp) => HEAT[Math.min(HEAT.length - 1, Math.floor((hp - 1) / 4))];

// The attract screen is an illustration, independent of the session seed.
// prettier-ignore
const COVER = [
  0, 8, 12, 28, 15, 6, 0,
  3, 0, 19, 0, 23, 0, 4,
  0, ORB, 0, 0, 0, 10, 0,
];

function dot(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function drawTile(ctx, i, hp, flash, pulse) {
  const x = (i % COLUMNS) * SIZE;
  const y = Math.floor(i / COLUMNS) * SIZE;
  if (hp === ORB) {
    dot(ctx, x + 30, y + 30, 21 + pulse, '#4ade8025');
    dot(ctx, x + 30, y + 30, 16, MINT);
    dot(ctx, x + 30, y + 30, 14, '#0a453b');
    ctx.fillStyle = MINT;
    ctx.font = '900 16px system-ui';
    ctx.fillText('+1', x + 30, y + 30);
    return;
  }
  const side = SIZE - 2 * INSET;
  ctx.beginPath();
  ctx.roundRect(x + INSET, y + INSET, side, side, 9);
  ctx.fillStyle = heat(hp);
  ctx.fill();
  ctx.fillStyle = '#11103940';
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(x + INSET, y + INSET, side, side - 4, 9);
  ctx.fillStyle = heat(hp);
  ctx.fill();
  if (flash > 0) {
    ctx.globalAlpha = flash;
    ctx.fillStyle = 'white';
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = '#ffffff70';
  ctx.fillRect(x + 13, y + 8, side - 16, 2);
  ctx.fillStyle = '#101735';
  ctx.font = hp >= 100 ? '850 19px system-ui' : '850 22px system-ui';
  ctx.fillText(String(hp), x + 30, y + 29);
}

// A single pool per canvas. New bursts overwrite the oldest shards.
export function createRenderer(canvas) {
  const view = canvas.ownerDocument?.defaultView ?? globalThis;
  const ratio = Math.min(view.devicePixelRatio || 1, 2);
  canvas.width = W * ratio;
  canvas.height = H * ratio;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineCap = 'round';
  const motion = view.matchMedia?.('(prefers-reduced-motion: reduce)');
  const flash = new Float64Array(COLUMNS * ROWS);
  const shards = Array.from({ length: 128 }, () => ({ until: 0 }));
  let cursor = 0;
  let path, lastAngle, lastTurn;

  function impact(i, hp) {
    playSound(hp === ORB ? 'reveal' : hp === 1 ? 'break' : 'hit');
    if (motion?.matches) return;
    const time = performance.now();
    flash[i] = time + 95;
    if (hp > 1) return;
    for (let n = 0; n < 12; n++) {
      const p = shards[cursor];
      cursor = (cursor + 1) % shards.length;
      p.x = ((i % COLUMNS) + 0.5) * SIZE;
      p.y = (Math.floor(i / COLUMNS) + 0.5) * SIZE;
      p.vx = (Math.random() - 0.5) * 230;
      p.vy = -15 - Math.random() * 155;
      p.color = hp === ORB ? MINT : heat(hp);
      p.until = time + 390;
    }
  }

  function draw(game, angle, time, cover = false) {
    const reduced = motion?.matches;
    const pulse = reduced ? 0 : 2 * Math.sin(time / 190);
    const board = cover ? COVER : game.board;
    // A row shift must not flash the new occupant of the old cell.
    if (game.turn !== lastTurn || game.over) flash.fill(0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#ff667714';
    ctx.fillRect(0, H - SIZE, W, SIZE);
    ctx.fillStyle = '#ff8d9c77';
    for (let x = 0; x < W; x += 12) ctx.fillRect(x, H - SIZE, 5, 1.5);
    for (let i = 0; i < board.length; i++) {
      if (!board[i]) continue;
      drawTile(
        ctx,
        i,
        board[i],
        reduced ? 0 : Math.min(1, (flash[i] - time) / 95),
        pulse,
      );
    }

    if (cover) {
      for (let i = 0; i < 12; i++) {
        const x = i < 7 ? 210 + i * 30 : 390 - (i - 6) * 33;
        dot(ctx, x, BASE - i * 31, 3 + i * 0.42, WHITE);
      }
      return;
    }
    if (game.flying) {
      for (let i = 0; i < game.active; i++) {
        const b = game.flight[i];
        const x = b.x / 1000,
          y = b.y / 1000;
        if (!reduced) {
          dot(ctx, x - b.vx / 600, y - b.vy / 600, 3, '#62cfff55');
          dot(ctx, x - b.vx / 1200, y - b.vy / 1200, 4, '#90ebff99');
        }
        dot(ctx, x, y, INSET, WHITE);
      }
      if (game.nextX !== null) {
        const x = game.nextX / 1000;
        ctx.strokeStyle = MINT;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(x - 6, BASE - 17);
        ctx.lineTo(x, BASE - 11);
        ctx.lineTo(x + 6, BASE - 17);
        ctx.stroke();
        dot(ctx, x, BASE, INSET, MINT);
      }
    } else if (!game.over) {
      if (angle !== lastAngle || game.turn !== lastTurn) {
        path = aimPath(game, angle);
        lastAngle = angle;
        lastTurn = game.turn;
      }
      ctx.setLineDash(DASH);
      ctx.lineDashOffset = reduced ? 0 : -(time / 24) % 12;
      ctx.lineWidth = 3;
      for (let i = 1; i < path.length; i++) {
        ctx.strokeStyle = i === 1 ? '#e6faffdb' : '#69f1ff';
        ctx.beginPath();
        ctx.moveTo(path[i - 1][0] / 1000, path[i - 1][1] / 1000);
        ctx.lineTo(path[i][0] / 1000, path[i][1] / 1000);
        ctx.stroke();
      }
      ctx.setLineDash(SOLID);
      dot(ctx, path[1][0] / 1000, path[1][1] / 1000, 5, '#69f1ff');
    }
    if (!game.over && (!game.flying || game.remaining)) {
      const x = game.launchX / 1000;
      dot(ctx, x, BASE, 14 + pulse, '#67e8f944');
      dot(ctx, x, BASE, INSET, WHITE);
      const labelX = Math.min(W - 25, Math.max(25, x + (angle > 0 ? -26 : 26)));
      ctx.font = 'bold 15px system-ui';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#0b122a';
      ctx.fillStyle = WHITE;
      const text = '×' + (game.flying ? game.remaining : game.balls);
      ctx.strokeText(text, labelX, BASE - 16);
      ctx.fillText(text, labelX, BASE - 16);
    }
    if (reduced) return;
    for (const p of shards) {
      if (p.until <= time) continue;
      const age = Math.max(0, 0.39 - (p.until - time) / 1000);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = 1 - age / 0.39;
      ctx.fillRect(p.x + p.vx * age, p.y + p.vy * age + 300 * age * age, 4, 5);
    }
    ctx.globalAlpha = 1;
  }
  return { draw, impact, motion };
}
