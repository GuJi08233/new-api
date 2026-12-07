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
  DinoGame,
  INPUT_DUCK,
  INPUT_JUMP,
  INPUT_NONE,
  InputRecorder,
} from './engine';

describe('DinoGame engine', () => {
  test('waits for first jump and supports fast-fall and ducking', () => {
    const game = new DinoGame(42);
    for (let i = 0; i < 10; i++) game.tick(INPUT_NONE);
    expect(game.ticks).toBe(0);
    expect(game.started).toBe(false);

    const recorder = new InputRecorder();
    recorder.record(game.ticks, INPUT_JUMP);
    game.tick(INPUT_JUMP);
    expect(game.ticks).toBe(1);
    expect(game.onGround).toBe(false);
    expect(game.jumps).toBe(1);

    // 空中按住下蹲触发速降，落地后保持下蹲姿态。
    recorder.record(game.ticks, INPUT_DUCK);
    while (!game.onGround && !game.over) {
      game.tick(INPUT_DUCK);
    }
    expect(game.onGround).toBe(true);
    expect(game.ducking).toBe(true);
    expect(recorder.events).toEqual([0, INPUT_JUMP, 1, INPUT_DUCK]);
  });
});
