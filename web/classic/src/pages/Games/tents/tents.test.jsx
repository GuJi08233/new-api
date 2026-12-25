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
import vectors from '../../../../../../pkg/tents/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { TentsIcon } from '../common/GameIcons';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import {
  analyze,
  generate,
  GRASS,
  TENT,
  validDraftGrid,
  validPuzzle,
  verify,
} from './engine';

for (const { seed, puzzle, solution } of vectors.boards) {
  test(`Tents level ${puzzle.level}, seed ${seed} matches the Go fixture`, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(validPuzzle(puzzle)).toBe(true);
    expect(verify(puzzle, solution)).toBe(true);
    const edited = solution.slice();
    edited[puzzle.trees[0]] = TENT;
    expect(verify(puzzle, edited)).toBe(false);
    expect(validDraftGrid(puzzle, solution)).toBe(true);
    expect(
      validDraftGrid(
        puzzle,
        solution.map((value) => (value ? TENT : GRASS)),
      ),
    ).toBe(true);
  });
}

test('Tents is registered as a lazy puzzle with a custom icon', () => {
  expect(GAME_ORDER.filter((key) => key === 'tents')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('tents')).map(
      (section) => section.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).tents).toMatchObject({
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((key) => key).tents).toEqual([
    'games.tents.easy',
    'games.tents.medium',
    'games.tents.hard',
  ]);
  expect(GAME_PAGES.tents).toBeDefined();
  expect(GAME_ICONS.tents).toBe(TentsIcon);
});

test('Tents rejects malformed puzzle data and touching tents', () => {
  const puzzle = generate(1, 42).puzzle;
  expect(validPuzzle({ ...puzzle, trees: puzzle.trees.slice(1) })).toBe(false);
  expect(verify(puzzle, [0, 1, 2, 3, 4, 5, 6])).toBe(false);
  const grid = Array(puzzle.size * puzzle.size).fill(0);
  grid[0] = TENT;
  grid[1] = TENT;
  expect(verify(puzzle, grid)).toBe(false);
  expect(
    validDraftGrid(
      puzzle,
      grid.map((value) => (value ? TENT : GRASS)),
    ),
  ).toBe(true);
});

test('Tents rejects Hall-deficient pairings even when every vertex has a neighbor', () => {
  const puzzle = {
    level: 1,
    size: 6,
    trees: [6, 3, 5, 8, 10, 27, 29],
    row_clues: [3, 0, 3, 0, 1, 0],
    col_clues: [2, 0, 2, 0, 3, 0],
  };
  const placed = [0, 12, 2, 4, 14, 16, 28];
  expect(validPuzzle(puzzle)).toBe(true);
  expect(verify(puzzle, placed)).toBe(false);
  const grid = Array(36).fill(0);
  placed.forEach((cell) => {
    grid[cell] = TENT;
  });
  expect(analyze(puzzle, grid).orphanTents).toEqual([]);
});
