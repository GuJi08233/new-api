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

import { describe, expect, test } from 'bun:test';
import {
  buildGrid,
  isSolved,
  legalDirs,
  previewPieces,
  replayMoves,
  stepPiece,
} from './engine';

describe('Klotski engine', () => {
  test('all 3 classic formations have 2 empty cells and valid piece slides', () => {
    for (const diff of [1, 2, 3]) {
      const pieces = previewPieces(diff);
      expect(pieces).toHaveLength(10);
      expect(isSolved(pieces)).toBe(false);
      const grid = buildGrid(pieces);
      const empty = grid.flat().filter((cell) => cell === -1).length;
      expect(empty).toBe(2);
    }

    // 横刀立马(3)：8 号小卒在 (0,4)，右侧 (1,4) 为空
    const hengdao = previewPieces(3);
    expect(legalDirs(hengdao, 8)).toEqual(['R']);
    const moved = stepPiece(hengdao, 8, 'R');
    expect(moved[8].x).toBe(1);
    expect(stepPiece(hengdao, 0, 'D')).toBeNull();

    const replayed = replayMoves(hengdao, '8R8L0D');
    expect(replayed.applied).toBe('8R8L');
    expect(replayed.pieces).toEqual(hengdao);
  });
});
