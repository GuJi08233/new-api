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
import vectors from '../../../../../../pkg/lightsout/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { LightsOutIcon } from '../common/GameIcons';
import { lightsMinimum } from '../common/lightsout';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { generate, replay, validPuzzle, verify } from './engine';
import LightsOutGame from './LightsOutGame';

for (const { seed, puzzle, solution } of vectors.boards) {
  test(`level ${puzzle.difficulty}, seed ${seed} matches the Go board and solution`, () => {
    expect(generate(puzzle.difficulty, seed)).toEqual({ puzzle, solution });
    expect(new Set(solution).size).toBe(puzzle.par);
    expect(verify(puzzle, solution)).toBe(true);
    expect(verify(puzzle, solution.slice(1))).toBe(false);
    const best = lightsMinimum(puzzle.grid, puzzle.size);
    expect(best).toBeGreaterThanOrEqual([4, 6, 10][puzzle.difficulty - 1]);
    expect(best).toBeLessThanOrEqual(puzzle.par);
  });
}

const beginner = generate(1, 42);
const expert = generate(3, 1);
const optimal = [0, 2, 3, 5, 6, 7, 8, 13, 15, 18, 21, 23];

test('corner, edge and center flip only orthogonal neighbors without wrapping', () => {
  const { puzzle } = beginner;
  for (const [i, cells] of [
    [0, [0, 1, 4]],
    [7, [3, 6, 7, 11]],
    [9, [5, 8, 9, 10, 13]],
  ]) {
    expect(replay(puzzle, [i])).toEqual(
      puzzle.grid.map((on, n) => (cells.includes(n) ? !on : on)),
    );
    expect(replay(puzzle, [i, i])).toEqual(puzzle.grid);
  }
  expect(verify(expert.puzzle, optimal)).toBe(true);
  expect(
    verify(expert.puzzle, [0, 1, 6, 8, 9, 10, 11, 14, 17, 18, 19, 22]),
  ).toBe(true);
});

test('invalid levels, grids, move types and overlong replays are rejected', () => {
  for (const pair of [
    [0, 1],
    [4, 2],
    [2.5, 3],
    [1, -1],
    [1, 2 ** 32],
    [2, null],
  ])
    expect(generate(...pair)).toBeNull();
  const { puzzle, solution } = beginner;
  for (const bad of [
    { size: 5 },
    { difficulty: 3 },
    { par: 2 },
    { par: 4.5 },
    { grid: puzzle.grid.slice(1) },
    { grid: Array(16).fill(false) },
    { grid: Array(16).fill(1) },
    { grid: [null, ...puzzle.grid.slice(1)] },
    { grid: new Array(16) },
  ])
    expect(validPuzzle({ ...puzzle, ...bad })).toBe(false);
  const full = [...Array(256 - solution.length).fill(0), ...solution];
  expect(verify(puzzle, full)).toBe(true);
  expect(replay(puzzle, [...full, 0])).toBeNull();
  for (const i of [-1, 16, null, '0', 1.2, [], false, {}, undefined])
    expect(replay(puzzle, [i, i, ...solution])).toBeNull();
  expect(verify(puzzle, null)).toBe(false);
});

test('one Lights Out entry connects the puzzle section, page, levels and icon', () => {
  const meta = getGameMetaMap((k) => k);
  const levels = getGameLevelNames((k) => k);
  const entries = (keys) => keys.filter((k) => k.startsWith('lightsout'));
  for (const registry of [meta, levels, GAME_PAGES, GAME_ICONS]) {
    expect(entries(Object.keys(registry))).toEqual(['lightsout']);
  }
  expect(entries(GAME_ORDER)).toEqual(['lightsout']);
  expect(
    GAME_SECTIONS.flatMap((s) => entries(s.games).map(() => s.key)),
  ).toEqual(['puzzles']);
  expect(meta.lightsout).toMatchObject({
    kind: 'skill',
    name: 'games.lightsout.name',
    score: 'level',
  });
  expect(levels.lightsout).toEqual([
    'games.lightsout.easy',
    'games.lightsout.medium',
    'games.lightsout.hard',
  ]);
  expect(GAME_ICONS.lightsout).toBe(LightsOutIcon);
  let tree;
  act(() => {
    tree = create(<LightsOutIcon />);
  });
  expect(tree.root.findByType('svg').props.viewBox).toBe('0 0 32 32');
  act(() => tree.unmount());
});

function publicBoard({ puzzle: { size, par, grid } }) {
  return { session_id: 18, size, par, grid };
}

function renderGame(props = {}) {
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
        <LightsOutGame
          ready
          symbol='✦'
          onStart={async () => ({ data: publicBoard(beginner) })}
          {...props}
        />
      </I18nextProvider>,
    );
  });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find((b) => b.children.includes('games.lightsout.' + key));
  const cells = () => tree.root.findAllByProps({ className: 'lo-cell' });
  return {
    root: tree.root,
    button,
    cells,
    grid: () => cells().map((c) => c.props['aria-pressed']),
    stats: () =>
      tree.root
        .findByProps({ className: 'lo-stats' })
        .findAllByType('b')
        .map((node) => Number(node.children.at(-1))),
    click: async (key) => act(async () => button(key).props.onClick()),
    press: async (i) => act(async () => cells()[i].props.onClick()),
    key: (key, extra = {}) =>
      act(() =>
        tree.root
          .findByProps({ className: 'lo-board' })
          .props.onKeyDown({ key, preventDefault() {}, ...extra }),
      ),
    unmount: () => act(() => tree.unmount()),
  };
}

test('selecting a difficulty rejects mismatched boards and missing session handles', async () => {
  const requests = [];
  const game = renderGame({
    onStart: async (difficulty) => {
      requests.push(difficulty);
      return {
        data: [publicBoard(beginner), expert.puzzle, publicBoard(expert)][
          requests.length - 1
        ],
      };
    },
  });
  await game.click('hard');
  for (let i = 0; i < 2; i++) {
    await game.click('start');
    expect(game.cells()).toHaveLength(0);
    expect(game.root.findByProps({ role: 'alert' }).children).toEqual([
      'games.lightsout.invalid',
    ]);
  }
  await game.click('start');
  expect(requests).toEqual([3, 3, 3]);
  expect(game.grid()).toEqual(expert.puzzle.grid);
  game.unmount();
});

test('roving focus, Space, Enter, undo and reset update lights and recorded moves together', async () => {
  const saved = [];
  const game = renderGame({ onProgress: (...args) => saved.push(args) });
  await game.click('start');
  const active = () => game.cells().findIndex((c) => c.props.tabIndex === 0);
  game.key('ArrowLeft');
  game.key('ArrowUp');
  expect(active()).toBe(0);
  game.key('ArrowRight');
  game.key('ArrowDown');
  expect(active()).toBe(5);
  game.key(' ');
  game.key(' ', { repeat: true });
  game.key('Enter', { ctrlKey: true });
  game.key('ArrowRight');
  game.key('Enter');
  expect(saved.at(-1)).toEqual([18, 1, [5, 6]]);
  expect(game.grid()).toEqual(replay(beginner.puzzle, [5, 6]));
  expect(game.stats()).toEqual([game.grid().filter(Boolean).length, 2, 4]);
  await game.click('undo');
  expect(game.grid()).toEqual(replay(beginner.puzzle, [5]));
  await game.press(15);
  game.key('ArrowRight');
  game.key('ArrowDown');
  expect(active()).toBe(15);
  await game.click('reset');
  expect(game.grid()).toEqual(beginner.puzzle.grid);
  expect(saved.at(-1)).toEqual([18, 1, []]);
  expect(game.button('undo').props.disabled).toBe(true);
  game.unmount();
});

test('resume replays only valid drafts, requires confirmation to replace them and enforces the move cap', async () => {
  for (const moves of [[5, 6], [null], Array(256).fill(0)]) {
    const game = renderGame({
      onResume: async () => ({
        data: publicBoard(expert),
        difficulty: 3,
        moves,
      }),
    });
    await game.click('start');
    expect(game.button('confirm')).toBeDefined();
    await game.click('cancel');
    await game.click('resume');
    expect(game.grid()).toEqual(
      replay(expert.puzzle, moves) ?? expert.puzzle.grid,
    );
    if (moves.length === 256) {
      expect(game.cells().every((c) => c.props.disabled)).toBe(true);
      await game.click('undo');
      expect(game.stats()[1]).toBe(255);
      expect(game.cells().some((c) => c.props.disabled)).toBe(false);
    }
    game.unmount();
  }
});

test('solving locks the board, submits clicks only and retries exactly the same sequence', async () => {
  const calls = [];
  const game = renderGame({
    onStart: async () => ({ data: publicBoard(expert) }),
    onFinish: async (payload) => {
      calls.push(payload);
      return calls.length === 1
        ? { network: true, error: 'offline' }
        : {
            data: {
              score: 3,
              detail: { moves: optimal.length, par_master: true },
            },
          };
    },
  });
  await game.click('hard');
  await game.click('start');
  for (const i of optimal) await game.press(i);
  const expected = { session_id: 18, difficulty: 3, moves: optimal };
  expect(calls).toEqual([expected]);
  expect(game.cells().every((c) => c.props.disabled)).toBe(true);
  expect(game.root.findAllByProps({ className: 'lo-badge' })).toHaveLength(0);
  await game.click('retry');
  expect(calls).toEqual([expected, expected]);
  expect(game.stats()).toEqual([0, 12, 14]);
  expect(game.root.findByProps({ className: 'lo-badge' }).children).toContain(
    'games.lightsout.master',
  );
  await game.click('again');
  expect(game.button('start')).toBeDefined();
  game.unmount();
});

test('an over-par win counts repeated clicks without awarding the badge', async () => {
  let submitted;
  const game = renderGame({
    onFinish: async (payload) => {
      submitted = payload;
      return { data: { score: 1, detail: { moves: 6, par_master: false } } };
    },
  });
  await game.click('start');
  const sequence = [1, 1, ...beginner.solution];
  for (const i of sequence) await game.press(i);
  expect(submitted.moves).toEqual(sequence);
  expect(game.button('again')).toBeDefined();
  expect(game.root.findAllByProps({ className: 'lo-badge' })).toHaveLength(0);
  game.unmount();
});
