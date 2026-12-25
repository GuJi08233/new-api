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

import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generate, validPuzzle, verify } from './engine';

const golden = JSON.parse(readFileSync(join(import.meta.dir, '../../../../../../pkg/akari/testdata/golden.json'), 'utf8'));

test('Akari golden vectors stay identical to the Go generator', () => {
  for (const vector of golden) {
    const actual = generate(vector.level, vector.seed);
    expect(actual.puzzle).toEqual({ level: vector.level, size: vector.size, walls: vector.walls });
    expect(actual.solution).toEqual(vector.solution);
    expect(validPuzzle(actual.puzzle)).toBe(true);
    expect(verify(actual.puzzle, actual.solution)).toBe(true);
  }
});

test('Akari rejects bulbs on walls and accepts an independent witness', () => {
  const vector = golden.find((item) => item.level === 2 && item.seed === 42);
  expect(verify(vector, vector.solution)).toBe(true);
  const bad = vector.solution.slice();
  const wall = vector.walls.findIndex((value) => value !== -2);
  bad[wall] = 1;
  expect(verify(vector, bad)).toBe(false);
});
