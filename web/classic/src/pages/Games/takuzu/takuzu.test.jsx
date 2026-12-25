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
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { GAME_ORDER, GAME_SECTIONS, getGameLevelNames, getGameMetaMap } from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { TakuzuIcon } from '../common/GameIcons';
import TakuzuGame from './TakuzuGame';
import { generate, analyze, SIZES, validGrid, validPuzzle } from './engine';

const golden = JSON.parse(
  readFileSync('../../pkg/takuzu/testdata/golden.json', 'utf8'),
);

describe('Takuzu engine', () => {
  test.each(golden.boards)('matches the Go fixture for level $puzzle.difficulty seed $seed', (board) => {
    const generated = generate(board.puzzle.difficulty, board.seed);
    expect(generated).toEqual({ puzzle: board.puzzle, solution: board.solution });
  });

  test('keeps every generated board valid over all levels and seeds', () => {
    for (let difficulty = 1; difficulty <= SIZES.length; difficulty++) {
      for (let seed = 0; seed < 200; seed++) {
        const generated = generate(difficulty, seed);
        expect(validPuzzle(generated.puzzle)).toBe(true);
        expect(validGrid(generated.puzzle, generated.solution)).toBe(true);
        expect(analyze(generated.puzzle, generated.solution).solved).toBe(true);
      }
    }
  });

  test('reports the three independent rules and cycles a complete answer', () => {
    const generated = generate(1, 42);
    const grid = generated.solution.slice();
    grid[generated.puzzle.givens.findIndex((value) => value < 0)] = -1;
    expect(analyze(generated.puzzle, grid).solved).toBe(false);
    const empty = generated.puzzle.givens.findIndex((value) => value < 0);
    grid[empty] = generated.solution[empty] ^ 1;
    expect(validGrid(generated.puzzle, grid)).toBe(true);
    expect(analyze(generated.puzzle, grid).solved).toBe(false);
  });
});

test('is registered once with three levels and an independent icon', () => {
  expect(GAME_ORDER.filter((key) => key === 'takuzu')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('takuzu')).map(
      (section) => section.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameLevelNames((key) => key).takuzu).toEqual([
    'games.takuzu.easy',
    'games.takuzu.medium',
    'games.takuzu.hard',
  ]);
  expect(getGameMetaMap((key) => key).takuzu).toMatchObject({
    kind: 'skill',
    score: 'level',
  });
  expect(GAME_PAGES.takuzu).toBeDefined();
  expect(GAME_ICONS.takuzu).toBe(TakuzuIcon);
});

const emptyPuzzle = (difficulty = 1) => ({
  difficulty,
  size: SIZES[difficulty - 1],
  givens: Array(SIZES[difficulty - 1] ** 2).fill(-1),
});

test('analyze reports triples, over-half counts, and both members of duplicate lines', () => {
  const puzzle = emptyPuzzle();
  const grid = generate(1, 0).solution.slice();
  grid.splice(0, 6, 0, 0, 0, 0, 1, 1);
  grid.splice(6, 6, ...grid.slice(0, 6));
  const report = analyze(puzzle, grid);
  expect([...report.triples]).toEqual(expect.arrayContaining([0, 1, 2, 3]));
  expect(report.over.size).toBeGreaterThan(0);
  expect([...report.duplicates.rows]).toEqual(
    expect.arrayContaining([...Array(12).keys()]),
  );
});

function renderGame(props = {}) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    resources: { en: { translation: {} } },
    initImmediate: false,
  });
  let tree;
  const puzzle = golden.boards[0].puzzle;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <TakuzuGame
          ready
          names={['easy', 'medium', 'hard']}
          onStart={async () => ({ data: { ...puzzle, session_id: 17 } })}
          {...props}
        />
      </I18nextProvider>,
    );
  });
  const button = (label) =>
    tree.root
      .findAllByType('button')
      .find((node) => node.children.includes(`games.takuzu.${label}`));
  const cells = () =>
    tree.root
      .findAllByType('button')
      .filter((node) => node.props.className?.includes('takuzu-cell'));
  return {
    root: tree.root,
    button,
    cells,
    start: () => act(async () => button('start').props.onClick()),
    resume: () => act(async () => button('resume').props.onClick()),
    key: (key) =>
      act(() =>
        tree.root
          .findByType('section')
          .props.onKeyDown({ key, preventDefault() {} }),
      ),
    unmount: () => act(() => tree.unmount()),
  };
}

test('supports three-state click and reverse right-click, undo, reset, and keyboard navigation', async () => {
  const game = renderGame();
  await game.start();
  const cell = () => game.cells()[0];
  expect(cell().children).toEqual([]);
  act(() => cell().props.onClick());
  expect(cell().children).toEqual(['☀']);
  act(() => cell().props.onClick());
  expect(cell().children).toEqual(['☾']);
  act(() => cell().props.onClick());
  expect(cell().children).toEqual([]);
  let prevented = false;
  act(() => cell().props.onContextMenu({ preventDefault: () => { prevented = true; } }));
  expect(prevented).toBe(true);
  expect(cell().children).toEqual(['☾']);
  act(() => game.button('undo').props.onClick());
  expect(cell().children).toEqual([]);
  act(() => game.key('ArrowRight'));
  act(() => game.key('ArrowRight'));
  act(() => game.key(' '));
  expect(game.cells()[2].children).toEqual(['☀']);
  act(() => game.button('restart').props.onClick());
  expect(game.cells()[2].children).toEqual([]);
  game.unmount();
});

test('does not double-submit a solved board while the first request is pending', async () => {
  const puzzle = golden.boards[0].puzzle;
  const deferred = {};
  deferred.promise = new Promise((resolve) => { deferred.resolve = resolve; });
  let submits = 0;
  const game = renderGame({
    onResume: async () => ({
      data: { ...puzzle, session_id: 18 },
      grid: golden.boards[0].solution,
    }),
    onFinish: async () => {
      submits++;
      return deferred.promise;
    },
  });
  await game.resume();
  const submit = game.button('submit');
  act(() => submit.props.onClick());
  act(() => submit.props.onClick());
  expect(submits).toBe(1);
  await act(async () => {
    deferred.resolve({ data: { session_id: 18, reward: 0 } });
    await deferred.promise;
  });
  game.unmount();
});
