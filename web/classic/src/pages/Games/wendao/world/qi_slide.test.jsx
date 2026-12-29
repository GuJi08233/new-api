/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

import { expect, test } from 'bun:test';
import {
  qiSlideDistance,
  qiSlideRequest,
  replayQiSlide,
  validQiSlideView,
} from './qi_slide';

const day = '2026-12-29';
const initial = [0, 1, 3, 4, 2, 6, 7, 5, 8];
const moves = [1, 4, 7, 8];
const done = {
  day,
  initial,
  par: 4,
  solves: 1,
  done: true,
  steps: 4,
  final: [1, 2, 3, 4, 5, 6, 7, 8, 0],
  reward: { exp: 10 },
};

test('replays only orthogonal tile moves and finds the four-step solution', () => {
  expect(qiSlideDistance(initial)).toBe(4);
  expect(replayQiSlide(initial, moves)).toEqual(done.final);
  for (const bad of [[-1], [9], [-0], [1.5], ['1'], [0, 0], Array(9)]) {
    expect(replayQiSlide(initial, bad)).toBeNull();
  }
  expect(qiSlideRequest(day, moves)).toEqual({
    request_id: 'qi-slide:2026-12-29:1478',
    expected_day: day,
    moves,
  });
});

test('validates the optimal result and rejects changed fields', () => {
  const start = { day, initial, par: 4, solves: 0, done: false };
  expect(validQiSlideView(start)).toBe(true);
  expect(validQiSlideView(done, start, moves)).toBe(true);
  expect(validQiSlideView({ ...done, steps: 5 }, start, moves)).toBe(false);
  expect(validQiSlideView({ ...start, par: 5 })).toBe(false);
  expect(
    validQiSlideView({ ...start, initial: [1, 1, 2, 3, 4, 5, 6, 7, 0] }),
  ).toBe(false);
});
