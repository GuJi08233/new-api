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
import vectors from '../../../../../../pkg/mosaic/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { MosaicIcon } from '../common/GameIcons';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import MosaicGame from './MosaicGame';
import { analyze, BLACK, CROSS, generate, validPuzzle, verify } from './engine';

for (const { seed, puzzle, solution } of vectors.boards) {
  test(`Mosaic level ${puzzle.difficulty}, seed ${seed} matches the Go fixture`, () => {
    expect(generate(puzzle.difficulty, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    expect(analyze(puzzle, solution).solved).toBe(true);
    expect(
      analyze(
        puzzle,
        solution.map((v) => v || CROSS),
      ).solved,
    ).toBe(true);
    expect(analyze(puzzle, Array(solution.length).fill(0)).solved).toBe(false);
    const { clues, size: n } = puzzle;
    const numbered = clues.filter((v) => v >= 0);
    expect(numbered.length).toBeGreaterThanOrEqual(0.4 * n * n);
    expect(numbered.length).toBeLessThanOrEqual(0.65 * n * n);
    const edited = solution.slice();
    for (const [i, v] of clues.entries()) {
      edited[i] ^= 1;
      expect(verify(puzzle, edited)).toBe(false);
      edited[i] ^= 1;
      if (v < 0) continue;
      const surrounding = solution.filter(
        (cell, k) =>
          cell === BLACK &&
          Math.abs(Math.floor(k / n) - Math.floor(i / n)) <= 1 &&
          Math.abs((k % n) - (i % n)) <= 1,
      );
      expect(surrounding.length).toBe(v);
    }
  });
}

const board = {
  difficulty: 1,
  size: 5,
  session_id: 17,
  clues: [
    1, -1, -1, -1, 0, -1, -1, -1, -1, -1, -1, -1, 1, -1, -1, -1, -1, -1, -1, -1,
    -1, -1, -1, -1, -1,
  ],
};
const grid = Array(25).fill(0);
grid[6] = BLACK;

test('clipping includes the clue itself, diagonals and zero clues without row wrapping', () => {
  expect(verify(board, grid)).toBe(true);
  const other = Array(25).fill(0);
  other[0] = other[12] = BLACK;
  expect(verify(board, other)).toBe(true);
  other[5] = BLACK;
  const { counts, excess, matched, solved } = analyze(board, other);
  expect(counts[0]).toBe(2);
  expect(counts[4]).toBe(0);
  expect(counts[12]).toBe(1);
  expect({ matched, excess, solved }).toEqual({
    matched: 2,
    excess: 1,
    solved: false,
  });
  other[5] = CROSS;
  expect(analyze(board, other).solved).toBe(true);
  expect(verify(board, other)).toBe(false);
  other[3] = BLACK;
  expect(analyze(board, other).excess).toBe(1);
});

test('malformed seeds, clipped clue bounds, cell types and dimensions are rejected', () => {
  for (const [d, seed] of [
    [0, 0],
    [4, 1],
    [1.5, 1],
    [1, 1.5],
    [2, -1],
    [3, 2 ** 32],
  ]) {
    expect(generate(d, seed)).toBeNull();
  }
  for (const change of [
    { difficulty: 2 },
    { size: 4 },
    { clues: null },
    { clues: board.clues.slice(1) },
    { clues: Array(25).fill(-1) },
  ]) {
    expect(validPuzzle({ ...board, ...change })).toBe(false);
  }
  for (const [i, value] of [
    [0, 5],
    [3, 7],
    [12, 10],
    [1, null],
    [6, -2],
    [12, 1.5],
    [0, '1'],
  ]) {
    const clues = board.clues.slice();
    clues[i] = value;
    expect(validPuzzle({ ...board, clues })).toBe(false);
  }
  for (const v of [null, false, undefined, -1, -0, 2, 0.25, '0', [0]]) {
    const bad = grid.slice();
    bad[24] = v;
    expect(verify(board, bad)).toBe(false);
  }
  for (const bad of [
    null,
    [],
    grid.slice(1),
    [...grid, 0],
    Array(25),
    [grid],
  ]) {
    expect(verify(board, bad)).toBe(false);
  }
});

test('registered once in puzzles with three level labels, lazy page and custom SVG', () => {
  expect(GAME_ORDER.filter((key) => key === 'mosaic')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('mosaic')).map((s) => s.key),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).mosaic).toMatchObject({
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((k) => k).mosaic).toEqual([
    'games.mosaic.easy',
    'games.mosaic.medium',
    'games.mosaic.hard',
  ]);
  expect(GAME_PAGES.mosaic).toBeDefined();
  expect(GAME_ICONS.mosaic).toBe(MosaicIcon);
  let tree;
  act(() => {
    tree = create(<MosaicIcon />);
  });
  expect(tree.root.findByType('svg').props.viewBox).toBe('0 0 32 32');
  act(() => tree.unmount());
});

function renderGame(props, options) {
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
        <MosaicGame ready symbol='✦' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  const button = (label) =>
    tree.root
      .findAllByType('button')
      .find((node) => node.children.includes('games.mosaic.' + label));
  const cells = () =>
    tree.root
      .findAllByType('button')
      .filter((node) => node.props.className?.includes('mosaic-cell'));
  return {
    root: tree.root,
    button,
    cells,
    click: async (label) => act(async () => button(label).props.onClick()),
    select: (i) => act(() => cells()[i].props.onClick()),
    mark: (i) =>
      act(() => cells()[i].props.onContextMenu({ preventDefault() {} })),
    key: (key, props = {}) =>
      act(() =>
        tree.root
          .findByProps({ className: 'mosaic-board' })
          .props.onKeyDown({ key, preventDefault() {}, ...props }),
      ),
    unmount: () => act(() => tree.unmount()),
  };
}

test('only opens the requested level with a valid session and puzzle', async () => {
  const requests = [];
  const puzzle = vectors.boards.find(
    ({ puzzle }) => puzzle.difficulty === 3,
  ).puzzle;
  const game = renderGame({
    onStart: async (d) => {
      requests.push(d);
      return {
        data: [
          board,
          puzzle,
          { ...puzzle, difficulty: 2, session_id: 2 },
          { size: puzzle.size, clues: puzzle.clues, session_id: 2 },
        ][requests.length - 1],
      };
    },
  });
  await game.click('hard');
  for (let i = 0; i < 3; i++) {
    await game.click('start');
    expect(game.root.findByProps({ role: 'alert' }).children).toEqual([
      'games.mosaic.invalid',
    ]);
    expect(game.cells()).toHaveLength(0);
  }
  await game.click('start');
  expect(requests).toEqual([3, 3, 3, 3]);
  expect(game.cells()).toHaveLength(81);
  expect(game.button('finish')).toBeUndefined();
  game.unmount();
});

test('ink, right-click, cross mode and undo update numbered cells without hiding clues', async () => {
  const game = renderGame({ onStart: async () => ({ data: board }) });
  await game.click('start');
  const cell = (i) => game.cells()[i];
  expect(cell(4).findByType('b').children).toEqual(['0']);
  expect(cell(4).props.className).toContain('is-satisfied');
  game.select(4);
  expect(cell(4).props['aria-invalid']).toBe(true);
  expect(cell(4).props.className).toContain('is-over');
  game.mark(4);
  expect(cell(4).props.className).toContain('is-cross');
  expect(cell(4).props.className).toContain('is-satisfied');
  expect(cell(4).findByType('b').children).toEqual(['0']);
  expect(game.button('paint').props['aria-pressed']).toBe(true);
  game.mark(4);
  expect(cell(4).props.className).not.toContain('is-cross');
  await game.click('cross');
  game.select(0);
  expect(cell(0).findByType('span').children).toEqual(['×']);
  await game.click('paint');
  game.select(0);
  expect(cell(0).props['aria-pressed']).toBe(true);
  game.select(1);
  expect(cell(0).props['aria-label']).toContain('games.mosaic.over');
  await game.click('undo');
  expect(cell(0).props['aria-label']).toContain('games.mosaic.satisfied');
  await game.click('reset');
  expect(cell(0).props['aria-label']).toContain('games.mosaic.under');
  await game.click('undo');
  expect(cell(0).props['aria-pressed']).toBe(true);
  game.select(0);
  expect(cell(0).props['aria-pressed']).toBe(false);
  game.unmount();
});

test('keyboard moves one focus target and edits or undoes the current cell', async () => {
  const game = renderGame({ onStart: async () => ({ data: board }) });
  await game.click('start');
  const active = () => game.cells().filter((c) => c.props.tabIndex === 0);
  game.key('ArrowLeft');
  game.key('ArrowUp');
  expect(active()).toEqual([game.cells()[0]]);
  game.key('ArrowDown');
  game.key('ArrowRight');
  expect(active()).toEqual([game.cells()[6]]);
  game.key(' ');
  expect(game.button('finish')).toBeDefined();
  game.key(' ', { repeat: true });
  expect(game.button('finish')).toBeDefined();
  game.key('X');
  expect(game.button('finish')).toBeUndefined();
  expect(active()[0].props.className).toContain('is-cross');
  game.key('z', { ctrlKey: true });
  expect(game.button('finish')).toBeDefined();
  game.key('Backspace');
  expect(game.button('finish')).toBeUndefined();
  game.key('Enter');
  expect(game.button('finish')).toBeDefined();
  game.unmount();
});

test('replacing a round needs confirmation and invalid local marks are discarded', async () => {
  const saved = [];
  const drafts = [];
  const game = renderGame({
    onStart: async () => {
      throw Error('unconfirmed start');
    },
    onResume: async () => ({
      data: board,
      marks: { grid: [null, ...grid.slice(1)] },
    }),
    onProgress: (id, draft) => saved.push({ id, ...draft }),
    onLeave: (id, draft) => drafts.push({ id, ...draft }),
  });
  await game.click('start');
  expect(game.button('confirm')).toBeDefined();
  await game.click('cancel');
  await game.click('resume');
  expect(saved.at(-1)).toEqual({ id: 17, grid: Array(25).fill(0) });
  game.mark(0);
  expect(saved.at(-1).grid[0]).toBe(CROSS);
  expect(game.button('finish')).toBeUndefined();
  act(() =>
    game.root
      .findByProps({ 'aria-label': 'games.mosaic.change' })
      .props.onClick(),
  );
  expect(drafts).toEqual([saved.at(-1)]);
  expect(game.cells()).toHaveLength(0);
  game.unmount();
});

test('resume keeps crosses locally, only sends 0/1 and freezes retries until settled', async () => {
  const sent = [];
  const game = renderGame({
    onResume: async () => ({
      data: { session_id: 17, size: 5, clues: board.clues },
      marks: { grid: grid.map((v) => v || CROSS) },
    }),
    onFinish: async (payload) => {
      sent.push(payload);
      if (sent.length === 1) return { network: true, error: 'offline' };
      if (sent.length === 2) return { limited: true, error: 'limited' };
      return { data: { session_id: 17, score: 1, reward: 0 } };
    },
  });
  await game.click('resume');
  expect(game.cells()[4].props.className).toContain('is-cross');
  await game.click('finish');
  for (const message of ['offline', 'limited']) {
    expect(game.root.findByProps({ role: 'alert' }).children).toEqual([
      message,
    ]);
    expect(game.button('reset').props.disabled).toBe(true);
    game.key('Delete');
    game.mark(6);
    expect(game.cells()[6].props['aria-pressed']).toBe(true);
    await game.click('retry');
  }
  const payload = { session_id: 17, difficulty: 1, grid };
  expect(sent).toEqual([payload, payload, payload]);
  expect(game.button('retry')).toBeUndefined();
  await game.click('again');
  expect(game.cells()).toHaveLength(0);
  game.unmount();
});

test('a narrow master board preserves all 81 positions across column switches and keyboard moves', async () => {
  const edits = [];
  const { puzzle } = vectors.boards.find(({ puzzle }) => puzzle.size === 9);
  const game = renderGame(
    {
      onResume: async () => ({ data: { ...puzzle, session_id: 18 } }),
      onProgress: (_, { grid }) => edits.push(grid),
    },
    {
      createNodeMock: ({ props }) =>
        props.className === 'mosaic-board'
          ? { getBoundingClientRect: () => ({ width: 300 }) }
          : null,
    },
  );
  await game.click('resume');
  expect(game.cells()).toHaveLength(6 * 9);
  const [left, zoom, right] = game.root
    .findByProps({ className: 'mosaic-navigation' })
    .findAllByType('button');
  expect(left.props.disabled).toBe(true);
  game.select(0);
  act(() => right.props.onClick());
  expect(right.props.disabled).toBe(true);
  game.mark(53);
  game.key('ArrowRight');
  game.key('ArrowDown');
  expect(game.cells().at(-1).props.tabIndex).toBe(0);
  expect(edits.at(-1)).toHaveLength(81);
  expect(edits.at(-1)[0]).toBe(BLACK);
  expect(edits.at(-1)[80]).toBe(CROSS);
  const saved = edits.length;
  act(() => zoom.props.onClick());
  const preview = game.root.findByProps({ className: 'mosaic-overview' });
  expect(game.cells()).toHaveLength(0);
  expect(preview.children).toHaveLength(81);
  expect(preview.children[0].props.className).toContain('is-black');
  expect(preview.children[80].props.className).toContain('is-cross');
  expect(left.props.disabled).toBe(true);
  expect(game.button('reset').props.disabled).toBe(true);
  game.key('Backspace');
  game.key('z', { ctrlKey: true });
  act(() => preview.props.onClick());
  expect(edits).toHaveLength(saved);
  expect(game.cells().at(-1).props.tabIndex).toBe(0);
  expect(game.cells().at(-1).props.className).toContain('is-cross');
  act(() => left.props.onClick());
  expect(game.cells()[0].props['aria-pressed']).toBe(true);
  for (let i = 0; i < 8; i++) game.key('ArrowRight');
  expect(game.cells().at(-1).props.tabIndex).toBe(0);
  game.key(' ');
  expect(edits.at(-1)[80]).toBe(BLACK);
  await game.click('undo');
  expect(edits.at(-1)[80]).toBe(CROSS);
  game.unmount();
});

test('switching the overview at the 44px column boundary preserves a solved board and its level', async () => {
  const sent = [];
  const { puzzle, solution } = vectors.boards.find(
    ({ puzzle }) => puzzle.size === 7,
  );
  const game = renderGame(
    {
      onResume: async () => ({
        data: { session_id: 19, size: 7, clues: puzzle.clues },
        marks: { grid: solution.map((cell) => cell || CROSS) },
      }),
      onFinish: async (payload) => {
        sent.push(payload);
        return { data: { session_id: 19, score: 2, reward: 1 } };
      },
    },
    {
      createNodeMock: ({ props }) =>
        props.className === 'mosaic-board'
          ? { getBoundingClientRect: () => ({ width: 7 * 44 - 1 }) }
          : null,
    },
  );
  await game.click('resume');
  expect(game.cells()).toHaveLength(6 * 7);
  const zoom = game.root.findByProps({ className: 'mosaic-zoom' });
  act(() => zoom.props.onClick());
  expect(
    game.root.findByProps({ className: 'mosaic-overview' }).children,
  ).toHaveLength(49);
  act(() => zoom.props.onClick());
  expect(game.cells()).toHaveLength(6 * 7);
  await game.click('finish');
  expect(sent).toEqual([{ session_id: 19, difficulty: 2, grid: solution }]);
  expect(game.button('again')).toBeDefined();
  game.unmount();
});
