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
import vectors from '../../../../../../pkg/skyscrapers/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { SkyscrapersIcon } from '../common/GameIcons';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { canSaveDraft, draftSession, initialDraft } from './draft';
import { analyze, generate, validPuzzle, verify } from './engine';

for (const { seed, puzzle, solution } of vectors.boards) {
  test(`Skyscrapers level ${puzzle.level}, seed ${seed} matches the Go fixture`, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    expect(analyze(puzzle, solution).solved).toBe(true);
    expect(
      puzzle.top.some(Boolean) ||
        puzzle.bottom.some(Boolean) ||
        puzzle.left.some(Boolean) ||
        puzzle.right.some(Boolean),
    ).toBe(true);
  });
}

test('independent verification rejects Latin, clue and given violations', () => {
  const fixture = vectors.boards[0];
  const { puzzle, solution } = fixture;
  expect(verify(puzzle, solution)).toBe(true);
  for (const bad of [
    solution.slice(1),
    [...solution, 1],
    solution.map((value, i) => (i === 0 ? 0 : value)),
    solution.map((value, i) => (i === 0 ? 5 : value)),
  ])
    expect(verify(puzzle, bad)).toBe(false);
  const edited = solution.slice();
  edited[puzzle.givens.findIndex(Boolean)] =
    (edited[puzzle.givens.findIndex(Boolean)] % puzzle.size) + 1;
  expect(verify(puzzle, edited)).toBe(false);
});

test('malformed public puzzles and levels are rejected', () => {
  expect(generate(0, 42)).toBeNull();
  expect(generate(4, 42)).toBeNull();
  expect(generate(1, -1)).toBeNull();
  expect(generate(1, 2 ** 32)).toBeNull();
  const p = vectors.boards[0].puzzle;
  for (const change of [
    { size: 5 },
    { level: 2 },
    { givens: [] },
    { top: [] },
    { bottom: [5, 0, 0, 0] },
  ])
    expect(validPuzzle({ ...p, ...change })).toBe(false);
});

test('registered once with three levels, lazy page and custom skyline icon', () => {
  expect(GAME_ORDER.filter((key) => key === 'skyscrapers')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) =>
      section.games.includes('skyscrapers'),
    ).map((section) => section.key),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).skyscrapers).toMatchObject({
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((key) => key).skyscrapers).toEqual([
    'games.skyscrapers.easy',
    'games.skyscrapers.medium',
    'games.skyscrapers.hard',
  ]);
  expect(GAME_PAGES.skyscrapers).toBeDefined();
  expect(GAME_ICONS.skyscrapers).toBe(SkyscrapersIcon);
});

test('each skyline looks inward from the correct cell and rejects a short fixed endpoint under a 1', () => {
  for (const [side, cells] of [
    ['top', [1, 5, 9, 13]],
    ['bottom', [13, 9, 5, 1]],
    ['left', [4, 5, 6, 7]],
    ['right', [7, 6, 5, 4]],
  ]) {
    const puzzle = {
      level: 1,
      size: 4,
      top: [0, 0, 0, 0],
      bottom: [0, 0, 0, 0],
      left: [0, 0, 0, 0],
      right: [0, 0, 0, 0],
      givens: Array(16).fill(0),
    };
    puzzle[side][1] = 1;
    const grid = puzzle.givens.slice();
    expect(analyze(puzzle, grid).clues[0]).toMatchObject({
      cells,
      status: 'pending',
    });
    cells.forEach((cell, i) => {
      grid[cell] = i + 1;
    });
    const bad = analyze(puzzle, grid);
    expect(bad.clues[0].status).toBe('violated');
    expect(bad.conflicts).toEqual(new Set(cells));
    cells.forEach((cell, i) => {
      grid[cell] = 4 - i;
    });
    expect(analyze(puzzle, grid).clues[0].status).toBe('satisfied');
    puzzle.givens[cells[0]] = 3;
    expect(validPuzzle(puzzle)).toBe(false);
    puzzle.givens[cells[0]] = 4;
    expect(validPuzzle(puzzle)).toBe(true);
  }
});

test('different Latin squares satisfying the public clues pass until a given disambiguates them', () => {
  const puzzle = {
    level: 1,
    size: 4,
    top: [0, 0, 0, 0],
    bottom: [0, 0, 0, 0],
    left: [4, 0, 0, 0],
    right: [0, 0, 0, 0],
    givens: Array(16).fill(0),
  };
  const first = [1, 2, 3, 4, 2, 3, 4, 1, 3, 4, 1, 2, 4, 1, 2, 3];
  const second = [1, 2, 3, 4, 3, 4, 1, 2, 2, 3, 4, 1, 4, 1, 2, 3];
  expect(analyze(puzzle, first).solved).toBe(true);
  expect(analyze(puzzle, second).solved).toBe(true);
  puzzle.givens[4] = 2;
  expect(verify(puzzle, first)).toBe(true);
  expect(verify(puzzle, second)).toBe(false);
  expect(analyze(puzzle, second).solved).toBe(false);
  const grid = puzzle.givens.slice();
  grid[0] = grid[3] = 2;
  expect(analyze(puzzle, grid).duplicates).toEqual(new Set([0, 3, 4]));
});

test('draft restore keeps editable notes and sanitizes damaged grids, masks and selection', () => {
  const { puzzle } = vectors.boards[2];
  const { givens } = puzzle;
  const given = givens.findIndex(Boolean);
  const first = givens.indexOf(0);
  const selected = givens.lastIndexOf(0);
  const grid = givens.slice();
  grid[first] = 2;
  const notes = Array(36).fill(64);
  notes[first] = notes[selected] = notes[given] = 33;
  const saved = { grid, notes, selected };
  const clean = initialDraft(puzzle, saved);
  expect(clean.selected).toBe(selected);
  expect(clean.notes.filter(Boolean)).toEqual([33]);
  expect(clean.notes[selected]).toBe(33);
  expect(clean.grid).toEqual(grid);
  expect(initialDraft(puzzle, { ...saved, selected: given }).selected).toBe(
    first,
  );
  expect(
    initialDraft(puzzle, { ...saved, selected: 1.5, notes: 'xx' }).notes.some(
      Boolean,
    ),
  ).toBe(false);
  for (const bad of [
    null,
    [],
    Array(36),
    grid.slice(1),
    grid.with(given, 0),
    grid.with(first, 7),
    grid.with(first, null),
  ]) {
    const fallback = initialDraft(puzzle, { ...saved, grid: bad });
    expect(fallback.grid).toEqual(givens);
    expect(fallback.selected).toBe(first);
    expect(fallback.notes.some(Boolean)).toBe(false);
  }
});

test('resumed drafts only replace their own snapshot, including after reload or settlement in another tab', () => {
  const saved = { session_id: 4, grid: [1, 0], __writer: 'old tab' };
  expect(canSaveDraft(4, saved, { ...saved })).toBe(true);
  expect(canSaveDraft(4, saved, { ...saved, grid: [1, 2] })).toBe(false);
  expect(canSaveDraft(4, saved, null)).toBe(false);
  expect(canSaveDraft(4, null, saved)).toBe(false);
  expect(canSaveDraft(3, null, saved)).toBe(false);
  expect(canSaveDraft(5, null, saved)).toBe(true);
  for (const session_id of ['6', -1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    expect(draftSession({ session_id })).toBeNull();
    expect(canSaveDraft(5, null, { session_id })).toBe(true);
  }
});
