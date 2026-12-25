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
import { ACTION, LOCK_DELAY, MAX_LOCK_RESETS, TetrisGame } from './engine';

describe('TetrisGame lock delay and move reset', () => {
  test('records the final rotated placement when rotation and hard drop share a tick', () => {
    const game = new TetrisGame(42);
    game.piece = 2;
    game.rotation = 0;
    game.x = 3;
    game.y = 0;

    game.tick([ACTION.ROTATE_CW, ACTION.HARD_DROP]);

    const lock = game.lastLock;
    expect(lock).not.toBeNull();
    expect(lock).toEqual(
      expect.objectContaining({ piece: 2, rotation: 1, x: 3, rotated: true }),
    );
    expect(lock.y).toBe(lock.ghostY);
    expect(game.pieces).toBe(1);
  });

  test('locks after exactly LOCK_DELAY grounded ticks without input', () => {
    const game = new TetrisGame(42);
    while (game.fits(game.x, game.y + 1, game.rotation)) {
      game.tick([ACTION.SOFT_DROP]);
    }
    expect(game.lockTimer).toBe(1);
    expect(game.pieces).toBe(0);
    for (let i = 0; i < LOCK_DELAY - 2; i++) {
      game.tick([]);
      expect(game.pieces).toBe(0);
    }
    game.tick([]);
    expect(game.pieces).toBe(1);
  });

  test('horizontal moves reset lock timer up to MAX_LOCK_RESETS then lock', () => {
    const game = new TetrisGame(42);
    while (game.fits(game.x, game.y + 1, game.rotation)) {
      game.tick([ACTION.SOFT_DROP]);
    }
    for (let reset = 0; reset < MAX_LOCK_RESETS; reset++) {
      for (let i = 0; i < LOCK_DELAY - 2; i++) {
        game.tick([]);
      }
      game.tick([reset % 2 === 0 ? ACTION.LEFT : ACTION.RIGHT]);
      expect(game.pieces).toBe(0);
      expect(game.lockResets).toBe(reset + 1);
      expect(game.lockTimer).toBe(1);
    }
    for (let i = 0; i < LOCK_DELAY - 1; i++) {
      game.tick([i % 2 === 0 ? ACTION.LEFT : ACTION.RIGHT]);
    }
    expect(game.pieces).toBe(1);
  });
});
