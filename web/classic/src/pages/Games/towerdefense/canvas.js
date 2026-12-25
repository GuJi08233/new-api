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

import { COLUMNS, ROWS, UNIT, range, towerAt } from './engine';

const CELL = 60;
const W = COLUMNS * CELL;
const H = ROWS * CELL;
const pixel = (coord) => CELL * (coord / UNIT + 0.5);
const colors = {
  sword: '#68ffca',
  frost: '#8ae8ff',
  thunder: '#d2a4ff',
  cannon: '#ffb460',
};
const terrains = [
  ['#0e383d', '#215353', '#2b6560', '#86cf97', '#926749', '#f2cd88', '#dfab6a'],
  ['#122b52', '#224472', '#2c5b84', '#a1e6ff', '#5672a4', '#d0f5ff', '#9acfe8'],
  ['#331b30', '#54293a', '#6c3441', '#ff9966', '#b33829', '#ffb457', '#ff753e'],
];

function polygon(c, points, fill, stroke, width = 2) {
  c.beginPath();
  c.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  c.closePath();
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke();
  }
}

function circle(c, x, y, r, fill, stroke, width = 2) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke();
  }
}

// Static, map-specific tilework and route are painted once per game.
function terrain(c, g) {
  const [base, shade, light, leaf, edge, sand, rock] = terrains[g.map - 1];
  c.fillStyle = base;
  c.fillRect(0, 0, W, H);
  for (let i = 0; i < g.road.length; i++) {
    const x = (i % COLUMNS) * CELL,
      y = Math.floor(i / COLUMNS) * CELL;
    const n = (i * 73 + i * i * 13) % 101;
    c.fillStyle = n % 3 === 1 ? shade : light;
    c.beginPath();
    c.roundRect(x + 1, y + 1, 58, 57, 7);
    c.fill();
    c.fillStyle = '#f4ffed16';
    c.fillRect(x + 7, y + 2, 46, 2);
    if (g.road[i]) continue;
    // Tiny grass fans, splinters of ice or volcanic embers.
    c.save();
    c.translate(x + (n % 2 ? 12 : 48), y + (n % 4 < 2 ? 44 : 15));
    c.globalAlpha = 0.52;
    polygon(c, [-8, -5, 0, 0, 2, -10, 4, 0, 10, -4, 3, 4, -3, 3], leaf);
    circle(c, 5, -9, 1.6, leaf);
    c.restore();
    c.fillStyle = '#edfdec35';
    c.fillRect(x + 25, y + 29, 10, 2);
    c.fillRect(x + 29, y + 25, 2, 10);
  }
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  for (const p of g.path) c.lineTo(p.x * CELL + 30, p.y * CELL + 30);
  for (const [width, color] of [
    [60, base],
    [55, edge],
    [48, sand],
    [42, rock],
  ]) {
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  }
  c.lineWidth = 38;
  c.strokeStyle = sand;
  c.setLineDash([17, 3]);
  c.stroke();
  c.setLineDash([]);
  g.path.forEach(({ x, y }, i) => {
    c.save();
    c.translate(x * CELL + 30, y * CELL + 30);
    const next = g.path[i + 1];
    if (!i) {
      // Vermilion gate
      c.fillStyle = '#992c30';
      c.fillRect(-16, -14, 7, 34);
      c.fillRect(9, -14, 7, 34);
      c.fillRect(-22, -9, 44, 5);
      polygon(
        c,
        [-26, -23, 0, -19, 26, -23, 21, -13, -21, -13],
        '#e86d41',
        '#77343a',
      );
      polygon(c, [-4, 0, 6, 7, -4, 14], '#fff1ac', '#8e372b');
    } else if (!next) {
      circle(c, 0, 0, 28, '#0b2e45', '#ffed9b', 3);
      polygon(c, [0, -23, 15, -2, 0, 23, -15, -2], '#2eddb9', '#fff9af', 3);
      polygon(c, [0, -18, 0, 2, -12, -2], '#efffee');
      polygon(c, [0, 2, 12, -2, 0, 18], '#1788a4');
    } else {
      c.rotate(Math.atan2(next.y - y, next.x - x));
      circle(c, 7, 12, 2, edge + '70');
      circle(c, -9, -13, 3, edge + '50');
      if (i % 3 === 1) polygon(c, [-6, -10, 6, 0, -6, 10, -1, 0], edge + 'ac');
    }
    c.restore();
  });
}

function drawTower(c, x, y, kind, level) {
  const ink = '#102039',
    tint = colors[kind];
  c.save();
  c.translate(x, y);
  circle(c, 0, 5, 24, '#06152570');
  polygon(
    c,
    [-21, 5, -15, -11, 15, -11, 21, 5, 17, 19, 0, 24, -17, 19],
    ink,
    '#071827',
  );
  polygon(c, [-20, 8, -13, 0, 13, 0, 20, 8, 0, 15], tint);
  polygon(c, [-24, 5, -12, -8, 12, -8, 24, 5, 0, 11], '#28455c', ink);
  circle(c, 0, -5, 17, ink, tint, 2.5);
  switch (kind) {
    case 'sword':
      c.rotate(0.52);
      polygon(
        c,
        [
          0, -26, 5, -17, 3, 3, 9, 1, 10, 6, 2, 8, 2, 14, -2, 14, -2, 8, -10, 6,
          -9, 1, -3, 3, -5, -17,
        ],
        tint,
        ink,
      );
      polygon(c, [0, -23, 0, 2, -3, -15], 'white');
      break;
    case 'frost':
      c.translate(0, -5);
      for (let i = 0; i < 6; i++) {
        c.rotate(Math.PI / 3);
        polygon(c, [0, -20, 5, -11, 0, -3, -5, -11], tint, ink, 1);
      }
      circle(c, 0, 0, 5, 'white');
      break;
    case 'thunder':
      polygon(
        c,
        [2, -26, -14, -2, -3, -2, -7, 15, 14, -11, 4, -11, 10, -26],
        tint,
        ink,
      );
      polygon(c, [2, -21, -8, -5, 0, -5, -3, 5, 8, -8, 0, -8], 'white');
      break;
    case 'cannon':
      polygon(c, [-12, -9, 3, -25, 19, -13, 7, 6], '#b87042', ink);
      circle(c, 11, -18, 11, ink, tint, 4);
      circle(c, 11, -18, 5, '#fd673d');
      circle(c, -6, 0, 9, tint, ink);
      circle(c, -6, 0, 5, '#9c4b33');
      break;
  }
  c.restore();
  for (let i = 0; i < level; i++)
    circle(c, x + (i - (level - 1) / 2) * 10, y + 18, 3.5, '#fff3a4', ink, 1);
}

function drawEnemy(c, e) {
  if (e.hp <= 0) return;
  const boss = e.kind === 'boss',
    scout = e.kind === 'scout',
    armor = e.kind === 'armor';
  const tint = boss
    ? '#d94275'
    : armor
      ? '#758aad'
      : scout
        ? '#ff9835'
        : '#da4845';
  const ink = '#301d39';
  c.save();
  c.translate(pixel(e.x), pixel(e.y));
  if (boss) c.scale(1.48, 1.48);
  if (scout) c.scale(0.83, 0.83);
  circle(c, 0, 5, 16, '#25143155');
  if (e.slow) circle(c, 0, 0, 19, '#70dcff88', '#cefaff');
  polygon(
    c,
    [-16, 9, -13, -8, 0, -16, 13, -8, 16, 9, 6, 15, 0, 11, -6, 15],
    tint,
    ink,
    2.5,
  );
  if (boss || armor) {
    polygon(
      c,
      [-19, -18, -9, -11, 0, -18, 9, -11, 19, -18, 15, 0, 0, -5, -15, 0],
      boss ? '#ffcb61' : '#d3e1ef',
      ink,
    );
  } else {
    polygon(c, [-15, -16, -4, -9, -13, -5], tint, ink);
    polygon(c, [15, -16, 4, -9, 13, -5], tint, ink);
  }
  polygon(c, [-12, -3, 0, 0, 12, -3, 9, 8, -9, 8], ink);
  c.fillStyle = '#fff1ae';
  c.fillRect(-7, 2, 4, 4);
  c.fillRect(3, 2, 4, 4);
  if (scout) polygon(c, [-4, -12, 6, -12, 0, -7], '#fff8cf');
  c.fillStyle = ink;
  c.fillRect(-16, -25, 32, 5);
  c.fillStyle = e.slow ? '#76efff' : '#ff636b';
  c.fillRect(-15, -24, (30 * e.hp) / e.maxHp, 3);
  c.restore();
}

export function createRenderer(canvas, g) {
  canvas.width = W * 2;
  canvas.height = H * 2;
  const c = canvas.getContext('2d');
  const background = canvas.ownerDocument.createElement('canvas');
  background.width = canvas.width;
  background.height = canvas.height;
  const tiles = background.getContext('2d');
  tiles.scale(2, 2);
  terrain(tiles, g);
  c.scale(2, 2);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const motion = canvas.ownerDocument.defaultView.matchMedia?.(
    '(prefers-reduced-motion: reduce)',
  );
  const pool = Array.from({ length: 96 }, () => ({ life: 0 }));
  let cursor = 0;

  function impact(kind, from, to, radius) {
    if (motion?.matches) return;
    const p = pool[cursor];
    cursor = (cursor + 1) % pool.length;
    p.kind = kind;
    p.x = pixel(from.x);
    p.y = pixel(from.y);
    p.tx = pixel(to.x);
    p.ty = pixel(to.y);
    p.radius = (radius * CELL) / UNIT;
    p.life = kind === 'sword' ? 3 : kind === 'thunder' ? 4 : 7;
    p.duration = p.life;
  }

  function effects() {
    for (const p of pool) {
      if (!p.life) continue;
      if (motion?.matches) {
        p.life = 0;
        continue;
      }
      const color = colors[p.kind];
      const a = p.life / p.duration;
      c.globalAlpha = a;
      if (p.radius) {
        const r = p.radius * (1 - a * 0.8);
        circle(c, p.tx, p.ty, r, color + '38', color, 3);
        for (let i = 0; i < 10; i++) {
          const angle = i * 2.4;
          circle(
            c,
            p.tx + Math.cos(angle) * r,
            p.ty + Math.sin(angle) * r,
            3 * a,
            color,
          );
        }
      }
      c.beginPath();
      c.moveTo(p.x, p.y);
      if (p.kind === 'thunder') {
        for (let i = 1; i < 6; i++) {
          const d = i % 2 ? 6 : -6;
          c.lineTo(
            p.x + ((p.tx - p.x) * i) / 6 + d,
            p.y + ((p.ty - p.y) * i) / 6 - d,
          );
        }
      }
      c.lineTo(p.tx, p.ty);
      c.lineWidth = 6;
      c.strokeStyle = color;
      c.stroke();
      c.lineWidth = 2;
      c.strokeStyle = 'white';
      c.stroke();
      c.globalAlpha = 1;
    }
  }

  function draw(selection, preview = false) {
    c.drawImage(background, 0, 0, W, H);
    if (preview) {
      // An illustration, independent of the first live replay.
      drawTower(c, 270, 150, 'sword', 2);
      drawTower(c, 450, 150, 'frost', 1);
      drawTower(c, 210, 270, 'thunder', 2);
      drawTower(c, 390, 330, 'cannon', 3);
      ['soldier', 'scout', 'armor', 'boss'].forEach((kind, i) => {
        drawEnemy(c, {
          kind,
          x: [1700, 3500, 6400, 8400][i],
          y: 1000,
          hp: 5 - i,
          maxHp: 5,
          slow: i === 2,
        });
      });
      return;
    }
    if (selection) {
      const { x, y, kind } = selection;
      const tower = towerAt(g, x, y);
      const cx = x * CELL + 30,
        cy = y * CELL + 30;
      const tint = colors[tower?.kind ?? kind];
      circle(
        c,
        cx,
        cy,
        (range(tower?.kind ?? kind, tower?.level) * CELL) / UNIT,
        tint + '25',
        tint,
        2.5,
      );
      c.strokeStyle = 'white';
      c.lineWidth = 3;
      c.strokeRect(cx - 27, cy - 27, 54, 54);
      if (!tower) {
        c.globalAlpha = 0.68;
        drawTower(c, cx, cy, kind, 1);
        c.globalAlpha = 1;
      }
    }
    for (const t of g.towers)
      drawTower(c, pixel(t.x), pixel(t.y), t.kind, t.level);
    for (const e of g.enemies) drawEnemy(c, e);
    effects();
  }

  return {
    draw,
    impact,
    motion,
    age() {
      for (const p of pool) if (p.life) p.life--;
    },
    clear() {
      for (const p of pool) p.life = 0;
    },
  };
}
