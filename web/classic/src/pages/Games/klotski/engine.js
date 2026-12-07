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

// 三国华容道前端引擎，与服务端 pkg/klotski/klotski.go 规则完全一致。

export const WIDTH = 4;
export const HEIGHT = 5;
export const GOAL_X = 1;
export const GOAL_Y = 3;

export const DIRS = {
  U: { dx: 0, dy: -1, reverse: 'D' },
  D: { dx: 0, dy: 1, reverse: 'U' },
  L: { dx: -1, dy: 0, reverse: 'R' },
  R: { dx: 1, dy: 0, reverse: 'L' },
};

const PIECE_SPECS = [
  { id: 0, role: 'cao', name: '曹操', w: 2, h: 2 },
  { id: 1, role: 'guan', name: '关羽', w: 2, h: 1 },
  { id: 2, role: 'general', name: '张飞', w: 1, h: 2 },
  { id: 3, role: 'general', name: '赵云', w: 1, h: 2 },
  { id: 4, role: 'general', name: '马超', w: 1, h: 2 },
  { id: 5, role: 'general', name: '黄忠', w: 1, h: 2 },
  { id: 6, role: 'soldier', name: '卒', w: 1, h: 1 },
  { id: 7, role: 'soldier', name: '卒', w: 1, h: 1 },
  { id: 8, role: 'soldier', name: '卒', w: 1, h: 1 },
  { id: 9, role: 'soldier', name: '卒', w: 1, h: 1 },
];

const PREVIEW_COORDS = {
  1: [
    [1, 0],
    [1, 4],
    [0, 1],
    [3, 1],
    [1, 2],
    [2, 2],
    [0, 3],
    [3, 3],
    [0, 4],
    [3, 4],
  ],
  2: [
    [1, 0],
    [1, 2],
    [0, 0],
    [3, 0],
    [0, 3],
    [3, 3],
    [0, 2],
    [3, 2],
    [1, 3],
    [2, 3],
  ],
  3: [
    [1, 0],
    [1, 2],
    [0, 0],
    [3, 0],
    [0, 2],
    [3, 2],
    [1, 3],
    [2, 3],
    [0, 4],
    [3, 4],
  ],
};

export function previewPieces(difficulty) {
  const coords = PREVIEW_COORDS[difficulty] || PREVIEW_COORDS[1];
  return PIECE_SPECS.map((spec, index) => ({
    ...spec,
    x: coords[index][0],
    y: coords[index][1],
  }));
}

export function clonePieces(pieces) {
  return pieces.map((piece) => ({ ...piece }));
}

export function buildGrid(pieces) {
  const grid = Array.from({ length: HEIGHT }, () => Array(WIDTH).fill(-1));
  for (const p of pieces) {
    for (let dy = 0; dy < p.h; dy++) {
      for (let dx = 0; dx < p.w; dx++) {
        grid[p.y + dy][p.x + dx] = p.id;
      }
    }
  }
  return grid;
}

export function canStep(pieces, id, dir) {
  const delta = DIRS[dir];
  const p = pieces[id];
  if (!delta || !p) return false;
  const nx = p.x + delta.dx;
  const ny = p.y + delta.dy;
  if (nx < 0 || ny < 0 || nx + p.w > WIDTH || ny + p.h > HEIGHT) return false;
  const grid = buildGrid(pieces);
  for (let oy = 0; oy < p.h; oy++) {
    for (let ox = 0; ox < p.w; ox++) {
      const cell = grid[ny + oy][nx + ox];
      if (cell !== -1 && cell !== id) return false;
    }
  }
  return true;
}

export function stepPiece(pieces, id, dir) {
  if (!canStep(pieces, id, dir)) return null;
  const delta = DIRS[dir];
  const next = clonePieces(pieces);
  next[id].x += delta.dx;
  next[id].y += delta.dy;
  return next;
}

export function legalDirs(pieces, id) {
  return ['U', 'D', 'L', 'R'].filter((dir) => canStep(pieces, id, dir));
}

export function isSolved(pieces) {
  const cao = pieces?.[0];
  return !!cao && cao.id === 0 && cao.x === GOAL_X && cao.y === GOAL_Y;
}

// 按编码串 "<id><dir>..." 重放，遇到非法步停止，返回最终棋子列表与有效步串。
export function replayMoves(initialPieces, moves) {
  let current = clonePieces(initialPieces);
  let applied = '';
  if (!moves || typeof moves !== 'string') return { pieces: current, applied };
  for (let i = 0; i + 1 < moves.length; i += 2) {
    const id = Number(moves[i]);
    const dir = moves[i + 1];
    if (!Number.isInteger(id) || id < 0 || id >= current.length) break;
    const next = stepPiece(current, id, dir);
    if (!next) break;
    current = next;
    applied += `${id}${dir}`;
  }
  return { pieces: current, applied };
}
