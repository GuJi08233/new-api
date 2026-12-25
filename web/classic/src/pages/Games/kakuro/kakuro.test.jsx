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

import React from 'react';
import { expect, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../pkg/kakuro/testdata/golden.json';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import {
  getGameLevelNames,
  getGameMetaMap,
  GAME_ORDER,
  GAME_SECTIONS,
} from '../../../constants/game.constants';
import { KakuroIcon } from '../common/GameIcons';
import KakuroGame from './KakuroGame';
import { analyze, generate, validPuzzle, verify } from './engine';

for (const { seed, puzzle, solution } of vectors.boards) {
  test(`Go and JS generate identical Kakuro board for seed ${seed}`, () => {
    expect(generate(puzzle.difficulty, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    const { runs, total } = analyze(puzzle, solution);
    expect(total).toBeGreaterThan(0);
    expect(runs.every((run) => run.cells.length >= 2 && run.exact)).toBe(true);
    for (const vertical of [false, true]) {
      const indices = runs
        .filter((run) => run.vertical === vertical)
        .flatMap((run) => run.cells);
      expect(indices.sort((a, b) => a - b)).toEqual(
        solution.flatMap((value, i) => (value ? [i] : [])),
      );
    }
  });
}

test('Kakuro rejects invalid levels, malformed grids, and edited clue cells', () => {
  const { puzzle, solution } = vectors.boards[0];
  expect(generate(0, 1)).toBeNull();
  expect(generate(4, 1)).toBeNull();
  expect(generate(1, -1)).toBeNull();
  for (const [index, value] of [
    [0, 1],
    [0, null],
    [1, 1],
    [7, 0],
    [7, -1],
    [7, 10],
    [7, 4.5],
    [7, '4'],
    [7, 5],
  ]) {
    const grid = solution.slice();
    grid[index] = value;
    expect(verify(puzzle, grid)).toBe(false);
    expect(analyze(puzzle, grid).solved).toBe(false);
  }
  expect(verify(puzzle, solution.slice(1))).toBe(false);
  expect(verify(puzzle, [...solution, 0])).toBe(false);
  expect(verify({ ...puzzle, size: 7 }, solution)).toBe(false);
  const cells = Array.from({ length: 36 }, () => ({ kind: 'black' }));
  expect(verify({ ...puzzle, cells }, Array(36).fill(0))).toBe(false);
  cells[1] = { kind: 'clue', down: 4 };
  cells[6] = { kind: 'clue', across: 4 };
  cells[7] = { kind: 'white' };
  expect(validPuzzle({ ...puzzle, cells })).toBe(false);
  const damaged = puzzle.cells.slice();
  damaged[8] = null;
  expect(validPuzzle({ ...puzzle, cells: damaged })).toBe(false);
});

test('Kakuro accepts a different solution but rejects repeated digits even when sums match', () => {
  const { puzzle, solution } = vectors.boards[1];
  const grid = solution.slice();
  [grid[7], grid[8], grid[13], grid[14]] = [5, 9, 9, 2];
  expect(grid).not.toEqual(solution);
  expect(verify(puzzle, grid)).toBe(true);
  for (const [positions, digits] of [
    [
      [21, 22, 27, 28],
      [6, 9, 9, 4],
    ],
    [
      [28, 29, 34, 35],
      [9, 7, 6, 8],
    ],
  ]) {
    const duplicate = solution.slice();
    positions.forEach((at, i) => {
      duplicate[at] = digits[i];
    });
    const result = analyze(puzzle, duplicate);
    expect(result.runs.every((run) => run.sum === run.target)).toBe(true);
    expect(result.conflicts.length).toBeGreaterThan(0);
    expect(result.solved).toBe(false);
  }
});

test('Kakuro registers a level game and custom icon', () => {
  expect(GAME_ORDER.filter((game) => game === 'kakuro')).toHaveLength(1);
  expect(GAME_SECTIONS.find(({ games }) => games.includes('kakuro')).key).toBe(
    'puzzles',
  );
  expect(getGameMetaMap((key) => key).kakuro).toMatchObject({
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((key) => key).kakuro).toHaveLength(3);
  expect(GAME_PAGES.kakuro).toBeDefined();
  expect(GAME_ICONS.kakuro).toBe(KakuroIcon);
  let tree;
  act(() => {
    tree = create(<KakuroIcon />);
  });
  expect(tree.root.findByType('svg').props.viewBox).toBe('0 0 32 32');
  act(() => tree.unmount());
});

function renderGame(props) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    resources: { en: { translation: {} } },
    initImmediate: false,
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <KakuroGame ready symbol='✦' {...props} />
      </I18nextProvider>,
    );
  });
  return {
    root: tree.root,
    button: (label) =>
      tree.root
        .findAllByType('button')
        .find((button) => button.children.includes(label)),
    unmount: () => act(() => tree.unmount()),
  };
}

test('Kakuro starts a private board and supports numeric entry', async () => {
  const { puzzle } = vectors.boards[0];
  const game = renderGame({
    onStart: async () => ({ data: { ...puzzle, session_id: 91 } }),
  });
  await act(async () => game.button('games.kakuro.start').props.onClick());
  const white = game.root
    .findAllByType('button')
    .filter((button) =>
      button.props.className?.includes('kakuro-cell is-white'),
    );
  expect(white.length).toBeGreaterThan(0);
  act(() => white[0].props.onClick());
  act(() => game.button('1').props.onClick());
  expect(white[0].children.join('')).toContain('1');
  act(() => game.button('games.kakuro.undo').props.onClick());
  expect(white[0].children).toEqual([]);
  game.unmount();
});

test('a corrupted local draft cannot prefill structural cells or select a clue', async () => {
  const { puzzle, solution } = vectors.boards[0];
  const grid = solution.slice();
  grid[0] = 1;
  const saved = [];
  const game = renderGame({
    onResume: async () => ({
      data: { ...puzzle, session_id: 92 },
      marks: { grid, selected: 1 },
    }),
    onProgress: (id, marks) => saved.push({ id, ...marks }),
  });
  await act(async () => game.button('继续游戏').props.onClick());
  expect(saved.at(-1)).toMatchObject({
    id: 92,
    grid: Array(grid.length).fill(0),
    selected: 7,
  });
  expect(game.button('games.kakuro.finish')).toBeUndefined();
  act(() => game.button('games.kakuro.pencil').props.onClick());
  act(() => game.button('3').props.onClick());
  expect(saved.at(-1).notes[7][3]).toBe(true);
  expect(game.button('games.kakuro.reset').props.disabled).toBe(false);
  act(() => game.button('games.kakuro.reset').props.onClick());
  expect(saved.at(-1).notes).toEqual({});
  game.unmount();
});

test('a restored board resubmits the same grid after network errors and rate limits', async () => {
  const { puzzle, solution } = vectors.boards[0];
  const payload = { session_id: 93, difficulty: 1, grid: solution };
  const attempts = [];
  const game = renderGame({
    onResume: async () => ({
      data: { ...puzzle, session_id: 93 },
      marks: { grid: solution, selected: 7 },
    }),
    onFinish: async (body) => {
      attempts.push(body);
      if (attempts.length === 1) return { network: true, error: 'offline' };
      if (attempts.length === 2) return { limited: true, error: 'limited' };
      return { data: { session_id: 93, score: 1, reward: 0 } };
    },
  });
  await act(async () => game.button('继续游戏').props.onClick());
  await act(async () => game.button('games.kakuro.finish').props.onClick());
  for (const error of ['offline', 'limited']) {
    expect(game.root.findByProps({ role: 'alert' }).children).toEqual([error]);
    expect(game.button('1').props.disabled).toBe(true);
    expect(game.button('games.kakuro.retry').props.disabled).toBe(false);
    await act(async () => game.button('games.kakuro.retry').props.onClick());
  }
  expect(attempts).toEqual([payload, payload, payload]);
  expect(game.button('games.kakuro.retry')).toBeUndefined();
  expect(game.button('games.kakuro.again')).toBeDefined();
  expect(game.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  game.unmount();
});
